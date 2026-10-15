import ExcelJS from "exceljs";
import {
  EXAMPLES_SHEET,
  IMPORT_LIMITS,
  MANIFEST_SHEET,
  MASTER_LIMITS,
  MASTER_TEMPLATE_VERSION,
  MASTER_WORKBOOK_ID,
  META_SHEET,
  START_HERE_SHEET,
  requiredMarker,
  type AvailableWorkbookDef,
  type ImportColumnDef,
  type ImportSheetDef,
} from "./importRegistry.js";

// XLSX template generation, from the registry only (so the template and
// the parser can't drift). One code path produces both an individual
// workbook and the master onboarding workbook — the master simply lays
// out several workbooks' sheets (under their master tab names) in one
// file, with a Manifest sheet and a section list in the hidden marker.
// Formatting follows the one existing ExcelJS export
// (accounting/reportExportService.ts: bold header row, explicit widths,
// #,##0.00 money format) plus the product's brand colors
// (web/src/styles.css: --primary #14503F, --gold #C79A4B, --gold-soft
// #F7EEDA, --ink #0E2A22).
//
// Example data lives ONLY on a separate "Examples" worksheet that the
// parser never reads as data — so there is no "skip rows that look like
// examples" heuristic that could silently drop a genuine customer row.

const BRAND = {
  primary: "FF14503F",
  gold: "FFC79A4B",
  goldSoft: "FFF7EEDA",
  ink: "FF0E2A22",
  hairline: "FFE4DCCC",
  white: "FFFFFFFF",
  optionalHeader: "FF3B7B59",
};

export interface TemplateContext {
  organizationName: string;
  propertyName: string | null; // null only for tenant-wide workbooks
}

interface LaidOutSheet {
  sheetDef: ImportSheetDef;
  tabName: string;
  workbookDef: AvailableWorkbookDef;
}

function columnLetter(index: number): string {
  let n = index;
  let s = "";
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function describeRule(column: ImportColumnDef): string {
  const parts: string[] = [];
  switch (column.type) {
    case "text":
      parts.push(`Text, up to ${column.maxLength ?? IMPORT_LIMITS.maxCellTextLength} characters`);
      if (column.format === "email") parts.push("a valid email address");
      break;
    case "integer":
      parts.push("Whole number");
      break;
    case "decimal":
      parts.push(`Number, up to ${column.decimals ?? 2} decimal places`);
      break;
    case "enum":
      parts.push(`One of: ${(column.options ?? []).map((o) => o.label).join(", ")}`);
      break;
    case "boolean":
      parts.push("Yes or No");
      break;
    case "date":
      parts.push("Date as YYYY-MM-DD");
      break;
    case "list":
      parts.push(column.options ? "Entries separated by semicolons (from the allowed list)" : "Entries separated by semicolons");
      break;
  }
  if (column.min !== undefined && (column.type === "integer" || column.type === "decimal") && column.min > -1_000_000) {
    parts.push(column.minExclusive ? `greater than ${column.min}` : `${column.min} or more`);
  }
  if (column.reference) parts.push(`must match a ${column.reference.entityLabel} by ${column.reference.matchBy}`);
  if (column.blankMeans) parts.push(`blank means ${column.blankMeans}`);
  return parts.join("; ");
}

function styleHeaderCell(cell: ExcelJS.Cell, required: boolean) {
  cell.font = { bold: true, color: { argb: BRAND.white } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: required ? BRAND.primary : BRAND.optionalHeader } };
  cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  cell.border = { bottom: { style: "medium", color: { argb: BRAND.gold } } };
}

function listFormula(labels: string[]): string {
  return `"${labels.join(",")}"`;
}

function addDataSheet(workbook: ExcelJS.Workbook, sheetDef: ImportSheetDef, tabName: string, preparedRows: number) {
  const sheet = workbook.addWorksheet(tabName, {
    views: [{ state: "frozen", ySplit: 1 }],
    properties: { tabColor: { argb: BRAND.primary } },
  });
  sheet.columns = sheetDef.columns.map((c) => ({ header: requiredMarker(c), key: c.key, width: c.width ?? 18 }));
  const header = sheet.getRow(1);
  header.height = 30;
  sheetDef.columns.forEach((column, i) => {
    const cell = header.getCell(i + 1);
    styleHeaderCell(cell, column.required);
    cell.note = `${column.required ? "REQUIRED. " : "Optional. "}${column.description}\nExample: ${column.example}`;
  });

  sheetDef.columns.forEach((column, i) => {
    const letter = columnLetter(i + 1);
    for (let r = 2; r <= preparedRows + 1; r++) {
      const cell = sheet.getCell(`${letter}${r}`);
      // Text-like columns (including dates written as YYYY-MM-DD and
      // semicolon lists) are formatted as Text so Excel keeps exactly
      // what was typed: 101 stays "101", labels are never turned into dates.
      if (column.type === "text" || column.type === "date" || column.type === "list") cell.numFmt = "@";
      if (column.type === "decimal") cell.numFmt = "#,##0.00";
      if (column.type === "integer") cell.numFmt = "0";
      if (column.type === "enum" || column.type === "boolean") {
        const labels = column.type === "boolean" ? ["Yes", "No"] : (column.options ?? []).map((o) => o.label);
        cell.dataValidation = {
          type: "list",
          allowBlank: !column.required,
          formulae: [listFormula(labels)],
          showErrorMessage: true,
          errorStyle: "stop",
          errorTitle: column.header,
          error: `Choose a value from the list: ${labels.join(", ")}`,
        };
      } else if (column.type === "decimal" && column.min !== undefined) {
        cell.dataValidation = {
          type: "decimal",
          operator: column.minExclusive ? "greaterThan" : "greaterThanOrEqual",
          allowBlank: true,
          formulae: [column.min],
          showErrorMessage: true,
          errorTitle: column.header,
          error: `${column.header} must be ${column.minExclusive ? "greater than" : "at least"} ${column.min}.`,
        };
      } else if (column.type === "integer" && column.min !== undefined && column.min > -1_000_000) {
        cell.dataValidation = {
          type: "whole",
          operator: column.minExclusive ? "greaterThan" : "greaterThanOrEqual",
          allowBlank: true,
          formulae: [column.min],
          showErrorMessage: true,
          errorTitle: column.header,
          error: `${column.header} must be a whole number ${column.minExclusive ? "greater than" : "of at least"} ${column.min}.`,
        };
      } else if (column.type === "text" && column.maxLength) {
        cell.dataValidation = {
          type: "textLength",
          operator: "lessThanOrEqual",
          allowBlank: true,
          formulae: [column.maxLength],
          showErrorMessage: true,
          errorTitle: column.header,
          error: `${column.header} can be at most ${column.maxLength} characters.`,
        };
      }
    }
  });
}

function startHereBase(workbook: ExcelJS.Workbook) {
  const sheet = workbook.addWorksheet(START_HERE_SHEET, { properties: { tabColor: { argb: BRAND.gold } } });
  sheet.columns = [
    { key: "a", width: 26 },
    { key: "b", width: 26 },
    { key: "c", width: 12 },
    { key: "d", width: 58 },
    { key: "e", width: 22 },
  ];
  const section = (text: string) => {
    const row = sheet.addRow([text]);
    row.font = { bold: true, size: 13, color: { argb: BRAND.primary } };
    row.getCell(1).border = { bottom: { style: "thin", color: { argb: BRAND.gold } } };
  };
  const line = (label: string, text: string) => {
    const row = sheet.addRow([label, text]);
    row.getCell(1).font = { bold: true };
    sheet.mergeCells(row.number, 2, row.number, 5);
    row.getCell(2).alignment = { wrapText: true, vertical: "top" };
    row.height = Math.max(18, Math.ceil(text.length / 95) * 16);
  };
  return { sheet, section, line };
}

const VALIDATION_ONLY_NOTICE =
  "Uploading this file VALIDATES it and shows a preview. It does NOT import or change any data yet — importing (actually creating records) arrives in a later release, and will re-check your file and ask you to confirm first. The organization and property are taken from your sign-in and the property selected in the app — never from this file.";

function addCommonRules(line: (label: string, text: string) => void, maxRows: number, extra?: string) {
  line("Required fields", 'Columns whose header ends with " *" (dark green) are required. Lighter green columns are optional — leave them blank if they do not apply.');
  line("One row per record", "Start on row 2, directly under the headers. Do not change the header row, rename worksheets, or add/remove/reorder columns.");
  line("References", "Where a column refers to another sheet (for example a room's Room Type Name or a menu item's Category Name), type the name exactly as it appears on that sheet or as it already exists in the app — capital letters and spaces must match. You never need internal ID numbers.");
  line("Examples", `See the "${EXAMPLES_SHEET}" worksheet for sample rows. That sheet is never imported, so you do not need to delete it.`);
  line("Duplicates", "Records that already exist are skipped, never overwritten. A name repeated within this file is an error. If two existing records share a name, rows that refer to that name are rejected as ambiguous rather than guessed.");
  line("Formulas", "Formulas are not allowed anywhere in the file. Type plain values. A file containing any formula is rejected so nothing is calculated or trusted from a cached result.");
  line("Dates, Yes/No, lists", "Type dates as YYYY-MM-DD (e.g. 2024-03-01). Yes/No columns have a dropdown. Columns that take several values use semicolons, e.g. Projector; WiFi.");
  line("Never in this file", "Logins, passwords, roles or permissions, opening stock quantities, payments, prices already charged to guests, or reservations. Columns like these are rejected.");
  line("Limits", `Up to ${maxRows} data rows per upload, file size up to ${Math.round(IMPORT_LIMITS.maxUploadBytes / 1024 / 1024)} MB, .xlsx only (no macros, external links, or passwords).${extra ? ` ${extra}` : ""}`);
  line("How validation works", "After you upload, every row is checked for missing values, formats, references, and duplicates. You get a row-by-row preview showing what would be created, skipped, or needs fixing.");
}

function addColumnReference(sheet: ExcelJS.Worksheet, section: (t: string) => void, laidOut: LaidOutSheet[]) {
  section("Column reference");
  const headerRow = sheet.addRow(["Worksheet", "Column", "Required", "Rules", "Example"]);
  headerRow.eachCell((cell) => styleHeaderCell(cell, true));
  for (const { sheetDef, tabName } of laidOut) {
    for (const column of sheetDef.columns) {
      const row = sheet.addRow([tabName, column.header, column.required ? "Required" : "Optional", `${column.description} ${describeRule(column)}.`, column.example]);
      row.getCell(4).alignment = { wrapText: true, vertical: "top" };
      row.getCell(5).numFmt = "@";
      row.eachCell((cell) => (cell.border = { bottom: { style: "hair", color: { argb: BRAND.hairline } } }));
    }
  }
}

function addStartHere(workbook: ExcelJS.Workbook, workbookDef: AvailableWorkbookDef, context: TemplateContext, laidOut: LaidOutSheet[]) {
  const { sheet, section, line } = startHereBase(workbook);
  const title = sheet.addRow([`${workbookDef.displayName} import template`]);
  title.font = { bold: true, size: 18, color: { argb: BRAND.ink } };
  sheet.addRow([`Template version ${workbookDef.templateVersion} · Hospitality Core`]).font = { italic: true, color: { argb: "FF6B6B6B" } };
  sheet.addRow([]);

  section("What this workbook is for");
  line("Purpose", workbookDef.description);
  line("Organization", context.organizationName);
  line("Property", context.propertyName ?? "Organization-wide (not tied to one property)");
  line(
    "Applies to",
    workbookDef.businessUnitId
      ? `Organizations with the ${workbookDef.displayName} business unit active at this property.`
      : workbookDef.scope === "TENANT"
        ? "Every organization (organization-wide master data)."
        : "Every organization (master data for the property selected in the app).",
  );
  line("Status", "Ready for data entry: yes. Ready for validation: yes. Ready for import (creating records): not yet.");
  line("Important", VALIDATION_ONLY_NOTICE);
  sheet.addRow([]);

  section("How to fill it in");
  const order = laidOut.map((s, i) => `${i + 1}. ${s.tabName}`).join("   ");
  line("Order", `Complete the worksheets in this order: ${order}. Later sheets refer to earlier ones.`);
  for (const { sheetDef, tabName } of laidOut) line(tabName, sheetDef.description);
  addCommonRules(line, IMPORT_LIMITS.maxDataRowsPerJob);
  sheet.addRow([]);
  addColumnReference(sheet, section, laidOut);
}

function addMasterStartHere(workbook: ExcelJS.Workbook, sections: AvailableWorkbookDef[], context: TemplateContext, laidOut: LaidOutSheet[]) {
  const { sheet, section, line } = startHereBase(workbook);
  const title = sheet.addRow(["Master onboarding workbook"]);
  title.font = { bold: true, size: 18, color: { argb: BRAND.ink } };
  sheet.addRow([`Template version ${MASTER_TEMPLATE_VERSION} · Hospitality Core`]).font = { italic: true, color: { argb: "FF6B6B6B" } };
  sheet.addRow([]);

  section("What this workbook is for");
  line("Purpose", "One file to collect all of this property's setup data across the business units you can manage. Each sheet is exactly the same as the matching sheet in that business unit's own template.");
  line("Organization", context.organizationName);
  line("Property", context.propertyName ?? "—");
  line("Sections included", sections.map((s) => s.displayName).join(", "));
  line("Status", "Ready for data entry: yes. Ready for validation: yes. Ready for import (creating records): not yet.");
  line("Important", VALIDATION_ONLY_NOTICE);
  line("Manifest", `The "${MANIFEST_SHEET}" sheet lists every data sheet with the business-unit template and version it belongs to. Do not edit it.`);
  line("Empty sheets", "Leave a sheet empty if it does not apply to you — empty sheets are fine. Do not delete sheets.");
  line("Across sheets", "Inventory supplier links may name suppliers from this file's Suppliers sheet, and transport drivers may name staff from this file's Staff sheet (by Employee Number).");
  sheet.addRow([]);

  section("How to fill it in");
  const order = laidOut.map((s, i) => `${i + 1}. ${s.tabName}`).join("   ");
  line("Order", `Complete the worksheets in this order: ${order}.`);
  addCommonRules(line, MASTER_LIMITS.maxDataRowsPerJob, `Each worksheet holds up to ${MASTER_LIMITS.maxDataRowsPerSheet} rows (formatting is pre-applied to the first ${MASTER_LIMITS.preparedRowsPerSheet}).`);
  sheet.addRow([]);
  addColumnReference(sheet, section, laidOut);
}

function addManifest(workbook: ExcelJS.Workbook, laidOut: LaidOutSheet[]) {
  const sheet = workbook.addWorksheet(MANIFEST_SHEET, { properties: { tabColor: { argb: "FF9E9E9E" } } });
  sheet.columns = [
    { key: "a", width: 34 },
    { key: "b", width: 28 },
    { key: "c", width: 22 },
    { key: "d", width: 26 },
  ];
  sheet.addRow(["Manifest — which template each sheet belongs to. Informational; do not edit."]).font = { bold: true, color: { argb: BRAND.ink } };
  sheet.addRow([]);
  const header = sheet.addRow(["Worksheet", "Business unit template", "Template version", "Same as sheet"]);
  header.eachCell((cell) => styleHeaderCell(cell, true));
  for (const { tabName, workbookDef, sheetDef } of laidOut) {
    const row = sheet.addRow([tabName, workbookDef.displayName, workbookDef.templateVersion, `${workbookDef.displayName} → ${sheetDef.name}`]);
    row.eachCell((cell) => (cell.numFmt = "@"));
  }
}

function addExamples(workbook: ExcelJS.Workbook, laidOut: LaidOutSheet[]) {
  const sheet = workbook.addWorksheet(EXAMPLES_SHEET, { properties: { tabColor: { argb: "FF9E9E9E" } } });
  const banner = sheet.addRow(["EXAMPLES ONLY — this worksheet is never imported. Copy the pattern, not the rows."]);
  banner.font = { bold: true, color: { argb: BRAND.ink } };
  banner.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND.goldSoft } };
  sheet.addRow([]);

  let maxCols = 1;
  for (const { sheetDef, tabName } of laidOut) {
    sheet.addRow([tabName]).font = { bold: true, size: 12, color: { argb: BRAND.primary } };
    const header = sheet.addRow(sheetDef.columns.map((c) => requiredMarker(c)));
    header.eachCell((cell, i) => styleHeaderCell(cell, sheetDef.columns[i - 1].required));
    const examples = EXAMPLE_ROWS[sheetDef.id] ?? [sheetDef.columns.map((c) => c.example)];
    for (const values of examples) {
      const row = sheet.addRow(values);
      row.eachCell((cell) => (cell.numFmt = "@"));
    }
    sheet.addRow([]);
    maxCols = Math.max(maxCols, sheetDef.columns.length);
  }
  for (let i = 1; i <= maxCols; i++) sheet.getColumn(i).width = 24;
}

// A few coherent rows per sheet (child rows reference the parent examples),
// so the pattern of a same-workbook reference is visible. Sheets without an
// entry fall back to one row built from each column's own example.
const EXAMPLE_ROWS: Record<string, string[][]> = {
  ROOM_TYPES: [
    ["Deluxe King", "12500.00", "Deluxe", "2", "1", "King bed, garden view, walk-in shower."],
    ["Standard Twin", "8000.00", "Standard", "2", "0", "Two single beds."],
  ],
  ROOMS: [
    ["101", "Deluxe King", "1", "Garden Wing"],
    ["102", "Deluxe King", "1", "Garden Wing"],
    ["201", "Standard Twin", "2", ""],
  ],
  DEPARTMENTS: [
    ["Front Office", "FO", "This property", "Accommodation", "Reception and guest relations.", "1"],
    ["Finance", "FIN", "Organization-wide", "", "Shared finance team.", "2"],
  ],
  POSITIONS: [
    ["Front Office Manager", "FOM", "FO", "", "This property", "Accommodation", "", "1"],
    ["Front Desk Agent", "FDA", "Front Office", "FOM", "This property", "Accommodation", "", "2"],
  ],
  STAFF: [
    ["Grace Achieng", "EMP-0100", "Front Office Manager", "+254 711 000 001", "grace@example.com", "2021-01-15", "This property", "Accommodation", "", "FOM"],
    ["Mary Wanjiku", "EMP-0001", "Front Desk Agent", "+254 711 000 000", "mary@example.com", "2024-03-01", "This property", "Accommodation", "EMP-0100", "Front Desk Agent"],
  ],
  RESTAURANT_CATEGORIES: [
    ["Starters", "", "1"],
    ["Mains", "", "2"],
  ],
  RESTAURANT_MENU_ITEMS: [
    ["Mains", "Grilled Tilapia", "1450.00", "Whole tilapia, ugali, kachumbari.", "MN-001", "600.00", "20", "gluten-free; contains fish", "", "1"],
    ["Starters", "Samosa Platter", "650.00", "", "ST-001", "", "10", "vegetarian", "", "1"],
  ],
  TRANSFER_LOCATIONS: [
    ["Jomo Kenyatta International Airport", "Airport", "Airport North Rd, Nairobi", "1"],
    ["Hotel Main Entrance", "Pickup", "", "2"],
  ],
  INVENTORY_ITEMS: [
    ["Chicken Breast", "kg", "Food & Beverage", "Restaurant", "20", "50", "carton", "10", "Yes"],
    ["Bath Towel", "pieces", "Linens", "", "100", "", "", "", "No"],
  ],
};

function addMeta(workbook: ExcelJS.Workbook, entries: [string, string][]) {
  // Structure marker only: tells the parser which template, version (and,
  // for the master workbook, which sections) this file came from. It is
  // NEVER used to decide tenant or property scope, nor to authorize a
  // section — the server re-checks every section against the signed-in
  // user at upload time.
  const sheet = workbook.addWorksheet(META_SHEET, { state: "veryHidden" });
  for (const [k, v] of entries) sheet.addRow([k, v]);
}

function newWorkbook(title: string): ExcelJS.Workbook {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Hospitality Core";
  workbook.created = new Date();
  workbook.title = title;
  return workbook;
}

export async function generateTemplate(workbookDef: AvailableWorkbookDef, context: TemplateContext): Promise<Buffer> {
  const workbook = newWorkbook(`${workbookDef.displayName} import template`);
  const laidOut: LaidOutSheet[] = workbookDef.sheets.map((sheetDef) => ({ sheetDef, tabName: sheetDef.name, workbookDef }));
  addStartHere(workbook, workbookDef, context, laidOut);
  for (const s of laidOut) addDataSheet(workbook, s.sheetDef, s.tabName, IMPORT_LIMITS.maxDataRowsPerJob);
  addExamples(workbook, laidOut);
  addMeta(workbook, [
    ["workbookType", workbookDef.id],
    ["templateVersion", workbookDef.templateVersion],
  ]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

// sections: the workbooks the signed-in user may import at this property,
// in registry order (shared master data first).
export async function generateMasterTemplate(sections: AvailableWorkbookDef[], context: TemplateContext): Promise<Buffer> {
  const workbook = newWorkbook("Master onboarding workbook");
  const laidOut: LaidOutSheet[] = sections.flatMap((workbookDef) => workbookDef.sheets.map((sheetDef) => ({ sheetDef, tabName: sheetDef.masterName, workbookDef })));
  addMasterStartHere(workbook, sections, context, laidOut);
  addManifest(workbook, laidOut);
  for (const s of laidOut) addDataSheet(workbook, s.sheetDef, s.tabName, MASTER_LIMITS.preparedRowsPerSheet);
  addExamples(workbook, laidOut);
  addMeta(workbook, [
    ["workbookType", MASTER_WORKBOOK_ID],
    ["templateVersion", MASTER_TEMPLATE_VERSION],
    ...sections.map((s): [string, string] => [`section:${s.id}`, s.templateVersion]),
  ]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function templateFileName(workbookDef: AvailableWorkbookDef): string {
  return `hospitality-core-${workbookDef.id.toLowerCase().replace(/_/g, "-")}-template-${workbookDef.templateVersion.toLowerCase()}.xlsx`;
}

export function masterTemplateFileName(): string {
  return `hospitality-core-master-onboarding-template-${MASTER_TEMPLATE_VERSION.toLowerCase()}.xlsx`;
}
