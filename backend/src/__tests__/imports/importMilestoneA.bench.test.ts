import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { preflightXlsx } from "../../modules/imports/xlsxPreflight.js";
import { parseWorkbook } from "../../modules/imports/importParser.js";
import { MASTER_PREFLIGHT_LIMITS, parseMasterWorkbook } from "../../modules/imports/importMaster.js";
import { runImportValidation, runMasterValidation } from "../../modules/imports/importJobService.js";
import { IMPORT_WORKBOOKS, findWorkbook, isAvailableWorkbook, type AvailableWorkbookDef } from "../../modules/imports/importRegistry.js";
import { createTestTenant, createTestUser, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { fillMaster, fillWorkbook, type KeyedRow } from "./importTestHelpers.js";

// Milestone A benchmark (approval spec §22). OPT-IN: skipped unless
// IMPORT_BENCH=1, so the regression suite never pays for it. Runs against
// the isolated disposable test database like every other suite. Prints one
// JSON line per scenario: file size, preflight / parse / stage-3+4 /
// persist timings, Prisma query count, and heap/RSS growth.

const ALL = IMPORT_WORKBOOKS.filter(isAvailableWorkbook);
const wb = (id: string) => findWorkbook(id) as AvailableWorkbookDef;
const BU_IDS = ["accommodation", "spa", "restaurant", "gym", "conference_events", "coffee_shop", "bar", "laundry_services", "pool_recreation", "transportation"];

let queries = 0;
let counting = false;

function suppliers(n: number): Record<string, KeyedRow[]> {
  return { SUPPLIERS: Array.from({ length: n }, (_, i) => ({ name: `Supplier ${i}`, category: "Food", phone: "+254 700 000 000", email: `s${i}@example.com`, businessUnitId: "Restaurant" })) };
}

// Relationship-heavy: Transportation's 5-sheet chain, every service row
// referencing a category and two locations from the same file.
function transport(n: number): Record<string, KeyedRow[]> {
  const per = Math.floor(n / 5);
  const k = Math.max(1, per);
  return {
    TRANSPORT_VEHICLES: Array.from({ length: per }, (_, i) => ({ plateNumber: `KBENCH ${i}`, make: "Toyota", model: "Hiace", capacity: 10 })),
    TRANSPORT_DRIVERS: Array.from({ length: per }, (_, i) => ({ name: `Driver ${i}`, licenseNumber: `DL-${i}` })),
    TRANSFER_LOCATIONS: Array.from({ length: per }, (_, i) => ({ name: `Location ${i}`, type: "Airport" })),
    TRANSFER_CATEGORIES: Array.from({ length: per }, (_, i) => ({ name: `Category ${i}` })),
    TRANSFER_SERVICES: Array.from({ length: n - 4 * per }, (_, i) => ({
      categoryName: `Category ${i % k}`,
      name: `Service ${i}`,
      price: 1000 + i,
      pickupLocationName: `Location ${i % k}`,
      dropoffLocationName: `Location ${(i + 1) % k}`,
    })),
  };
}

// Invalid/duplicate-heavy: every row has a field error, a duplicate, or a
// missing reference, so the issue list is as long as it gets.
function invalidHeavy(n: number): Record<string, KeyedRow[]> {
  return {
    RESTAURANT_MENU_ITEMS: Array.from({ length: n }, (_, i) => ({
      categoryName: i % 2 ? "Missing Category" : "Mains",
      name: `Dish ${i % (n / 2)}`,
      price: i % 3 === 0 ? "abc" : 100,
      costPrice: i % 5 === 0 ? -1 : null,
      stationName: "No Such Station",
    })),
  };
}

describe.skipIf(!process.env.IMPORT_BENCH)("Milestone A — benchmark", { timeout: 600_000 }, () => {
  let tenant: TestTenant;
  let actor: { tenantId: string; userId: string; role: string; contextPropertyId: string };
  const results: Record<string, unknown>[] = [];

  beforeAll(async () => {
    (prisma as unknown as { $use(fn: (p: unknown, next: (p: unknown) => Promise<unknown>) => Promise<unknown>): void }).$use(async (params, next) => {
      if (counting) queries++;
      return next(params);
    });
    tenant = await createTestTenant(1);
    const P = tenant.propertyIds[0];
    for (const bu of BU_IDS) await installUnit(tenant.tenantId, bu, "ACTIVE", undefined, P);
    await withTenant(tenant.tenantId, (tx) => tx.menuCategory.create({ data: { tenantId: tenant.tenantId, propertyId: P, name: "Mains" } }));
    actor = { tenantId: tenant.tenantId, userId: await createTestUser(tenant.tenantId, "OWNER"), role: "OWNER", contextPropertyId: P };
  }, 180_000);

  afterAll(async () => {
    console.log("BENCH_RESULTS " + JSON.stringify(results));
    await withTenant(tenant.tenantId, async (tx) => {
      await tx.menuCategory.deleteMany({ where: { tenantId: tenant.tenantId } });
      await tx.businessUnitInstallation.deleteMany({ where: { tenantId: tenant.tenantId } });
    });
    await destroyTestTenant(tenant.tenantId);
  }, 180_000);

  async function measure(label: string, buffer: Buffer, master: boolean, workbook?: AvailableWorkbookDef) {
    global.gc?.();
    const heap0 = process.memoryUsage().heapUsed;
    let peakHeap = heap0;
    let peakRss = process.memoryUsage().rss;
    const sampler = setInterval(() => {
      const m = process.memoryUsage();
      peakHeap = Math.max(peakHeap, m.heapUsed);
      peakRss = Math.max(peakRss, m.rss);
    }, 5);

    const t0 = performance.now();
    const pre = preflightXlsx(buffer, "bench.xlsx", master ? MASTER_PREFLIGHT_LIMITS : undefined);
    const t1 = performance.now();
    const parsed = master ? await parseMasterWorkbook(buffer, pre.rawFormulaDetected, new Set(ALL.map((w) => w.id))) : await parseWorkbook(buffer, workbook!, pre.rawFormulaDetected);
    const t2 = performance.now();
    expect(parsed.fatal).toBe(false);

    queries = 0;
    counting = true;
    const t3 = performance.now();
    const file = { buffer, originalName: "bench.xlsx", size: buffer.length };
    const jobId = master ? await runMasterValidation(actor, ALL, actor.contextPropertyId, file) : await runImportValidation(actor, workbook!, workbook!.scope === "PROPERTY" ? actor.contextPropertyId : null, file);
    const t4 = performance.now();
    counting = false;
    clearInterval(sampler);

    const job = await withTenant(actor.tenantId, (tx) => tx.importJob.findUniqueOrThrow({ where: { id: jobId }, select: { status: true, totalRows: true, errorCount: true, warningCount: true } }));
    expect(job.status).toBe("VALIDATED");
    const r = {
      label,
      rows: job.totalRows,
      fileKB: Math.round(buffer.length / 1024),
      preflightMs: Math.round(t1 - t0),
      parseMs: Math.round(t2 - t1),
      // Full service call = preflight + parse again + stages 3/4 + persist.
      fullValidationMs: Math.round(t4 - t3),
      prismaQueries: queries,
      issues: job.errorCount + job.warningCount,
      heapGrowthMB: Math.round((peakHeap - heap0) / 1024 / 1024),
      peakRssMB: Math.round(peakRss / 1024 / 1024),
    };
    results.push(r);
    console.log("BENCH " + JSON.stringify(r));
  }

  for (const n of [30, 200, 500]) {
    it(`Suppliers (simple, tenant-wide) — ${n} rows`, async () => measure(`suppliers-${n}`, await fillWorkbook(wb("SUPPLIERS"), suppliers(n)), false, wb("SUPPLIERS")));
    it(`Transportation (5-sheet relationship chain) — ${n} rows`, async () => measure(`transport-${n}`, await fillWorkbook(wb("TRANSPORTATION"), transport(n)), false, wb("TRANSPORTATION")));
    it(`Restaurant (invalid/duplicate-heavy) — ${n} rows`, async () => measure(`invalid-${n}`, await fillWorkbook(wb("RESTAURANT"), invalidHeavy(n)), false, wb("RESTAURANT")));
  }

  it("Master workbook — 13 sections, 2000 rows (the master limit)", async () => {
    const rows: Record<string, KeyedRow[]> = { ...suppliers(400), ...transport(500), ...invalidHeavy(400) };
    rows.INVENTORY_ITEMS = Array.from({ length: 400 }, (_, i) => ({ name: `Item ${i}`, unit: "kg", category: "Food & Beverage" }));
    rows.INVENTORY_SUPPLIER_LINKS = Array.from({ length: 300 }, (_, i) => ({ itemName: `Item ${i}`, supplierName: `Supplier ${i}`, unitCost: 10 }));
    await measure("master-2000", await fillMaster(ALL, rows), true);
  });
});
