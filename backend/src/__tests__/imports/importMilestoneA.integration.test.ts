import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import ExcelJS from "exceljs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit, setStatus } from "../../modules/businessUnits/businessUnitService.js";
import importRoutes from "../../modules/imports/importRoutes.js";
import { IMPORT_WORKBOOKS, findWorkbook, isAvailableWorkbook, type AvailableWorkbookDef } from "../../modules/imports/importRegistry.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "../security/testTenant.js";
import { exampleRow, fillMaster, fillWorkbook, type KeyedRow } from "./importTestHelpers.js";

// Milestone A — real-PostgreSQL integration tests for the 12 workbooks
// added in this milestone and the master onboarding workbook (same
// discipline as Import-I: real RLS-enforced app_user connection, real
// sessions, real middleware chain over HTTP, own fixtures cleaned up).
// Proves: every workbook validates end to end with ZERO operational writes;
// same-file / existing / cross-section references, ambiguity, missing
// dependencies, duplicates, and business rules; tenant / property /
// permission / business-unit isolation for individual and master jobs.

const PASSWORD = "password123";
const ALL = IMPORT_WORKBOOKS.filter(isAvailableWorkbook);
const wb = (id: string) => findWorkbook(id) as AvailableWorkbookDef;
const BU_IDS = ["accommodation", "spa", "restaurant", "gym", "conference_events", "coffee_shop", "bar", "laundry_services", "pool_recreation", "transportation"];

let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
}

async function login(tenantId: string, role: string, primaryPropertyId?: string): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  if (primaryPropertyId !== undefined) await createTestStaff(tenantId, { userId, primaryPropertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }) };
}

function call(actor: Actor, method: string, path: string, body?: FormData) {
  return fetch(`${baseUrl}${path}`, { method, headers: { Authorization: `Bearer ${actor.token}` }, body });
}

function form(buffer: Buffer, name = "import.xlsx"): FormData {
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buffer)]), name);
  return fd;
}

type PreviewRowJson = { rowNumber: number; outcome: string; resolution?: string; values: Record<string, unknown> };
type JobJson = {
  id: string;
  status: string;
  workbookType: string;
  includedWorkbookTypes: string[];
  propertyId: string | null;
  totalRows: number;
  createRows: number;
  previewPayload: { formatVersion: number; sections: { workbookType: string }[]; sheets: { sheetId: string; workbookType?: string; columns?: unknown[]; rows: PreviewRowJson[] }[] } | null;
  issues: { sheetName: string | null; rowNumber: number | null; code: string; severity: string; message: string }[];
};

async function validate(actor: Actor, workbookType: string, buffer: Buffer, propertyId?: string): Promise<{ status: number; job: JobJson }> {
  const qs = propertyId ? `?propertyId=${propertyId}` : "";
  const path = workbookType === "MASTER" ? `/imports/master/validate${qs}` : `/imports/${workbookType}/validate${qs}`;
  const res = await call(actor, "POST", path, form(buffer));
  return { status: res.status, job: (await res.json()) as JobJson };
}

function row(job: JobJson, sheetId: string, rowNumber: number): PreviewRowJson {
  const sheet = job.previewPayload!.sheets.find((s) => s.sheetId === sheetId)!;
  return sheet.rows.find((r) => r.rowNumber === rowNumber)!;
}
function codes(job: JobJson, sheetName: string, rowNumber: number): string[] {
  return job.issues.filter((i) => i.sheetName === sheetName && i.rowNumber === rowNumber).map((i) => i.code);
}
function message(job: JobJson, sheetName: string, rowNumber: number, code: string): string {
  return job.issues.find((i) => i.sheetName === sheetName && i.rowNumber === rowNumber && i.code === code)?.message ?? "";
}

// Every destination table of the 28 worksheets (plus the existing-only
// reference targets), counted under the tenant's own RLS context.
async function operationalCounts(tenantId: string) {
  return withTenant(tenantId, async (tx) => ({
    suppliers: await tx.supplier.count(),
    departments: await tx.department.count(),
    positions: await tx.position.count(),
    positionAssignments: await tx.positionAssignment.count(),
    staff: await tx.staff.count(),
    users: await prisma.user.count({ where: { tenantId } }),
    roomTypes: await tx.roomType.count(),
    rooms: await tx.room.count(),
    menuCategories: await tx.menuCategory.count(),
    menuItems: await tx.menuItem.count(),
    kitchenStations: await tx.kitchenStation.count(),
    barCategories: await tx.barDrinkCategory.count(),
    barDrinks: await tx.barDrink.count(),
    coffeeCategories: await tx.coffeeShopMenuCategory.count(),
    coffeeItems: await tx.coffeeShopMenuItem.count(),
    spaCategories: await tx.spaTreatmentCategory.count(),
    spaTreatments: await tx.spaTreatment.count(),
    gymPlans: await tx.gymMembershipPlan.count(),
    gymEquipment: await tx.gymEquipment.count(),
    fitnessAreas: await tx.gymFitnessArea.count(),
    venues: await tx.conferenceVenue.count(),
    poolCategories: await tx.poolActivityCategory.count(),
    poolActivities: await tx.poolActivity.count(),
    poolAreas: await tx.poolArea.count(),
    vehicles: await tx.vehicle.count(),
    drivers: await tx.driver.count(),
    transferLocations: await tx.transferLocation.count(),
    transferCategories: await tx.transferServiceCategory.count(),
    transferServices: await tx.transferService.count(),
    laundryCategories: await tx.laundryServiceCategory.count(),
    laundryServices: await tx.laundryService.count(),
    inventoryItems: await tx.inventoryItem.count(),
    inventoryMovements: await tx.inventoryMovement.count(),
    supplierItems: await tx.supplierItem.count(),
  }));
}

describe("Milestone A — all workbooks + master workbook: validation, preview, isolation (real Postgres)", { timeout: 60_000 }, () => {
  let tenantA: TestTenant; // P1 (every BU active), P2 (restaurant active)
  let tenantB: TestTenant; // no business units installed
  let P1: string;
  let P2: string;
  let ownerA: Actor;
  let gmP1: Actor;
  let gmP2: Actor;
  let accountingP1: Actor; // suppliers + inventory_manage only
  let housekeepingP1: Actor; // none of the destination permissions
  let ownerB: Actor;

  beforeAll(async () => {
    tenantA = await createTestTenant(2);
    tenantB = await createTestTenant(1);
    [P1, P2] = tenantA.propertyIds;
    for (const bu of BU_IDS) await installUnit(tenantA.tenantId, bu, "ACTIVE", undefined, P1);
    await installUnit(tenantA.tenantId, "restaurant", "ACTIVE", undefined, P2);

    const t = tenantA.tenantId;
    await withTenant(t, async (tx) => {
      const supplier = await tx.supplier.create({ data: { tenantId: t, name: "Existing Supplier" } });
      const rice = await tx.inventoryItem.create({ data: { tenantId: t, propertyId: P1, name: "Rice", unit: "kg", businessUnitId: "restaurant" } });
      await tx.supplierItem.create({ data: { tenantId: t, supplierId: supplier.id, inventoryItemId: rice.id } });
      await tx.department.create({ data: { tenantId: t, propertyId: P1, name: "Front Office", code: "FO" } });
      const linked = await tx.staff.create({ data: { tenantId: t, fullName: "Linked Person", employeeNumber: "EMP-1", primaryPropertyId: P1 } });
      await tx.staff.create({ data: { tenantId: t, fullName: "Free Person", employeeNumber: "EMP-2", primaryPropertyId: P1 } });
      await tx.staff.create({ data: { tenantId: t, fullName: "Other Branch Person", employeeNumber: "EMP-P2", primaryPropertyId: P2 } });
      await tx.driver.create({ data: { tenantId: t, propertyId: P1, name: "Linked Driver", staffId: linked.id } });
      await tx.menuCategory.create({ data: { tenantId: t, propertyId: P1, name: "Mains" } });
      await tx.menuCategory.create({ data: { tenantId: t, propertyId: P1, name: "Drinks" } });
      await tx.menuCategory.create({ data: { tenantId: t, propertyId: P1, name: "Drinks" } });
      await tx.menuCategory.create({ data: { tenantId: t, propertyId: P2, name: "P2 Cat" } });
      await tx.kitchenStation.create({ data: { tenantId: t, propertyId: P1, name: "Grill" } });
      await tx.vehicle.create({ data: { tenantId: t, propertyId: P2, plateNumber: "KAA 001A", make: "Toyota", model: "Hiace", capacity: 10 } });
      await tx.gymFitnessArea.create({ data: { tenantId: t, propertyId: P1, name: "Cardio" } });
    });

    ownerA = await login(t, "OWNER");
    gmP1 = await login(t, "GM", P1);
    gmP2 = await login(t, "GM", P2);
    accountingP1 = await login(t, "ACCOUNTING", P1);
    housekeepingP1 = await login(t, "HOUSEKEEPING", P1);
    ownerB = await login(tenantB.tenantId, "OWNER");

    const app = express();
    app.use(cookieParser());
    app.use(importRoutes);
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error("[milestone A test app] unhandled", err);
      res.status(500).json({ error: "Internal server error" });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 180_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    for (const tt of [tenantA, tenantB]) {
      if (!tt) continue;
      const id = tt.tenantId;
      // Fixture rows destroyTestTenant doesn't know about, in FK order.
      await withTenant(id, async (tx) => {
        await tx.supplierItem.deleteMany({ where: { tenantId: id } });
        await tx.inventoryItem.deleteMany({ where: { tenantId: id } });
        await tx.supplier.deleteMany({ where: { tenantId: id } });
        await tx.driver.deleteMany({ where: { tenantId: id } });
        await tx.vehicle.deleteMany({ where: { tenantId: id } });
        await tx.menuCategory.deleteMany({ where: { tenantId: id } });
        await tx.kitchenStation.deleteMany({ where: { tenantId: id } });
        await tx.gymFitnessArea.deleteMany({ where: { tenantId: id } });
        await tx.businessUnitInstallation.deleteMany({ where: { tenantId: id } });
      });
      await destroyTestTenant(id);
    }
  }, 180_000);

  // ------------------------------------------------------------ every workbook
  describe("every workbook validates end to end with zero operational writes", () => {
    it("all 13 workbooks: template downloads, a filled file is VALIDATED and persisted, nothing operational changes", async () => {
      const before = await operationalCounts(tenantA.tenantId);
      for (const w of ALL) {
        const qs = w.scope === "PROPERTY" ? `?propertyId=${P1}` : "";
        const dl = await call(ownerA, "GET", `/imports/templates/${w.id}${qs}`);
        expect(dl.status, w.id).toBe(200);
        const rows = Object.fromEntries(w.sheets.map((s) => [s.id, [exampleRow(s)]]));
        const { status, job } = await validate(ownerA, w.id, await fillWorkbook(w, rows), w.scope === "PROPERTY" ? P1 : undefined);
        expect(status, w.id).toBe(201);
        expect(job.status, w.id).toBe("VALIDATED");
        expect(job.totalRows, w.id).toBe(w.sheets.length);
        expect(job.includedWorkbookTypes).toEqual([w.id]);
        expect(job.propertyId).toBe(w.scope === "PROPERTY" ? P1 : null);
        expect(job.previewPayload!.formatVersion).toBe(2);
        expect(job.previewPayload!.sheets.every((s) => s.workbookType === w.id && Array.isArray(s.columns))).toBe(true);
        expect(JSON.stringify(job.previewPayload)).not.toMatch(/c[a-z0-9]{24}/); // no internal ids
      }
      expect(await operationalCounts(tenantA.tenantId)).toEqual(before);
    });

    it("an empty template is a VALIDATED job with a 'no data rows' warning", async () => {
      const { job } = await validate(ownerA, "SUPPLIERS", await fillWorkbook(wb("SUPPLIERS"), {}));
      expect(job.status).toBe("VALIDATED");
      expect(job.issues.map((i) => i.code)).toContain("NO_DATA_ROWS");
    });

    it("a formula in any new workbook is a FAILED job naming the cell", async () => {
      const { job } = await validate(ownerA, "SPA", await fillWorkbook(wb("SPA"), { SPA_CATEGORIES: [{ name: { formula: "1+1", result: 2 } }] }), P1);
      expect(job.status).toBe("FAILED");
      expect(job.issues[0]).toMatchObject({ code: "FORMULA_NOT_ALLOWED", sheetName: "Treatment Categories" });
    });
  });

  // ------------------------------------------------------- relationships/rules
  describe("references, duplicates and business rules", () => {
    it("Suppliers: existing name is a duplicate-skip, a name repeated in the file is invalid", async () => {
      const { job } = await validate(
        ownerA,
        "SUPPLIERS",
        await fillWorkbook(wb("SUPPLIERS"), { SUPPLIERS: [{ name: "Existing Supplier" }, { name: "Twice" }, { name: "Twice" }, { name: "Fresh Co", email: "a@b.co" }] }),
      );
      expect(row(job, "SUPPLIERS", 2).outcome).toBe("DUPLICATE_SKIP");
      expect(row(job, "SUPPLIERS", 3).outcome).toBe("INVALID");
      expect(codes(job, "Suppliers", 4)).toContain("DUPLICATE_IN_WORKBOOK");
      expect(row(job, "SUPPLIERS", 5).outcome).toBe("WOULD_CREATE");
    });

    it("Workforce (restricted GM): code/name references, same-sheet hierarchy, org-wide denial propagates, cycles rejected", async () => {
      const { job } = await validate(
        gmP1,
        "WORKFORCE",
        await fillWorkbook(wb("WORKFORCE"), {
          DEPARTMENTS: [{ name: "Front Office" }, { name: "HR", scope: "Organization-wide" }],
          POSITIONS: [
            { name: "Manager", code: "MGR", departmentRef: "FO" },
            { name: "Clerk", departmentRef: "Front Office", reportsToRef: "MGR" },
            { name: "Org Role", scope: "Organization-wide" },
            { name: "Child", reportsToRef: "Org Role" },
            { name: "Loop A", reportsToRef: "Loop B" },
            { name: "Loop B", reportsToRef: "Loop A" },
          ],
          STAFF: [
            { fullName: "Again", employeeNumber: "EMP-1" },
            { fullName: "New Person", employeeNumber: "EMP-9", managerRef: "EMP-2", positionRef: "Clerk" },
            { fullName: "Bad Ref", managerRef: "EMP-P2" },
          ],
        }),
      );
      expect(row(job, "DEPARTMENTS", 2).outcome).toBe("DUPLICATE_SKIP");
      expect(row(job, "DEPARTMENTS", 3).outcome).toBe("INVALID");
      expect(codes(job, "Departments", 3)).toContain("BRANCH_SCOPE_DENIED");
      expect(row(job, "POSITIONS", 2)).toMatchObject({ outcome: "WOULD_CREATE", resolution: "Existing department at this property or organization-wide" });
      expect(row(job, "POSITIONS", 3)).toMatchObject({ outcome: "WOULD_CREATE" });
      expect(row(job, "POSITIONS", 3).resolution).toContain("New position from Positions row 2");
      expect(row(job, "POSITIONS", 4).outcome).toBe("INVALID");
      expect(row(job, "POSITIONS", 5).outcome).toBe("MISSING_DEPENDENCY"); // parent made INVALID by a business rule
      expect(row(job, "POSITIONS", 6).outcome).toBe("INVALID");
      expect(codes(job, "Positions", 6)).toContain("CIRCULAR_REFERENCE");
      expect(row(job, "STAFF", 2).outcome).toBe("DUPLICATE_SKIP");
      expect(row(job, "STAFF", 3).outcome).toBe("WOULD_CREATE");
      expect(row(job, "STAFF", 4).outcome).toBe("MISSING_DEPENDENCY"); // another branch's staff is never visible
    });

    it("Restaurant: existing category and station resolve; ambiguous, other-property and missing references are rejected", async () => {
      const { job } = await validate(
        gmP1,
        "RESTAURANT",
        await fillWorkbook(wb("RESTAURANT"), {
          RESTAURANT_MENU_ITEMS: [
            { categoryName: "Mains", name: "Fish", price: 900, stationName: "Grill" },
            { categoryName: "Drinks", name: "Soda", price: 100 },
            { categoryName: "P2 Cat", name: "X", price: 100 },
            { categoryName: "Mains", name: "Y", price: 100, stationName: "Nope" },
            { categoryName: "Mains", name: "Z", price: 100, costPrice: 200 },
          ],
        }),
      );
      expect(row(job, "RESTAURANT_MENU_ITEMS", 2).outcome).toBe("WOULD_CREATE");
      expect(row(job, "RESTAURANT_MENU_ITEMS", 3).outcome).toBe("AMBIGUOUS_REFERENCE");
      expect(message(job, "Menu Items", 3, "AMBIGUOUS_REFERENCE")).toMatch(/2 existing menu categories/);
      expect(row(job, "RESTAURANT_MENU_ITEMS", 4).outcome).toBe("MISSING_DEPENDENCY");
      expect(row(job, "RESTAURANT_MENU_ITEMS", 5).outcome).toBe("MISSING_DEPENDENCY");
      expect(codes(job, "Menu Items", 6)).toContain("COST_ABOVE_PRICE");
    });

    it("Transportation: the 5-sheet chain resolves in dependency order; plate and staff-link rules apply", async () => {
      const { job } = await validate(
        gmP1,
        "TRANSPORTATION",
        await fillWorkbook(wb("TRANSPORTATION"), {
          TRANSPORT_VEHICLES: [{ plateNumber: "KAA 001A", make: "T", model: "M", capacity: 4 }, { plateNumber: "KBB 002B", make: "T", model: "M", capacity: 4 }],
          TRANSPORT_DRIVERS: [{ name: "D1", staffRef: "EMP-1" }, { name: "D2", staffRef: "EMP-2" }, { name: "D3", staffRef: "EMP-P2" }],
          TRANSFER_LOCATIONS: [{ name: "Airport" }, { name: "Hotel" }],
          TRANSFER_CATEGORIES: [{ name: "Airport Transfers" }],
          TRANSFER_SERVICES: [
            { categoryName: "Airport Transfers", name: "Arrival", price: 4500, pickupLocationName: "Airport", dropoffLocationName: "Hotel" },
            { categoryName: "Airport Transfers", name: "Lost", price: 100, pickupLocationName: "Nowhere" },
            { categoryName: "No Such Category", name: "Orphan", price: 100 },
          ],
        }),
      );
      expect(row(job, "TRANSPORT_VEHICLES", 2).outcome).toBe("INVALID");
      expect(codes(job, "Vehicles", 2)).toContain("PLATE_IN_USE_ELSEWHERE");
      expect(row(job, "TRANSPORT_VEHICLES", 3).outcome).toBe("WOULD_CREATE");
      expect(codes(job, "Drivers", 2)).toContain("STAFF_ALREADY_LINKED");
      expect(row(job, "TRANSPORT_DRIVERS", 3).outcome).toBe("WOULD_CREATE");
      expect(row(job, "TRANSPORT_DRIVERS", 4).outcome).toBe("MISSING_DEPENDENCY");
      expect(message(job, "Drivers", 4, "MISSING_DEPENDENCY")).not.toMatch(/Other Branch Person/);
      const arrival = row(job, "TRANSFER_SERVICES", 2);
      expect(arrival.outcome).toBe("WOULD_CREATE");
      expect(arrival.resolution).toMatch(/New transfer service category from Transfer Service Categories row 2.*New transfer location from Transfer Locations row 2.*row 3/);
      expect(row(job, "TRANSFER_SERVICES", 3).outcome).toBe("MISSING_DEPENDENCY");
      expect(row(job, "TRANSFER_SERVICES", 4).outcome).toBe("MISSING_DEPENDENCY");
    });

    it("Inventory: supplier links need an existing supplier; existing links are skipped; one preferred supplier per item", async () => {
      const { job } = await validate(
        gmP1,
        "INVENTORY",
        await fillWorkbook(wb("INVENTORY"), {
          INVENTORY_ITEMS: [{ name: "Beans", unit: "kg" }, { name: "Rice", unit: "kg", businessUnitId: "Restaurant" }],
          INVENTORY_SUPPLIER_LINKS: [
            { itemName: "Beans", supplierName: "Existing Supplier", isPreferred: "Yes" },
            { itemName: "Rice", itemBusinessUnitId: "Restaurant", supplierName: "Existing Supplier" },
            { itemName: "Beans", supplierName: "Ghost Supplier" },
            { itemName: "Beans", supplierName: "Existing Supplier", isPreferred: "Yes", unitCost: 5 },
          ],
        }),
      );
      expect(row(job, "INVENTORY_ITEMS", 3).outcome).toBe("DUPLICATE_SKIP");
      expect(row(job, "INVENTORY_SUPPLIER_LINKS", 2).outcome).toBe("INVALID"); // duplicated with row 5
      expect(row(job, "INVENTORY_SUPPLIER_LINKS", 3).outcome).toBe("DUPLICATE_SKIP");
      expect(row(job, "INVENTORY_SUPPLIER_LINKS", 4).outcome).toBe("MISSING_DEPENDENCY");
      expect(message(job, "Supplier Associations", 4, "MISSING_DEPENDENCY")).toMatch(/Suppliers template first/);
      expect(codes(job, "Supplier Associations", 5)).toContain("MULTIPLE_PREFERRED");
    });

    it("Gym: an existing fitness area resolves; an unknown one is a missing dependency", async () => {
      const { job } = await validate(gmP1, "GYM", await fillWorkbook(wb("GYM"), { GYM_EQUIPMENT: [{ name: "Bike", fitnessAreaName: "Cardio" }, { name: "Rower", fitnessAreaName: "cardio" }] }), P1);
      expect(row(job, "GYM_EQUIPMENT", 2).outcome).toBe("WOULD_CREATE");
      expect(row(job, "GYM_EQUIPMENT", 3).outcome).toBe("MISSING_DEPENDENCY");
      expect(message(job, "Equipment", 3, "MISSING_DEPENDENCY")).toMatch(/did you mean "Cardio"/);
    });
  });

  // -------------------------------------------------------------------- master
  describe("master onboarding workbook", () => {
    let masterJobId = "";

    it("downloads with every section the Owner may use, and cross-section references resolve within the file", async () => {
      const catalog = (await (await call(ownerA, "GET", `/imports/templates?propertyId=${P1}`)).json()) as { master: { canUse: boolean; sections: string[] } };
      expect(catalog.master).toMatchObject({ canUse: true });
      expect(catalog.master.sections).toHaveLength(13);
      const dl = await call(ownerA, "GET", `/imports/master/template?propertyId=${P1}`);
      expect(dl.status).toBe(200);
      const downloaded = new ExcelJS.Workbook();
      await downloaded.xlsx.load((await dl.arrayBuffer()) as ArrayBuffer);
      expect(downloaded.worksheets).toHaveLength(32);

      const before = await operationalCounts(tenantA.tenantId);
      const rows: Record<string, KeyedRow[]> = {
        SUPPLIERS: [{ name: "New Vendor" }],
        STAFF: [{ fullName: "Driver Person", employeeNumber: "EMP-50" }],
        INVENTORY_ITEMS: [{ name: "Oil", unit: "litres" }],
        INVENTORY_SUPPLIER_LINKS: [{ itemName: "Oil", supplierName: "New Vendor" }],
        TRANSPORT_DRIVERS: [{ name: "Driver Person", staffRef: "EMP-50" }],
      };
      const { status, job } = await validate(ownerA, "MASTER", await fillMaster(ALL, rows), P1);
      expect(status).toBe(201);
      expect(job).toMatchObject({ status: "VALIDATED", workbookType: "MASTER", propertyId: P1, totalRows: 5, createRows: 5 });
      expect(job.includedWorkbookTypes).toHaveLength(13);
      expect(job.previewPayload!.sections).toHaveLength(13);
      expect(row(job, "INVENTORY_SUPPLIER_LINKS", 2).resolution).toMatch(/New supplier from Suppliers row 2/);
      expect(row(job, "TRANSPORT_DRIVERS", 2).resolution).toMatch(/New staff member from Staff row 2/);
      expect(job.previewPayload!.sheets.find((s) => s.sheetId === "TRANSPORT_DRIVERS")!.workbookType).toBe("TRANSPORTATION");
      expect(await operationalCounts(tenantA.tenantId)).toEqual(before);
      masterJobId = job.id;

      // The rest of the Data Import page's call sequence for this job:
      // history row, reopen, issues CSV.
      const history = (await (await call(ownerA, "GET", `/imports/jobs?propertyId=${P1}`)).json()) as { id: string; workbookType: string }[];
      expect(history.find((j) => j.id === job.id)?.workbookType).toBe("MASTER");
      expect((await call(ownerA, "GET", `/imports/jobs/${job.id}?propertyId=${P1}`)).status).toBe(200);
      const csv = await call(ownerA, "GET", `/imports/jobs/${job.id}/issues.csv?propertyId=${P1}`);
      expect(csv.status).toBe(200);
      expect(csv.headers.get("content-type")).toContain("text/csv");
    });

    it("a limited role gets only its own sections; it cannot upload a master holding sections it can't use", async () => {
      const catalog = (await (await call(accountingP1, "GET", "/imports/templates")).json()) as { master: { sections: string[] } };
      expect(catalog.master.sections).toEqual(["SUPPLIERS", "INVENTORY"]);
      const own = await validate(accountingP1, "MASTER", await fillMaster([wb("SUPPLIERS"), wb("INVENTORY")], { SUPPLIERS: [{ name: "Acct Vendor" }] }));
      expect(own.job.status).toBe("VALIDATED");
      const before = await withTenant(tenantA.tenantId, (tx) => tx.importJob.count());
      const full = await validate(accountingP1, "MASTER", await fillMaster(ALL, {}));
      expect(full.job.status).toBe("FAILED");
      expect(full.job.issues.map((i) => i.code)).toContain("SECTION_NOT_AUTHORIZED");
      expect(await withTenant(tenantA.tenantId, (tx) => tx.importJob.count())).toBe(before + 1);
      // and it can never open the Owner's full master job
      expect((await call(accountingP1, "GET", `/imports/jobs/${masterJobId}`)).status).toBe(404);
      const history = (await (await call(accountingP1, "GET", "/imports/jobs")).json()) as { id: string }[];
      expect(history.map((j) => j.id)).not.toContain(masterJobId);
    });

    it("a user with none of the destination permissions cannot download or upload a master workbook", async () => {
      expect((await call(housekeepingP1, "GET", "/imports/master/template")).status).toBe(403);
      expect((await call(housekeepingP1, "POST", "/imports/master/validate", form(Buffer.from("x")))).status).toBe(403);
    });

    it("a master job is re-authorized per section: suspending one section's business unit hides it", async () => {
      await setStatus(tenantA.tenantId, "spa", "SUSPENDED", P1);
      try {
        expect((await call(gmP1, "GET", `/imports/jobs/${masterJobId}`)).status).toBe(404);
        const catalog = (await (await call(gmP1, "GET", "/imports/templates")).json()) as { master: { sections: string[] } };
        expect(catalog.master.sections).not.toContain("SPA");
      } finally {
        await setStatus(tenantA.tenantId, "spa", "ACTIVE", P1);
      }
      expect((await call(gmP1, "GET", `/imports/jobs/${masterJobId}`)).status).toBe(200);
    });

    it("another branch and another organization can never see the master job", async () => {
      expect((await call(gmP2, "GET", `/imports/jobs/${masterJobId}`)).status).toBe(404);
      expect((await call(ownerB, "GET", `/imports/jobs/${masterJobId}`)).status).toBe(404);
      expect(await withTenant(tenantB.tenantId, (tx) => tx.importJob.count({ where: { id: masterJobId } }))).toBe(0);
      expect(await prisma.importJob.count({ where: { id: masterJobId } })).toBe(0); // no tenant context: RLS hides it
    });

    it("an unrestricted Owner with several properties must pick one for the master workbook", async () => {
      expect((await call(ownerA, "GET", "/imports/master/template")).status).toBe(400);
    });
  });

  // ----------------------------------------------------------------- isolation
  describe("tenant, property and business-unit isolation for the new workbooks", () => {
    it("a business unit not installed for the tenant is refused for download and upload", async () => {
      const catalog = (await (await call(ownerB, "GET", "/imports/templates")).json()) as { workbooks: { id: string; canUse: boolean; denialReason: string }[] };
      for (const w of catalog.workbooks.filter((x) => findWorkbook(x.id)!.businessUnitId)) {
        expect(w).toMatchObject({ canUse: false, denialReason: "BUSINESS_UNIT_NOT_ACTIVE" });
      }
      expect((await call(ownerB, "GET", "/imports/templates/RESTAURANT")).status).toBe(403);
      expect((await call(ownerB, "POST", "/imports/RESTAURANT/validate", form(Buffer.from("x")))).status).toBe(403);
    });

    it("a restricted user cannot forge another branch, even where that branch has the business unit", async () => {
      expect((await call(gmP1, "GET", `/imports/templates/RESTAURANT?propertyId=${P2}`)).status).toBe(403);
      expect((await validate(gmP1, "RESTAURANT", await fillWorkbook(wb("RESTAURANT"), {}), P2)).status).toBe(403);
    });

    it("a business unit active at P1 only is refused at P2", async () => {
      expect((await call(gmP2, "GET", "/imports/templates/SPA")).status).toBe(403);
    });

    it("a role without a workbook's permission is refused before the file is read", async () => {
      const before = await withTenant(tenantA.tenantId, (tx) => tx.importJob.count());
      expect((await validate(accountingP1, "WORKFORCE", await fillWorkbook(wb("WORKFORCE"), {}))).status).toBe(403);
      expect((await call(accountingP1, "GET", "/imports/templates/BAR")).status).toBe(403);
      expect(await withTenant(tenantA.tenantId, (tx) => tx.importJob.count())).toBe(before);
    });
  });
});
