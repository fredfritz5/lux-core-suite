import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import {
  EXAMPLES_SHEET,
  IMPORT_WORKBOOKS,
  MANIFEST_SHEET,
  MASTER_LIMITS,
  META_SHEET,
  PROTECTED_HEADER_PATTERNS,
  START_HERE_SHEET,
  BUSINESS_UNIT_OPTIONS,
  allSheets,
  findWorkbook,
  isAvailableWorkbook,
  type AvailableWorkbookDef,
} from "../../modules/imports/importRegistry.js";
import { SHEET_DOMAINS } from "../../modules/imports/importDomains.js";
import { parseWorkbook } from "../../modules/imports/importParser.js";
import { MASTER_PREFLIGHT_LIMITS, parseMasterWorkbook } from "../../modules/imports/importMaster.js";
import { preflightXlsx, XlsxPreflightError } from "../../modules/imports/xlsxPreflight.js";
import { RESOURCES } from "../../modules/permissions/permissionCatalog.js";
import { BUSINESS_UNITS } from "../../modules/businessUnits/registry.js";
import { exampleRow, fillMaster, fillWorkbook, masterTemplateBuffer, setMetaValue, workbookTemplateBuffer } from "./importTestHelpers.js";

// Milestone A — pure (no database) coverage of all 13 workbooks / 28
// worksheets and the master onboarding workbook: registry integrity,
// template generation and round-trip through the real preflight + parser,
// the new field types, protected headers, row limits, and the master
// ingestion contract. Database-backed stages 3/4 and authorization are in
// importMilestoneA.integration.test.ts.

const ALL = IMPORT_WORKBOOKS.filter(isAvailableWorkbook);
const wb = (id: string) => findWorkbook(id) as AvailableWorkbookDef;

async function parseIndividual(workbook: AvailableWorkbookDef, buffer: Buffer) {
  const pre = preflightXlsx(buffer, "file.xlsx");
  return parseWorkbook(buffer, workbook, pre.rawFormulaDetected);
}

async function parseMaster(buffer: Buffer, allowed: string[] = ALL.map((w) => w.id)) {
  const pre = preflightXlsx(buffer, "master.xlsx", MASTER_PREFLIGHT_LIMITS);
  return parseMasterWorkbook(buffer, pre.rawFormulaDetected, new Set(allowed));
}

describe("Milestone A — registry integrity", () => {
  it("13 workbooks, 28 data worksheets, globally unique sheet ids and master tab names (<= 31 chars)", () => {
    expect(ALL).toHaveLength(13);
    const sheets = allSheets();
    expect(sheets).toHaveLength(28);
    expect(new Set(sheets.map((s) => s.sheet.id)).size).toBe(28);
    const masterNames = sheets.map((s) => s.sheet.masterName);
    expect(new Set(masterNames).size).toBe(28);
    for (const s of sheets) {
      expect(s.sheet.masterName.length).toBeLessThanOrEqual(31);
      expect(s.sheet.name.length).toBeLessThanOrEqual(31);
      expect([START_HERE_SHEET, EXAMPLES_SHEET, MANIFEST_SHEET, META_SHEET]).not.toContain(s.sheet.masterName);
    }
  });

  it("every sheet has a validation domain, and every dependency / reference names a real sheet", () => {
    const ids = new Set(allSheets().map((s) => s.sheet.id));
    for (const { sheet } of allSheets()) {
      expect(SHEET_DOMAINS.has(sheet.id), sheet.id).toBe(true);
      for (const dep of sheet.dependsOn) expect(ids.has(dep), `${sheet.id} -> ${dep}`).toBe(true);
      for (const c of sheet.columns) if (c.reference?.sheetId) expect(ids.has(c.reference.sheetId), `${sheet.id}.${c.key}`).toBe(true);
      for (const ref of SHEET_DOMAINS.get(sheet.id)!.references) if ("sheetId" in ref.target) expect(ids.has(ref.target.sheetId)).toBe(true);
    }
    expect(SHEET_DOMAINS.size).toBe(28);
  });

  it("uses only existing permission keys (no *.import keys) and the real Business Unit ids", () => {
    const resources = new Set<string>(RESOURCES);
    for (const w of ALL) {
      for (const p of w.permissions) {
        expect(resources.has(p), `${w.id}: ${p}`).toBe(true);
        expect(p).not.toMatch(/import/i);
      }
      for (const s of w.sheets) expect(w.permissions).toContain(s.permission);
      if (w.businessUnitId) expect(BUSINESS_UNITS.map((b) => b.id)).toContain(w.businessUnitId);
    }
    expect(BUSINESS_UNIT_OPTIONS.map((o) => o.value).sort()).toEqual(BUSINESS_UNITS.map((b) => b.id).sort());
  });

  it("no column is an internal/protected field, and no template header trips the protected-header guard", () => {
    for (const { sheet } of allSheets()) {
      for (const c of sheet.columns) {
        expect(["tenantId", "propertyId", "id", "createdAt", "currentQuantity", "passwordHash", "role", "userId"]).not.toContain(c.key);
        expect(PROTECTED_HEADER_PATTERNS.some((p) => p.test(c.header)), `${sheet.id}: ${c.header}`).toBe(false);
      }
    }
  });
});

describe("Milestone A — every individual template", () => {
  for (const workbook of ALL) {
    it(`${workbook.id}: START HERE, data sheets, Examples, very-hidden marker; untouched template is clean`, async () => {
      const buffer = await workbookTemplateBuffer(workbook);
      const pre = preflightXlsx(buffer, "t.xlsx");
      expect(pre.rawFormulaDetected).toBe(false);
      const loaded = new ExcelJS.Workbook();
      await loaded.xlsx.load(buffer as unknown as ArrayBuffer);
      expect(loaded.worksheets.map((s) => s.name)).toEqual([START_HERE_SHEET, ...workbook.sheets.map((s) => s.name), EXAMPLES_SHEET, META_SHEET]);
      expect(loaded.getWorksheet(META_SHEET)!.state).toBe("veryHidden");
      for (const sheet of workbook.sheets) {
        const headers = (loaded.getWorksheet(sheet.name)!.getRow(1).values as unknown[]).slice(1);
        expect(headers).toEqual(sheet.columns.map((c) => (c.required ? `${c.header} *` : c.header)));
      }
      const parsed = await parseWorkbook(buffer, workbook, false);
      expect(parsed.fatal).toBe(false);
      expect(parsed.issues.map((i) => i.code)).toEqual(["NO_DATA_ROWS"]); // examples are never parsed as data
    });

    it(`${workbook.id}: one example-valued row per sheet passes stage 1+2 with no errors`, async () => {
      const rows = Object.fromEntries(workbook.sheets.map((s) => [s.id, [exampleRow(s)]]));
      const parsed = await parseIndividual(workbook, await fillWorkbook(workbook, rows));
      expect(parsed.fatal).toBe(false);
      expect(parsed.issues.filter((i) => i.severity === "ERROR")).toEqual([]);
      expect(parsed.totalDataRows).toBe(workbook.sheets.length);
    });

    it(`${workbook.id}: wrong type and outdated version are rejected`, async () => {
      const other = workbook.id === "SUPPLIERS" ? "BAR" : "SUPPLIERS";
      const wrong = await parseIndividual(workbook, await fillWorkbook(workbook, {}, (w) => setMetaValue(w, "workbookType", other)));
      expect(wrong.issues[0].code).toBe("WRONG_WORKBOOK_TYPE");
      const old = await parseIndividual(workbook, await fillWorkbook(workbook, {}, (w) => setMetaValue(w, "templateVersion", `${workbook.id}-0`)));
      expect(old.issues[0].code).toBe("TEMPLATE_VERSION_MISMATCH");
    });
  }
});

describe("Milestone A — field types added for the new workbooks", () => {
  it("Yes/No, dates, emails, and semicolon lists are validated per cell", async () => {
    const W = wb("WORKFORCE");
    const parsed = await parseIndividual(
      W,
      await fillWorkbook(W, {
        STAFF: [
          { fullName: "A", hireDate: "2024-02-30" },
          { fullName: "B", hireDate: "03/01/2024" },
          { fullName: "C", email: "not-an-email" },
          { fullName: "D", hireDate: "2024-03-01", email: "d@example.com", scope: "Organization-wide" },
        ],
      }),
    );
    const code = (row: number, col: string) => parsed.issues.find((i) => i.rowNumber === row && i.columnName === col)?.code;
    expect(code(2, "Hire Date")).toBe("INVALID_DATE");
    expect(code(3, "Hire Date")).toBe("INVALID_DATE");
    expect(code(4, "Contact Email")).toBe("INVALID_EMAIL");
    expect(parsed.rowsBySheet.STAFF[3]).toMatchObject({ hasFieldErrors: false, values: { hireDate: "2024-03-01", scope: "ORGANIZATION" } });

    const B = wb("BAR");
    const bar = await parseIndividual(B, await fillWorkbook(B, { BAR_DRINKS: [{ categoryName: "X", name: "Y", price: 100, isAlcoholic: "maybe" }, { categoryName: "X", name: "Z", price: 100, isAlcoholic: "No" }] }));
    expect(bar.issues.find((i) => i.rowNumber === 2)?.code).toBe("INVALID_BOOLEAN");
    expect(bar.rowsBySheet.BAR_DRINKS[1].values.isAlcoholic).toBe(false);

    const C = wb("CONFERENCE");
    const conf = await parseIndividual(
      C,
      await fillWorkbook(C, { CONFERENCE_VENUES: [{ name: "Hall", capacity: 10, amenities: "Projector; wifi; PA System" }, { name: "Hall 2", capacity: 10, amenities: "Projector; Jacuzzi" }] }),
    );
    expect(conf.rowsBySheet.CONFERENCE_VENUES[0].values.amenities).toEqual(["PROJECTOR", "WIFI", "PA_SYSTEM"]);
    expect(conf.issues.find((i) => i.rowNumber === 3)?.code).toBe("INVALID_OPTION");

    const T = wb("TRANSPORTATION");
    const tr = await parseIndividual(T, await fillWorkbook(T, { TRANSFER_LOCATIONS: [{ name: "Gate", type: "Drop-off" }] }));
    expect(tr.rowsBySheet.TRANSFER_LOCATIONS[0].values.type).toBe("DROPOFF"); // hyphenated dropdown labels match themselves
  });

  it("login, role, password and stock-quantity columns are rejected as protected", async () => {
    const cases: [string, string, string][] = [
      ["WORKFORCE", "Staff", "Password"],
      ["WORKFORCE", "Staff", "Role"],
      ["WORKFORCE", "Staff", "Login"],
      ["INVENTORY", "Inventory Items", "Opening Stock"],
      ["INVENTORY", "Inventory Items", "Current Quantity"],
      ["SUPPLIERS", "Suppliers", "Tenant ID"],
      ["RESTAURANT", "Menu Items", "categoryId"],
    ];
    for (const [id, tab, header] of cases) {
      const W = wb(id);
      const parsed = await parseIndividual(
        W,
        await fillWorkbook(W, {}, (w) => {
          const sheet = w.getWorksheet(tab)!;
          sheet.getCell(1, sheet.getRow(1).cellCount + 1).value = header;
        }),
      );
      expect(parsed.fatal, `${id}/${header}`).toBe(true);
      expect(parsed.issues.map((i) => i.code), `${id}/${header}`).toContain("PROTECTED_COLUMN");
    }
  });

  it("an empty template sheet is fine; a full 500-row sheet validates; 501 rows is rejected", async () => {
    const S = wb("SUPPLIERS");
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Supplier ${i + 1}`, category: "Food" }));
    const full = await parseIndividual(S, await fillWorkbook(S, { SUPPLIERS: rows(500) }));
    expect(full.fatal).toBe(false);
    expect(full.totalDataRows).toBe(500);
    const over = await parseIndividual(S, await fillWorkbook(S, { SUPPLIERS: rows(501) }));
    expect(over.fatal).toBe(true);
    expect(over.issues.at(-1)!.code).toBe("TOO_MANY_ROWS");
  });
});

describe("Milestone A — master onboarding workbook contract", () => {
  it("lays out every section's sheets under master tab names, with a Manifest and a section list in the marker", async () => {
    const buffer = await masterTemplateBuffer(ALL);
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(buffer as unknown as ArrayBuffer);
    expect(loaded.worksheets.map((s) => s.name)).toEqual([START_HERE_SHEET, MANIFEST_SHEET, ...allSheets().map((s) => s.sheet.masterName), EXAMPLES_SHEET, META_SHEET]);
    const meta = new Map<string, string>();
    loaded.getWorksheet(META_SHEET)!.eachRow((r) => meta.set(String(r.getCell(1).value), String(r.getCell(2).value)));
    expect(meta.get("workbookType")).toBe("MASTER");
    for (const w of ALL) expect(meta.get(`section:${w.id}`)).toBe(w.templateVersion);
    // Same column contract as the individual workbook, sheet for sheet.
    for (const { sheet } of allSheets()) {
      const headers = (loaded.getWorksheet(sheet.masterName)!.getRow(1).values as unknown[]).slice(1);
      expect(headers).toEqual(sheet.columns.map((c) => (c.required ? `${c.header} *` : c.header)));
    }
  });

  it("needs its own preflight envelope: the full master exceeds the individual worksheet limit but passes the master one", async () => {
    const buffer = await masterTemplateBuffer(ALL);
    expect(() => preflightXlsx(buffer, "m.xlsx")).toThrow(XlsxPreflightError);
    expect(preflightXlsx(buffer, "m.xlsx", MASTER_PREFLIGHT_LIMITS).rawFormulaDetected).toBe(false);
    const parsed = await parseMaster(buffer);
    expect(parsed.fatal).toBe(false);
    expect(parsed.sections.map((s) => s.id)).toEqual(ALL.map((w) => w.id));
  });

  it("an untouched partial master (only the caller's sections) parses with only those sheets", async () => {
    const sections = [wb("SUPPLIERS"), wb("INVENTORY")];
    const parsed = await parseMaster(await masterTemplateBuffer(sections), ["SUPPLIERS", "INVENTORY"]);
    expect(parsed.fatal).toBe(false);
    expect(parsed.bindings.map((b) => b.tabName)).toEqual(["Suppliers", "Inventory Items", "Inventory Supplier Associations"]);
  });

  it("rejects a section the uploader may not use, an outdated section, an unknown section, and individual/master mix-ups", async () => {
    const sections = [wb("SUPPLIERS"), wb("INVENTORY")];
    const notAllowed = await parseMaster(await fillMaster(sections, {}), ["SUPPLIERS"]);
    expect(notAllowed.fatal).toBe(true);
    expect(notAllowed.issues.map((i) => i.code)).toContain("SECTION_NOT_AUTHORIZED");

    const outdated = await parseMaster(await fillMaster(sections, {}, (w) => setMetaValue(w, "section:INVENTORY", "INVENTORY-0")));
    expect(outdated.issues.map((i) => i.code)).toContain("TEMPLATE_VERSION_MISMATCH");

    const unknown = await parseMaster(await fillMaster(sections, {}, (w) => setMetaValue(w, "section:CASINO", "CASINO-1")));
    expect(unknown.issues.map((i) => i.code)).toContain("UNKNOWN_SECTION");

    const individualAsMaster = await parseMaster(await fillWorkbook(wb("SUPPLIERS"), {}));
    expect(individualAsMaster.issues[0].code).toBe("WRONG_WORKBOOK_TYPE");
    const masterAsIndividual = await parseIndividual(wb("SUPPLIERS"), await fillMaster([wb("SUPPLIERS")], {}));
    expect(masterAsIndividual.issues[0].code).toBe("WRONG_WORKBOOK_TYPE");
  });

  it("sheets are mapped by the registry, never by the visible Manifest; a deleted sheet is rejected", async () => {
    const sections = [wb("SUPPLIERS"), wb("INVENTORY")];
    const tampered = await parseMaster(
      await fillMaster(sections, { SUPPLIERS: [{ name: "Acme" }] }, (w) => {
        w.getWorksheet(MANIFEST_SHEET)!.getCell("A4").value = "Inventory Items"; // lies about which sheet is which
      }),
    );
    expect(tampered.fatal).toBe(false);
    expect(tampered.rowsBySheet.SUPPLIERS[0].values.name).toBe("Acme");

    const missing = await parseMaster(await fillMaster(sections, {}, (w) => w.removeWorksheet(w.getWorksheet("Inventory Items")!.id)));
    expect(missing.issues.map((i) => i.code)).toContain("MISSING_WORKSHEET");
  });

  it("enforces the per-sheet (500) and per-file (2000) row limits", async () => {
    const sections = [wb("SUPPLIERS")];
    const rows = (n: number, p = "S") => Array.from({ length: n }, (_, i) => ({ name: `${p} ${i + 1}` }));
    const perSheet = await parseMaster(await fillMaster(sections, { SUPPLIERS: rows(MASTER_LIMITS.maxDataRowsPerSheet + 1) }), ["SUPPLIERS"]);
    expect(perSheet.fatal).toBe(true);
    expect(perSheet.issues.map((i) => i.code)).toContain("TOO_MANY_ROWS");

    // 5 sheets x 410 rows = 2050 > 2000, each sheet within its own 500.
    const big = [wb("TRANSPORTATION")];
    const names = (p: string) => Array.from({ length: 410 }, (_, i) => ({ name: `${p} ${i}` }));
    const perFile = await parseMaster(
      await fillMaster(big, {
        TRANSPORT_VEHICLES: Array.from({ length: 410 }, (_, i) => ({ plateNumber: `K${i}`, make: "T", model: "M", capacity: 4 })),
        TRANSPORT_DRIVERS: names("D"),
        TRANSFER_LOCATIONS: names("L"),
        TRANSFER_CATEGORIES: names("C"),
        TRANSFER_SERVICES: Array.from({ length: 410 }, (_, i) => ({ categoryName: "C 1", name: `S ${i}`, price: 10 })),
      }),
      ["TRANSPORTATION"],
    );
    expect(perFile.fatal).toBe(true);
    expect(perFile.issues.at(-1)!.code).toBe("TOO_MANY_ROWS");
  });
});
