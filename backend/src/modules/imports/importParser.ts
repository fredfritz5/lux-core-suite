import ExcelJS from "exceljs";
import {
  EXAMPLES_SHEET,
  IMPORT_LIMITS,
  META_SHEET,
  PROTECTED_HEADER_PATTERNS,
  START_HERE_SHEET,
  requiredMarker,
  type AvailableWorkbookDef,
  type ImportColumnDef,
  type ImportSheetDef,
} from "./importRegistry.js";

// Import-I stages 1 (structural) and 2 (field) — driven entirely by the
// registry definition of the workbook being validated. Stages 3/4
// (relationship + business) need the database and live in the
// per-workbook validator (accommodationValidator.ts).
//
// Precondition: the buffer has already passed preflightXlsx(), so the
// ExcelJS load below is bounded in size, entry count, cell count, and
// decompressed bytes. This module never evaluates a formula and never
// reads a formula's cached result: any formula cell anywhere in the
// workbook is a hard rejection (approval spec §11, brief Part G).

export type IssueSeverity = "ERROR" | "WARNING";

export interface IssueDraft {
  sheetName: string | null;
  rowNumber: number | null;
  columnName: string | null;
  cellRef: string | null;
  severity: IssueSeverity;
  code: string;
  message: string;
}

export type NormalizedValue = string | number | null;

export interface ParsedRow {
  rowNumber: number;
  values: Record<string, NormalizedValue>;
  // True when any field-level ERROR was raised for this row — the row is
  // already INVALID before relationship checks run.
  hasFieldErrors: boolean;
}

export interface ParsedWorkbook {
  // Fatal = the file cannot be previewed at all (wrong template, formula,
  // structural damage). Row-level problems are never fatal; they show up
  // per row in the preview instead.
  fatal: boolean;
  issues: IssueDraft[];
  rowsBySheet: Record<string, ParsedRow[]>;
  totalDataRows: number;
}

export function fileIssue(code: string, message: string, severity: IssueSeverity = "ERROR"): IssueDraft {
  return { sheetName: null, rowNumber: null, columnName: null, cellRef: null, severity, code, message };
}

function normalizeHeader(text: string): string {
  return text.replace(/\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

// Every non-formula cell value ExcelJS can produce, reduced to the plain
// value a customer actually typed. Returns a discriminated result so the
// caller can produce a precise per-cell message instead of guessing.
type CellRead =
  | { kind: "empty" }
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "date"; value: Date }
  | { kind: "error"; value: string }
  | { kind: "formula" };

function isFormulaCell(cell: ExcelJS.Cell): boolean {
  if (cell.type === ExcelJS.ValueType.Formula) return true;
  const v = cell.value as unknown;
  return Boolean(v && typeof v === "object" && ("formula" in (v as object) || "sharedFormula" in (v as object)));
}

function readCell(cell: ExcelJS.Cell): CellRead {
  if (isFormulaCell(cell)) return { kind: "formula" };
  const v = cell.value as unknown;
  if (v === null || v === undefined) return { kind: "empty" };
  if (typeof v === "string") return v.trim() === "" ? { kind: "empty" } : { kind: "string", value: v.trim() };
  if (typeof v === "number") return Number.isFinite(v) ? { kind: "number", value: v } : { kind: "error", value: String(v) };
  if (typeof v === "boolean") return { kind: "boolean", value: v };
  if (v instanceof Date) return { kind: "date", value: v };
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("error" in o) return { kind: "error", value: String(o.error) };
    if (Array.isArray(o.richText)) {
      const text = (o.richText as { text?: string }[]).map((r) => r.text ?? "").join("").trim();
      return text === "" ? { kind: "empty" } : { kind: "string", value: text };
    }
    if (typeof o.text === "string") {
      // Hyperlink cell — only the visible text is data; the link target is ignored.
      const text = o.text.trim();
      return text === "" ? { kind: "empty" } : { kind: "string", value: text };
    }
  }
  return { kind: "error", value: "unsupported cell content" };
}

// A number typed into a text column (Excel turns "101" into 101) becomes
// its plain string form, never "101.0" or "1.01E+2".
function numberToPlainString(n: number): string {
  if (Number.isInteger(n)) return n.toString();
  return n.toString();
}

const DECIMAL_TEXT = /^-?\d{1,3}(,\d{3})*(\.\d+)?$|^-?\d+(\.\d+)?$/;

function validateField(
  column: ImportColumnDef,
  read: CellRead,
  ctx: { sheetName: string; rowNumber: number; cellRef: string },
): { value: NormalizedValue; issue?: IssueDraft } {
  const issue = (code: string, message: string): IssueDraft => ({
    sheetName: ctx.sheetName,
    rowNumber: ctx.rowNumber,
    columnName: column.header,
    cellRef: ctx.cellRef,
    severity: "ERROR",
    code,
    message,
  });

  if (read.kind === "empty") {
    if (column.required) return { value: null, issue: issue("REQUIRED_VALUE_MISSING", `${column.header} is required.`) };
    return { value: null };
  }
  if (read.kind === "formula") {
    // Unreachable in practice (formulas are rejected file-wide before
    // field validation), kept so this function is safe on its own.
    return { value: null, issue: issue("FORMULA_NOT_ALLOWED", `Cell ${ctx.cellRef} contains a formula. Type the value instead.`) };
  }
  if (read.kind === "error") {
    return { value: null, issue: issue("CELL_ERROR_VALUE", `Cell ${ctx.cellRef} contains an Excel error value instead of data.`) };
  }
  if (read.kind === "date") {
    return {
      value: null,
      issue: issue("UNEXPECTED_DATE", `${column.header} was read as a date. Excel may have auto-converted what you typed; format the cell as Text and re-type it.`),
    };
  }

  switch (column.type) {
    case "text": {
      let text: string;
      if (read.kind === "string") text = read.value;
      else if (read.kind === "number") text = numberToPlainString(read.value);
      else return { value: null, issue: issue("INVALID_TEXT", `${column.header} must be text.`) };
      const max = Math.min(column.maxLength ?? IMPORT_LIMITS.maxCellTextLength, IMPORT_LIMITS.maxCellTextLength);
      if (text.length > max) return { value: null, issue: issue("TEXT_TOO_LONG", `${column.header} is ${text.length} characters; the maximum is ${max}.`) };
      if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) {
        return { value: null, issue: issue("INVALID_CHARACTERS", `${column.header} contains hidden control characters. Re-type the value.`) };
      }
      return { value: text };
    }
    case "integer": {
      let n: number;
      if (read.kind === "number") n = read.value;
      else if (read.kind === "string" && /^-?\d+$/.test(read.value.replace(/,/g, ""))) n = Number(read.value.replace(/,/g, ""));
      else return { value: null, issue: issue("INVALID_INTEGER", `${column.header} must be a whole number.`) };
      if (!Number.isInteger(n)) return { value: null, issue: issue("INVALID_INTEGER", `${column.header} must be a whole number (no decimals).`) };
      const rangeIssue = checkRange(column, n);
      if (rangeIssue) return { value: null, issue: issue("OUT_OF_RANGE", rangeIssue) };
      return { value: n };
    }
    case "decimal": {
      let text: string;
      if (read.kind === "number") text = read.value.toString();
      else if (read.kind === "string") text = read.value;
      else return { value: null, issue: issue("INVALID_DECIMAL", `${column.header} must be a number.`) };
      if (/e/i.test(text) || !DECIMAL_TEXT.test(text)) {
        return { value: null, issue: issue("INVALID_DECIMAL", `${column.header} must be a plain number such as 12500 or 12500.50 (no currency symbols or letters).`) };
      }
      const plain = text.replace(/,/g, "");
      const fraction = plain.split(".")[1] ?? "";
      const decimals = column.decimals ?? 2;
      if (fraction.length > decimals) {
        return { value: null, issue: issue("TOO_MANY_DECIMALS", `${column.header} can have at most ${decimals} decimal places.`) };
      }
      const n = Number(plain);
      if (!Number.isFinite(n)) return { value: null, issue: issue("INVALID_DECIMAL", `${column.header} must be a number.`) };
      const rangeIssue = checkRange(column, n);
      if (rangeIssue) return { value: null, issue: issue("OUT_OF_RANGE", rangeIssue) };
      // Stored as a fixed-point string, never a float, so the preview
      // carries exactly what Decimal(10,2) will later store.
      return { value: n.toFixed(decimals) };
    }
    case "enum": {
      const raw = read.kind === "string" ? read.value : read.kind === "number" ? numberToPlainString(read.value) : String(read.value);
      const needle = raw.trim().toLowerCase().replace(/[\s_-]+/g, " ");
      const match = (column.options ?? []).find(
        (o) => o.label.toLowerCase() === needle || o.value.toLowerCase().replace(/_/g, " ") === needle,
      );
      if (!match) {
        const allowed = (column.options ?? []).map((o) => o.label).join(", ");
        return { value: null, issue: issue("INVALID_OPTION", `"${truncate(raw)}" is not a valid ${column.header}. Choose one of: ${allowed}.`) };
      }
      return { value: match.value };
    }
  }
}

function checkRange(column: ImportColumnDef, n: number): string | undefined {
  if (column.min !== undefined) {
    if (column.minExclusive ? n <= column.min : n < column.min) {
      return column.minExclusive ? `${column.header} must be greater than ${column.min}.` : `${column.header} must be ${column.min} or more.`;
    }
  }
  if (column.max !== undefined && n > column.max) return `${column.header} must be at most ${column.max}.`;
  return undefined;
}

export function truncate(text: string, max = 80): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function cellText(cell: ExcelJS.Cell): string {
  const read = readCell(cell);
  if (read.kind === "string") return read.value;
  if (read.kind === "number") return numberToPlainString(read.value);
  return "";
}

// Stage 1 + Stage 2. Never throws for customer-caused problems — every
// problem becomes an IssueDraft. Throws only for genuinely unexpected
// internal failures, which the route turns into a 500.
export async function parseWorkbook(buffer: Buffer, workbookDef: AvailableWorkbookDef, rawFormulaDetected: boolean): Promise<ParsedWorkbook> {
  const issues: IssueDraft[] = [];
  const rowsBySheet: Record<string, ParsedRow[]> = {};
  const fail = (issue: IssueDraft): ParsedWorkbook => ({ fatal: true, issues: [...issues, issue], rowsBySheet: {}, totalDataRows: 0 });

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    return fail(fileIssue("UNREADABLE_WORKBOOK", "This file could not be read as an Excel workbook. Re-save it in Excel as .xlsx and try again."));
  }

  // --- Formula policy: reject any formula, anywhere, with its location.
  const formulaCells: { sheetName: string; address: string; rowNumber: number }[] = [];
  workbook.eachSheet((sheet) => {
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (isFormulaCell(cell)) formulaCells.push({ sheetName: sheet.name, address: cell.address, rowNumber });
      });
    });
  });
  if (formulaCells.length > 0) {
    for (const ref of formulaCells.slice(0, 50)) {
      issues.push({
        sheetName: ref.sheetName,
        rowNumber: ref.rowNumber,
        columnName: null,
        cellRef: ref.address,
        severity: "ERROR",
        code: "FORMULA_NOT_ALLOWED",
        message: `Cell ${ref.address} on "${truncate(ref.sheetName, 40)}" contains a formula. Formulas are not allowed in import files — replace it with the plain value.`,
      });
    }
    if (formulaCells.length > 50) {
      issues.push(fileIssue("FORMULA_NOT_ALLOWED", `${formulaCells.length - 50} more formula cells were found and are not listed individually.`));
    }
    return { fatal: true, issues, rowsBySheet: {}, totalDataRows: 0 };
  }
  if (rawFormulaDetected) {
    return fail(fileIssue("FORMULA_NOT_ALLOWED", "This workbook contains formulas. Replace every formula with its plain value and upload again."));
  }

  // --- Template identity (structure marker only; never decides scope).
  const meta = workbook.getWorksheet(META_SHEET);
  if (!meta) {
    return fail(
      fileIssue("NOT_A_TEMPLATE", "This file was not created from a Hospitality Core import template. Download the template and copy your data into it."),
    );
  }
  const metaValues = new Map<string, string>();
  meta.eachRow({ includeEmpty: false }, (row) => {
    metaValues.set(cellText(row.getCell(1)), cellText(row.getCell(2)));
  });
  if (metaValues.get("workbookType") !== workbookDef.id) {
    return fail(
      fileIssue("WRONG_WORKBOOK_TYPE", `This file is not the ${workbookDef.displayName} template. Download the ${workbookDef.displayName} template and use that.`),
    );
  }
  if (metaValues.get("templateVersion") !== workbookDef.templateVersion) {
    return fail(
      fileIssue(
        "TEMPLATE_VERSION_MISMATCH",
        `This file was made from an older version of the template (${truncate(metaValues.get("templateVersion") ?? "unknown", 40)}). Download the current template and copy your data into it.`,
      ),
    );
  }

  // --- Worksheets: every expected data sheet present, nothing unexpected.
  const allowed = new Set([START_HERE_SHEET, EXAMPLES_SHEET, META_SHEET, ...workbookDef.sheets.map((s) => s.name)]);
  workbook.eachSheet((sheet) => {
    if (!allowed.has(sheet.name)) {
      issues.push({
        ...fileIssue("UNSUPPORTED_WORKSHEET", `Worksheet "${truncate(sheet.name, 40)}" is not part of the ${workbookDef.displayName} template. Remove it and upload again.`),
        sheetName: sheet.name,
      });
    }
  });
  for (const sheetDef of workbookDef.sheets) {
    if (!workbook.getWorksheet(sheetDef.name)) {
      issues.push(fileIssue("MISSING_WORKSHEET", `The "${sheetDef.name}" worksheet is missing. Do not rename or delete template worksheets.`));
    }
  }
  if (issues.some((i) => i.severity === "ERROR")) return { fatal: true, issues, rowsBySheet: {}, totalDataRows: 0 };

  // --- Per data sheet: headers, then rows.
  let totalDataRows = 0;
  let fatal = false;
  for (const sheetDef of workbookDef.sheets) {
    const sheet = workbook.getWorksheet(sheetDef.name)!;
    const headerResult = mapHeaders(sheet, sheetDef);
    issues.push(...headerResult.issues);
    if (headerResult.fatal) {
      fatal = true;
      continue;
    }
    if (hasMergedCells(sheet)) {
      issues.push({ ...fileIssue("MERGED_CELLS", `The "${sheetDef.name}" worksheet contains merged cells. Unmerge them so each value sits in its own cell.`), sheetName: sheetDef.name });
      fatal = true;
      continue;
    }

    const rows: ParsedRow[] = [];
    sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      // A row is only data if at least one cell has a real value; rows
      // that are merely formatted (borders, fills) are not counted.
      let anyValue = false;
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (readCell(cell).kind !== "empty") anyValue = true;
      });
      if (!anyValue) return;

      const values: Record<string, NormalizedValue> = {};
      let hasFieldErrors = false;
      for (const column of sheetDef.columns) {
        const colIndex = headerResult.columnIndexByKey.get(column.key);
        if (colIndex === undefined) {
          values[column.key] = null;
          continue;
        }
        const cell = row.getCell(colIndex);
        const result = validateField(column, readCell(cell), { sheetName: sheetDef.name, rowNumber, cellRef: cell.address });
        values[column.key] = result.value;
        if (result.issue) {
          issues.push(result.issue);
          hasFieldErrors = true;
        }
      }
      // Data typed into a column with no header is never silently dropped.
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        if (!headerResult.knownColumnIndexes.has(colNumber) && readCell(cell).kind !== "empty") {
          issues.push({
            sheetName: sheetDef.name,
            rowNumber,
            columnName: null,
            cellRef: cell.address,
            severity: "ERROR",
            code: "VALUE_OUTSIDE_TEMPLATE_COLUMNS",
            message: `Cell ${cell.address} has a value in a column that is not part of the template. Move it into the right column or delete it.`,
          });
          hasFieldErrors = true;
        }
      });
      rows.push({ rowNumber, values, hasFieldErrors });
    });
    rowsBySheet[sheetDef.id] = rows;
    totalDataRows += rows.length;
  }

  if (!fatal && totalDataRows > IMPORT_LIMITS.maxDataRowsPerJob) {
    return fail(
      fileIssue("TOO_MANY_ROWS", `This file has ${totalDataRows} data rows; the limit is ${IMPORT_LIMITS.maxDataRowsPerJob} per upload. Split it into smaller files.`),
    );
  }
  if (!fatal && totalDataRows === 0) {
    issues.push(fileIssue("NO_DATA_ROWS", "The template has no data rows yet. Fill in at least one row below the headers.", "WARNING"));
  }

  return { fatal, issues, rowsBySheet: fatal ? {} : rowsBySheet, totalDataRows: fatal ? 0 : totalDataRows };
}

function hasMergedCells(sheet: ExcelJS.Worksheet): boolean {
  const merges = (sheet.model as unknown as { merges?: string[] }).merges;
  return Array.isArray(merges) && merges.length > 0;
}

function mapHeaders(sheet: ExcelJS.Worksheet, sheetDef: ImportSheetDef) {
  const issues: IssueDraft[] = [];
  const columnIndexByKey = new Map<string, number>();
  const knownColumnIndexes = new Set<number>();
  const byNormalized = new Map(sheetDef.columns.map((c) => [normalizeHeader(c.header), c]));
  const seen = new Map<string, number>();
  let fatal = false;

  const headerRow = sheet.getRow(1);
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const text = cellText(cell);
    if (!text) return;
    const normalized = normalizeHeader(text);
    const column = byNormalized.get(normalized);
    const base = { sheetName: sheetDef.name, rowNumber: 1, columnName: text, cellRef: cell.address, severity: "ERROR" as const };
    if (!column) {
      const isProtected = PROTECTED_HEADER_PATTERNS.some((p) => p.test(text.replace(/\*/g, "").trim()));
      issues.push({
        ...base,
        code: isProtected ? "PROTECTED_COLUMN" : "UNEXPECTED_COLUMN",
        message: isProtected
          ? `Column "${truncate(text, 40)}" refers to an internal system field and cannot be imported. The organization and property come from your sign-in, not from the file. Remove the column.`
          : `Column "${truncate(text, 40)}" is not part of the ${sheetDef.name} template. Remove it or restore the original header.`,
      });
      fatal = true;
      return;
    }
    if (seen.has(normalized)) {
      issues.push({ ...base, code: "DUPLICATE_HEADER", message: `Column "${column.header}" appears more than once on ${sheetDef.name}.` });
      fatal = true;
      return;
    }
    seen.set(normalized, colNumber);
    columnIndexByKey.set(column.key, colNumber);
    knownColumnIndexes.add(colNumber);
  });

  for (const column of sheetDef.columns) {
    if (columnIndexByKey.has(column.key)) continue;
    if (column.required) {
      issues.push({
        sheetName: sheetDef.name,
        rowNumber: 1,
        columnName: column.header,
        cellRef: null,
        severity: "ERROR",
        code: "MISSING_REQUIRED_COLUMN",
        message: `Required column "${requiredMarker(column)}" is missing from ${sheetDef.name}. Restore the template's header row.`,
      });
      fatal = true;
    } else {
      issues.push({
        sheetName: sheetDef.name,
        rowNumber: 1,
        columnName: column.header,
        cellRef: null,
        severity: "WARNING",
        code: "MISSING_OPTIONAL_COLUMN",
        message: `Optional column "${column.header}" is missing from ${sheetDef.name}; it will be treated as blank.`,
      });
    }
  }
  return { issues, columnIndexByKey, knownColumnIndexes, fatal };
}
