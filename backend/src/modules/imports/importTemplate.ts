import ExcelJS from "exceljs";
import {
  EXAMPLES_SHEET,
  IMPORT_LIMITS,
  META_SHEET,
  START_HERE_SHEET,
  requiredMarker,
  type AvailableWorkbookDef,
  type ImportColumnDef,
  type ImportSheetDef,
} from "./importRegistry.js";

// Import-I — XLSX template generation, from the registry only (so the
// template and the parser can't drift). Formatting follows the one
// existing ExcelJS export (accounting/reportExportService.ts: bold header
// row, explicit widths, #,##0.00 money format) plus the product's brand
// colors (web/src/styles.css: --primary #14503F, --gold #C79A4B,
// --gold-soft #F7EEDA, --ink #0E2A22).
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

const PREPARED_ROWS = IMPORT_LIMITS.maxDataRowsPerJob; // formatting/dropdowns applied to rows 2..501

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
  }
  if (column.min !== undefined && column.type !== "text") parts.push(column.minExclusive ? `greater than ${column.min}` : `${column.min} or more`);
  if (column.reference) parts.push(`must match a ${column.reference.entityLabel} name exactly`);
  return parts.join("; ");
}

function styleHeaderCell(cell: ExcelJS.Cell, required: boolean) {
  cell.font = { bold: true, color: { argb: BRAND.white } };
  cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: required ? BRAND.primary : BRAND.optionalHeader } };
  cell.alignment = { vertical: "middle", horizontal: "left", wrapText: true };
  cell.border = { bottom: { style: "medium", color: { argb: BRAND.gold } } };
}

function addDataSheet(workbook: ExcelJS.Workbook, sheetDef: ImportSheetDef) {
  const sheet = workbook.addWorksheet(sheetDef.name, {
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
    for (let r = 2; r <= PREPARED_ROWS + 1; r++) {
      const cell = sheet.getCell(`${letter}${r}`);
      if (column.type === "text") cell.numFmt = "@"; // keeps 101 as "101", stops Excel turning labels into dates
      if (column.type === "decimal") cell.numFmt = "#,##0.00";
      if (column.type === "integer") cell.numFmt = "0";
      if (column.type === "enum") {
        cell.dataValidation = {
          type: "list",
          allowBlank: !column.required,
          formulae: [`"${(column.options ?? []).map((o) => o.label).join(",")}"`],
          showErrorMessage: true,
          errorStyle: "stop",
          errorTitle: column.header,
          error: `Choose a value from the list: ${(column.options ?? []).map((o) => o.label).join(", ")}`,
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
      } else if (column.type === "integer" && column.min !== undefined) {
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

function addStartHere(workbook: ExcelJS.Workbook, workbookDef: AvailableWorkbookDef, context: TemplateContext) {
  const sheet = workbook.addWorksheet(START_HERE_SHEET, { properties: { tabColor: { argb: BRAND.gold } } });
  sheet.columns = [
    { key: "a", width: 26 },
    { key: "b", width: 22 },
    { key: "c", width: 12 },
    { key: "d", width: 58 },
    { key: "e", width: 22 },
  ];

  const title = sheet.addRow([`${workbookDef.displayName} import template`]);
  title.font = { bold: true, size: 18, color: { argb: BRAND.ink } };
  sheet.addRow([`Template version ${workbookDef.templateVersion} · Hospitality Core`]).font = { italic: true, color: { argb: "FF6B6B6B" } };
  sheet.addRow([]);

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

  section("What this workbook is for");
  line("Purpose", workbookDef.description);
  line("Organization", context.organizationName);
  line("Property", context.propertyName ?? "Organization-wide (not tied to one property)");
  line(
    "Applies to",
    workbookDef.businessUnitId
      ? `Organizations with the ${workbookDef.displayName} business unit active at this property.`
      : "Every organization (organization-wide master data).",
  );
  line(
    "Important",
    `Uploading this file VALIDATES it and shows a preview. It does NOT import or change any data. The property is taken from your sign-in and the property selected in the app — never from this file.`,
  );
  sheet.addRow([]);

  section("How to fill it in");
  const order = workbookDef.sheets.map((s, i) => `${i + 1}. ${s.name}`).join("   ");
  line("Order", `Complete the worksheets in this order: ${order}. Later sheets refer to earlier ones.`);
  line("Required fields", 'Columns whose header ends with " *" (dark green) are required. Lighter green columns are optional — leave them blank if they do not apply.');
  line("One row per record", "Start on row 2, directly under the headers. Do not leave the header row, rename worksheets, or add/remove/reorder columns.");
  line("References", "Where a column refers to another sheet (for example a room's Room Type Name), type the name exactly as it appears on that sheet or as it already exists in the app — capital letters and spaces must match.");
  line("Examples", `See the "${EXAMPLES_SHEET}" worksheet for sample rows. That sheet is never imported, so you do not need to delete it.`);
  line("Duplicates", "Records that already exist at this property are skipped, never overwritten. A name or label repeated within this file is an error. If two existing records share a name, rows that refer to that name are rejected as ambiguous rather than guessed.");
  line("Formulas", "Formulas are not allowed anywhere in the file. Type plain values. A file containing any formula is rejected so nothing is calculated or trusted from a cached result.");
  line("Limits", `Up to ${IMPORT_LIMITS.maxDataRowsPerJob} data rows per upload, file size up to ${Math.round(IMPORT_LIMITS.maxUploadBytes / 1024 / 1024)} MB, .xlsx only (no macros, external links, or passwords).`);
  line("How validation works", "After you upload, every row is checked for missing values, formats, references, and duplicates. You get a row-by-row preview showing what would be created, skipped, or needs fixing.");
  sheet.addRow([]);

  section("Column reference");
  const headerRow = sheet.addRow(["Worksheet", "Column", "Required", "Rules", "Example"]);
  headerRow.eachCell((cell) => styleHeaderCell(cell, true));
  for (const sheetDef of workbookDef.sheets) {
    for (const column of sheetDef.columns) {
      const row = sheet.addRow([sheetDef.name, column.header, column.required ? "Required" : "Optional", `${column.description} ${describeRule(column)}.`, column.example]);
      row.getCell(4).alignment = { wrapText: true, vertical: "top" };
      row.getCell(5).numFmt = "@";
      row.eachCell((cell) => (cell.border = { bottom: { style: "hair", color: { argb: BRAND.hairline } } }));
    }
  }
}

function addExamples(workbook: ExcelJS.Workbook, workbookDef: AvailableWorkbookDef) {
  const sheet = workbook.addWorksheet(EXAMPLES_SHEET, { properties: { tabColor: { argb: "FF9E9E9E" } } });
  const banner = sheet.addRow(["EXAMPLES ONLY — this worksheet is never imported. Copy the pattern, not the rows."]);
  banner.font = { bold: true, color: { argb: BRAND.ink } };
  banner.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: BRAND.goldSoft } };
  sheet.addRow([]);

  let maxCols = 1;
  for (const sheetDef of workbookDef.sheets) {
    sheet.addRow([sheetDef.name]).font = { bold: true, size: 12, color: { argb: BRAND.primary } };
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

// A few coherent rows per sheet (the Rooms examples reference the Room
// Types examples), so the pattern of a same-workbook reference is visible.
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
};

function addMeta(workbook: ExcelJS.Workbook, workbookDef: AvailableWorkbookDef) {
  // Structure marker only: tells the parser which template and version
  // this file came from. It is NEVER used to decide tenant or property
  // scope (those come from the authenticated request).
  const sheet = workbook.addWorksheet(META_SHEET, { state: "veryHidden" });
  sheet.addRow(["workbookType", workbookDef.id]);
  sheet.addRow(["templateVersion", workbookDef.templateVersion]);
}

export async function generateTemplate(workbookDef: AvailableWorkbookDef, context: TemplateContext): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Hospitality Core";
  workbook.created = new Date();
  workbook.title = `${workbookDef.displayName} import template`;

  addStartHere(workbook, workbookDef, context);
  for (const sheetDef of workbookDef.sheets) addDataSheet(workbook, sheetDef);
  addExamples(workbook, workbookDef);
  addMeta(workbook, workbookDef);

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export function templateFileName(workbookDef: AvailableWorkbookDef): string {
  return `hospitality-core-${workbookDef.id.toLowerCase().replace(/_/g, "-")}-template-${workbookDef.templateVersion.toLowerCase()}.xlsx`;
}
