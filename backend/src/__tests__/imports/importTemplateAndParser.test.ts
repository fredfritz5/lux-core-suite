import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { IMPORT_WORKBOOKS, META_SHEET, START_HERE_SHEET, EXAMPLES_SHEET, isAvailableWorkbook } from "../../modules/imports/importRegistry.js";
import { preflightXlsx, XlsxPreflightError, PREFLIGHT_LIMITS } from "../../modules/imports/xlsxPreflight.js";
import { parseWorkbook } from "../../modules/imports/importParser.js";
import { issuesToCsv, neutralizeSpreadsheetValue, sanitizeFileName } from "../../modules/imports/importJobService.js";
import { generateTemplate } from "../../modules/imports/importTemplate.js";
import {
  ACCOMMODATION,
  MINIMAL_WORKBOOK_XML,
  XLSX_CONTENT_TYPES,
  buildZip,
  filledAccommodation,
  setMeta,
  templateWorkbook,
} from "./importTestHelpers.js";

// Import-I — template generation, file security, and stage 1/2 (structural
// + field) validation. Pure, no database: these exercise the real template
// generator, the real preflight, and the real parser against real ExcelJS
// output. Database-backed stages 3/4 and all isolation/authorization
// behavior are in importAccommodation.integration.test.ts.

async function parse(buffer: Buffer, name = "rooms.xlsx") {
  const pre = preflightXlsx(buffer, name);
  return parseWorkbook(buffer, ACCOMMODATION, pre.rawFormulaDetected);
}

function preflightCode(buffer: Buffer, name = "file.xlsx"): string | undefined {
  try {
    preflightXlsx(buffer, name);
    return undefined;
  } catch (error) {
    if (error instanceof XlsxPreflightError) return error.code;
    throw error;
  }
}

describe("Import-I — registry", () => {
  // The approval spec's itemized per-workbook worksheet list (§3/§4, and the
  // brief's Part D §6 table) sums to 28 data worksheets
  // (1+3+2+2+2+2+2+2+1+2+5+2+2), although its headline total says 25. The
  // registry follows the itemized list exactly rather than dropping sheets
  // to match the headline — see the Import-I report's discrepancy note.
  it("represents all 13 approved workbooks and every itemized worksheet (28)", () => {
    expect(IMPORT_WORKBOOKS).toHaveLength(13);
    expect(IMPORT_WORKBOOKS.map((w) => [w.id, w.plannedWorksheets.length])).toEqual([
      ["SUPPLIERS", 1],
      ["WORKFORCE", 3],
      ["ACCOMMODATION", 2],
      ["RESTAURANT", 2],
      ["BAR", 2],
      ["COFFEE_SHOP", 2],
      ["SPA", 2],
      ["GYM", 2],
      ["CONFERENCE", 1],
      ["POOL", 2],
      ["TRANSPORTATION", 5],
      ["LAUNDRY", 2],
      ["INVENTORY", 2],
    ]);
    expect(IMPORT_WORKBOOKS.reduce((n, w) => n + w.plannedWorksheets.length, 0)).toBe(28);
  });

  it("every workbook is AVAILABLE for data entry and validation; ONLY Accommodation can execute (Import-II)", () => {
    expect(IMPORT_WORKBOOKS.filter(isAvailableWorkbook)).toHaveLength(13);
    for (const w of IMPORT_WORKBOOKS) {
      expect(w.readiness).toEqual({ dataEntry: true, validation: true, execution: w.id === "ACCOMMODATION" });
      expect(w.templateVersion).toBeTruthy();
    }
  });

  it("the Accommodation workbook demands the permission of EVERY sheet it writes (Rooms is gated by inventory.manage, not just properties)", () => {
    expect(ACCOMMODATION.permissions).toEqual(["properties", "accommodation.inventory.manage"]);
    const bySheet = Object.fromEntries(ACCOMMODATION.sheets.map((s) => [s.id, s.permission]));
    expect(bySheet).toEqual({ ROOM_TYPES: "properties", ROOMS: "accommodation.inventory.manage" });
  });

  it("no registry column is an internal/protected field", () => {
    for (const sheet of ACCOMMODATION.sheets) {
      for (const column of sheet.columns) {
        expect(["tenantId", "propertyId", "id", "roomTypeId", "createdAt", "bookedRoomRate"]).not.toContain(column.key);
      }
    }
  });
});

describe("Import-I — template generation", () => {
  it("produces the expected worksheets in dependency order, with START HERE first and the meta sheet very hidden", async () => {
    const wb = await templateWorkbook();
    expect(wb.worksheets.map((s) => s.name)).toEqual([START_HERE_SHEET, "Room Types", "Rooms", EXAMPLES_SHEET, META_SHEET]);
    expect(wb.getWorksheet(META_SHEET)!.state).toBe("veryHidden");
  });

  it("stamps the workbook type and template version", async () => {
    const wb = await templateWorkbook();
    const meta = wb.getWorksheet(META_SHEET)!;
    expect(meta.getCell("A1").value).toBe("workbookType");
    expect(meta.getCell("B1").value).toBe("ACCOMMODATION");
    expect(meta.getCell("A2").value).toBe("templateVersion");
    expect(meta.getCell("B2").value).toBe(ACCOMMODATION.templateVersion);
  });

  it("writes the registry headers with required markers, a frozen header row, and header notes", async () => {
    const wb = await templateWorkbook();
    const roomTypes = wb.getWorksheet("Room Types")!;
    expect(roomTypes.getRow(1).values).toEqual([undefined, "Room Type Name *", "Nightly Rate (KSh) *", "Category", "Max Adults", "Max Children", "Description"]);
    const rooms = wb.getWorksheet("Rooms")!;
    expect(rooms.getRow(1).values).toEqual([undefined, "Room Label *", "Room Type Name *", "Floor", "Wing"]);
    expect(roomTypes.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(String((roomTypes.getCell("A1").note as unknown as { texts?: { text: string }[] })?.texts?.map((t) => t.text).join("") ?? roomTypes.getCell("A1").note)).toMatch(/REQUIRED/);
  });

  it("adds a Category dropdown and numeric validations on data rows", async () => {
    const wb = await templateWorkbook();
    const roomTypes = wb.getWorksheet("Room Types")!;
    const dv = roomTypes.getCell("C2").dataValidation;
    expect(dv.type).toBe("list");
    expect(dv.formulae?.[0]).toContain("Standard");
    expect(dv.formulae?.[0]).toContain("Long Stay");
    expect(roomTypes.getCell("B2").dataValidation.type).toBe("decimal");
    expect(roomTypes.getCell("D2").dataValidation.type).toBe("whole");
    expect(roomTypes.getCell("C501").dataValidation.type).toBe("list");
  });

  it("an untouched template contains no formulas and no data rows (examples are on a separate sheet)", async () => {
    const buffer = await generateTemplate(ACCOMMODATION, { organizationName: "Org", propertyName: "Prop" });
    const pre = preflightXlsx(buffer, "template.xlsx");
    expect(pre.rawFormulaDetected).toBe(false);
    const parsed = await parseWorkbook(buffer, ACCOMMODATION, false);
    expect(parsed.fatal).toBe(false);
    expect(parsed.totalDataRows).toBe(0);
    expect(parsed.issues.map((i) => i.code)).toEqual(["NO_DATA_ROWS"]);
  });

  it("an organization/property name that looks like a formula is written as plain text, never a formula", async () => {
    const buffer = await generateTemplate(ACCOMMODATION, { organizationName: "=HYPERLINK(\"http://x\")", propertyName: "+cmd" });
    expect(preflightXlsx(buffer, "t.xlsx").rawFormulaDetected).toBe(false);
  });
});

describe("Import-I — file security (preflight)", () => {
  it("rejects a non-.xlsx extension even when the content is a real workbook", async () => {
    const buffer = await filledAccommodation();
    expect(preflightCode(buffer, "rooms.csv")).toBe("NOT_XLSX_EXTENSION");
    expect(preflightCode(buffer, "rooms.xlsm")).toBe("NOT_XLSX_EXTENSION");
  });

  it("rejects a spoofed .xlsx that is actually text/CSV", () => {
    expect(preflightCode(Buffer.from("Room Label,Room Type Name\n101,Deluxe\n"), "rooms.xlsx")).toBe("NOT_A_ZIP");
  });

  it("rejects a legacy .xls / password-protected (OLE) file", () => {
    const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(512)]);
    expect(preflightCode(ole)).toBe("LEGACY_OR_ENCRYPTED_FILE");
  });

  it("rejects a malformed/truncated ZIP", async () => {
    const buffer = await filledAccommodation();
    expect(preflightCode(buffer.subarray(0, Math.floor(buffer.length / 2)))).toBe("MALFORMED_ZIP");
  });

  it("rejects a ZIP that is not a workbook", () => {
    expect(preflightCode(buildZip([{ name: "hello.txt", data: Buffer.from("hi") }]))).toBe("NOT_XLSX_CONTENT");
  });

  it("rejects external workbook links", () => {
    const zip = buildZip([
      { name: "[Content_Types].xml", data: XLSX_CONTENT_TYPES },
      { name: "xl/workbook.xml", data: MINIMAL_WORKBOOK_XML },
      { name: "xl/externalLinks/externalLink1.xml", data: Buffer.from("<externalLink/>") },
    ]);
    expect(preflightCode(zip)).toBe("EXTERNAL_LINKS");
  });

  it("rejects macro-enabled content", () => {
    const zip = buildZip([
      { name: "[Content_Types].xml", data: XLSX_CONTENT_TYPES },
      { name: "xl/workbook.xml", data: MINIMAL_WORKBOOK_XML },
      { name: "xl/vbaProject.bin", data: Buffer.from([1, 2, 3]) },
    ]);
    expect(preflightCode(zip)).toBe("MACRO_ENABLED");
  });

  it("rejects an encrypted ZIP entry", () => {
    expect(preflightCode(buildZip([{ name: "[Content_Types].xml", data: XLSX_CONTENT_TYPES, flags: 1 }]))).toBe("ENCRYPTED_ENTRY");
  });

  it("rejects a decompression bomb by its declared size before inflating it", () => {
    const zip = buildZip([{ name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(PREFLIGHT_LIMITS.maxEntryUncompressedBytes + 1024) }]);
    expect(zip.length).toBeLessThan(100 * 1024); // tiny on disk
    expect(preflightCode(zip)).toBe("DECOMPRESSION_LIMIT");
  });

  it("rejects an entry that lies about its size (inflation is hard-capped by zlib, not trusted)", () => {
    const zip = buildZip([{ name: "xl/worksheets/sheet1.xml", data: Buffer.alloc(8 * 1024 * 1024), declaredUncompressedSize: 1000 }]);
    expect(preflightCode(zip)).toBe("DECOMPRESSION_LIMIT");
  });

  it("rejects an abnormal compression ratio", () => {
    const zip = buildZip([{ name: "xl/sharedStrings.xml", data: Buffer.alloc(4 * 1024 * 1024) }]);
    expect(preflightCode(zip)).toBe("SUSPICIOUS_COMPRESSION_RATIO");
  });

  it("rejects too many worksheets", () => {
    const sheets = Array.from({ length: PREFLIGHT_LIMITS.maxWorksheets + 1 }, (_, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: Buffer.from("<worksheet/>") }));
    const zip = buildZip([{ name: "[Content_Types].xml", data: XLSX_CONTENT_TYPES }, { name: "xl/workbook.xml", data: MINIMAL_WORKBOOK_XML }, ...sheets]);
    expect(preflightCode(zip)).toBe("TOO_MANY_WORKSHEETS");
  });

  it("rejects an excessive number of cells before ExcelJS loads anything", () => {
    const cells = "<c r=\"A1\"/>".repeat(PREFLIGHT_LIMITS.maxCellElements + 1);
    const zip = buildZip([
      { name: "[Content_Types].xml", data: XLSX_CONTENT_TYPES },
      { name: "xl/workbook.xml", data: MINIMAL_WORKBOOK_XML },
      { name: "xl/worksheets/sheet1.xml", data: Buffer.from(`<worksheet><sheetData><row r="1">${cells}</row></sheetData></worksheet>`), method: 0 },
    ]);
    expect(preflightCode(zip)).toBe("TOO_MANY_CELLS");
  });

  it("accepts the real generated template", async () => {
    expect(preflightCode(await filledAccommodation())).toBeUndefined();
  });
});

describe("Import-I — structural validation (stage 1)", () => {
  it("rejects any formula cell outright and names the sheet and cell", async () => {
    const buffer = await filledAccommodation({ roomTypes: [["Deluxe", { formula: "1000*12", result: 12000 }]] });
    const parsed = await parse(buffer);
    expect(parsed.fatal).toBe(true);
    const issue = parsed.issues.find((i) => i.code === "FORMULA_NOT_ALLOWED")!;
    expect(issue.sheetName).toBe("Room Types");
    expect(issue.cellRef).toBe("B2");
    expect(parsed.rowsBySheet).toEqual({});
  });

  it("rejects a formula even on a non-data sheet", async () => {
    const buffer = await filledAccommodation({
      mutate: (wb) => {
        wb.getWorksheet(EXAMPLES_SHEET)!.getCell("H1").value = { formula: "NOW()" } as ExcelJS.CellValue;
      },
    });
    const parsed = await parse(buffer);
    expect(parsed.fatal).toBe(true);
    expect(parsed.issues.some((i) => i.code === "FORMULA_NOT_ALLOWED" && i.sheetName === EXAMPLES_SHEET)).toBe(true);
  });

  it("rejects a workbook that was not made from a template", async () => {
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Room Types").addRow(["Room Type Name *", "Nightly Rate (KSh) *"]);
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    const parsed = await parse(buffer);
    expect(parsed.fatal).toBe(true);
    expect(parsed.issues[0].code).toBe("NOT_A_TEMPLATE");
  });

  it("rejects the wrong workbook type and an outdated template version", async () => {
    const wrongType = await parse(await filledAccommodation({ mutate: (wb) => setMeta(wb, "workbookType", "SUPPLIERS") }));
    expect(wrongType.issues[0].code).toBe("WRONG_WORKBOOK_TYPE");
    const oldVersion = await parse(await filledAccommodation({ mutate: (wb) => setMeta(wb, "templateVersion", "ACCOMMODATION-0") }));
    expect(oldVersion.issues[0].code).toBe("TEMPLATE_VERSION_MISMATCH");
  });

  it("rejects a missing worksheet and an unsupported extra worksheet", async () => {
    const missing = await parse(await filledAccommodation({ mutate: (wb) => wb.removeWorksheet(wb.getWorksheet("Rooms")!.id) }));
    expect(missing.fatal).toBe(true);
    expect(missing.issues.map((i) => i.code)).toContain("MISSING_WORKSHEET");
    const extra = await parse(await filledAccommodation({ mutate: (wb) => wb.addWorksheet("Staff") }));
    expect(extra.fatal).toBe(true);
    expect(extra.issues.map((i) => i.code)).toContain("UNSUPPORTED_WORKSHEET");
  });

  it("rejects a missing required header, a duplicate header, and a protected (internal) column", async () => {
    const missingRequired = await parse(
      await filledAccommodation({ mutate: (wb) => (wb.getWorksheet("Room Types")!.getCell("B1").value = null) }),
    );
    expect(missingRequired.issues.map((i) => i.code)).toContain("MISSING_REQUIRED_COLUMN");

    const duplicate = await parse(
      await filledAccommodation({ mutate: (wb) => (wb.getWorksheet("Rooms")!.getCell("E1").value = "Floor") }),
    );
    expect(duplicate.issues.map((i) => i.code)).toContain("DUPLICATE_HEADER");

    const protectedCol = await parse(
      await filledAccommodation({ mutate: (wb) => (wb.getWorksheet("Rooms")!.getCell("E1").value = "propertyId") }),
    );
    expect(protectedCol.fatal).toBe(true);
    expect(protectedCol.issues.map((i) => i.code)).toContain("PROTECTED_COLUMN");

    const tenantCol = await parse(
      await filledAccommodation({ mutate: (wb) => (wb.getWorksheet("Room Types")!.getCell("G1").value = "Tenant ID") }),
    );
    expect(tenantCol.issues.map((i) => i.code)).toContain("PROTECTED_COLUMN");
  });

  it("a missing optional column is a warning, not a failure", async () => {
    const parsed = await parse(
      await filledAccommodation({
        roomTypes: [["Deluxe", 100]],
        mutate: (wb) => (wb.getWorksheet("Room Types")!.getCell("F1").value = null),
      }),
    );
    expect(parsed.fatal).toBe(false);
    expect(parsed.issues.find((i) => i.code === "MISSING_OPTIONAL_COLUMN")?.severity).toBe("WARNING");
  });

  it("rejects more than 500 data rows", async () => {
    const rooms = Array.from({ length: 501 }, (_, i) => [`R${i + 1}`, "Deluxe"]);
    const parsed = await parse(await filledAccommodation({ rooms }));
    expect(parsed.fatal).toBe(true);
    expect(parsed.issues[0].code).toBe("TOO_MANY_ROWS");
  });

  it("flags data typed outside the template columns instead of silently dropping it", async () => {
    const parsed = await parse(await filledAccommodation({ rooms: [["101", "Deluxe", "1", "East", "surprise"]] }));
    expect(parsed.issues.find((i) => i.code === "VALUE_OUTSIDE_TEMPLATE_COLUMNS")?.cellRef).toBe("E2");
    expect(parsed.rowsBySheet.ROOMS[0].hasFieldErrors).toBe(true);
  });
});

describe("Import-I — field validation (stage 2)", () => {
  it("normalizes valid values (decimal as fixed-point text, enum label to value, numeric label to text)", async () => {
    const parsed = await parse(
      await filledAccommodation({
        roomTypes: [["Deluxe King", "12,500.5", "long stay", 2, 0, "Nice"]],
        rooms: [[101, "Deluxe King", 1, null]],
      }),
    );
    expect(parsed.fatal).toBe(false);
    expect(parsed.issues.filter((i) => i.severity === "ERROR")).toEqual([]);
    expect(parsed.rowsBySheet.ROOM_TYPES[0].values).toEqual({
      name: "Deluxe King",
      basePrice: "12500.50",
      category: "LONG_STAY",
      maxAdults: 2,
      maxChildren: 0,
      description: "Nice",
    });
    expect(parsed.rowsBySheet.ROOMS[0].values).toEqual({ label: "101", roomTypeName: "Deluxe King", floor: "1", wing: null });
  });

  it("reports missing required fields per cell", async () => {
    const parsed = await parse(await filledAccommodation({ roomTypes: [[null, null, "Suite"]] }));
    const codes = parsed.issues.filter((i) => i.code === "REQUIRED_VALUE_MISSING").map((i) => i.cellRef);
    expect(codes).toEqual(["A2", "B2"]);
    expect(parsed.rowsBySheet.ROOM_TYPES[0].hasFieldErrors).toBe(true);
  });

  it("rejects invalid decimals: text, currency symbols, too many decimals, zero/negative", async () => {
    const parsed = await parse(
      await filledAccommodation({
        roomTypes: [
          ["A", "twelve"],
          ["B", "KSh 100"],
          ["C", "100.123"],
          ["D", 0],
          ["E", -5],
        ],
      }),
    );
    const byRow = (row: number) => parsed.issues.find((i) => i.rowNumber === row && i.columnName === "Nightly Rate (KSh)")?.code;
    expect(byRow(2)).toBe("INVALID_DECIMAL");
    expect(byRow(3)).toBe("INVALID_DECIMAL");
    expect(byRow(4)).toBe("TOO_MANY_DECIMALS");
    expect(byRow(5)).toBe("OUT_OF_RANGE");
    expect(byRow(6)).toBe("OUT_OF_RANGE");
  });

  it("rejects invalid integers and invalid enum options", async () => {
    const parsed = await parse(await filledAccommodation({ roomTypes: [["A", 100, "Penthouse", 1.5, -1]] }));
    const codes = Object.fromEntries(parsed.issues.filter((i) => i.rowNumber === 2).map((i) => [i.columnName, i.code]));
    expect(codes.Category).toBe("INVALID_OPTION");
    expect(codes["Max Adults"]).toBe("INVALID_INTEGER");
    expect(codes["Max Children"]).toBe("OUT_OF_RANGE");
  });

  it("rejects over-long text and Excel error values", async () => {
    const parsed = await parse(
      await filledAccommodation({
        rooms: [["X".repeat(51), "Deluxe"]],
        mutate: (wb) => (wb.getWorksheet("Room Types")!.getCell("A2").value = { error: "#REF!" } as ExcelJS.CellValue),
      }),
    );
    expect(parsed.issues.find((i) => i.sheetName === "Rooms" && i.columnName === "Room Label")?.code).toBe("TEXT_TOO_LONG");
    expect(parsed.issues.find((i) => i.sheetName === "Room Types" && i.cellRef === "A2")?.code).toBe("CELL_ERROR_VALUE");
  });

  it("does not skip a genuine row that looks like the examples", async () => {
    const parsed = await parse(await filledAccommodation({ roomTypes: [["Deluxe King", "12500.00", "Deluxe", "2", "1", "King bed, garden view, walk-in shower."]] }));
    expect(parsed.rowsBySheet.ROOM_TYPES).toHaveLength(1);
  });
});

describe("Import-I — output sanitization", () => {
  it("neutralizes formula-like values in the downloadable issue report", () => {
    expect(neutralizeSpreadsheetValue("=1+1")).toBe("'=1+1");
    expect(neutralizeSpreadsheetValue("+SUM(A1)")).toBe("'+SUM(A1)");
    expect(neutralizeSpreadsheetValue("-2")).toBe("'-2");
    expect(neutralizeSpreadsheetValue("@cmd")).toBe("'@cmd");
    expect(neutralizeSpreadsheetValue("Deluxe")).toBe("Deluxe");
    const csv = issuesToCsv([
      { sheetName: "Rooms", rowNumber: 2, columnName: "Room Label", cellRef: "A2", severity: "ERROR", code: "X", message: '=HYPERLINK("http://evil")' },
    ]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(csv).not.toMatch(/,"=HYPERLINK/);
  });

  it("sanitizes uploaded file names", () => {
    expect(sanitizeFileName("C:\\fakepath\\..\\rooms.xlsx")).toBe("rooms.xlsx");
    expect(sanitizeFileName("a\u0000b.xlsx")).toBe("ab.xlsx");
  });
});
