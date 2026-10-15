import {
  EXAMPLES_SHEET,
  MANIFEST_SHEET,
  MASTER_LIMITS,
  MASTER_TEMPLATE_VERSION,
  MASTER_WORKBOOK_ID,
  META_SHEET,
  START_HERE_SHEET,
  findWorkbook,
  isAvailableWorkbook,
  IMPORT_WORKBOOKS,
  type AvailableWorkbookDef,
} from "./importRegistry.js";
import {
  NOT_A_TEMPLATE_ISSUE,
  checkWorksheetSet,
  fileIssue,
  loadWorkbookForImport,
  parseDataSheets,
  readMeta,
  truncate,
  type ParsedWorkbook,
  type SheetBinding,
} from "./importParser.js";
import { PREFLIGHT_LIMITS, type PreflightLimits } from "./xlsxPreflight.js";

// Milestone A — the master onboarding workbook's explicit ingestion
// contract. The master file is NOT pushed through any single workbook
// type's parser. Instead:
//
//   1. Identity: the very-hidden marker must say workbookType=MASTER,
//      templateVersion=MASTER-1, and list its sections as
//      "section:<WORKBOOK_ID>" = "<that workbook's templateVersion>".
//   2. Sections: every listed section must be a known, available workbook
//      at its CURRENT template version (an outdated section rejects the
//      file — same rule as an individual template), listed once.
//   3. Authorization: every listed section must be one the signed-in user
//      may import at the job's property RIGHT NOW (permission + business
//      unit + property, re-checked by the caller, never trusted from the
//      file). A section the user can no longer use rejects the file — the
//      marker can never widen what a user may validate.
//   4. Splitting: each section's sheets are bound by the registry's own
//      master tab names (the visible Manifest sheet is informational only
//      and is never used to map sheets), then parsed by the SAME header
//      mapping + field validation as the individual workbook, so the
//      column contract is identical by construction.
//   5. Relationship/business validation runs once over all sections in
//      dependency order (importValidationEngine.ts), which is what lets an
//      Inventory supplier link name a supplier from the Suppliers sheet of
//      the same file, and a transport driver name a Staff row.

// The master workbook carries up to 28 data sheets plus START HERE,
// Manifest, Examples and the marker (32), so it has its own preflight
// envelope. Every other bound (decompression, ratio, entries, per-sheet
// rows) is identical to an individual workbook's. Benchmarked — see the
// Milestone A report §7.
export const MASTER_PREFLIGHT_LIMITS: PreflightLimits = {
  ...PREFLIGHT_LIMITS,
  maxWorksheets: 40,
  maxCellElements: 150_000,
  maxSharedStrings: 120_000,
};

export interface ParsedMasterWorkbook extends ParsedWorkbook {
  // The sections the file declared (only meaningful when not fatal before
  // the marker was read).
  sections: AvailableWorkbookDef[];
  bindings: SheetBinding[];
}

export function masterBindings(sections: AvailableWorkbookDef[]): SheetBinding[] {
  return sections.flatMap((wb) => wb.sheets.map((sheetDef) => ({ sheetDef, tabName: sheetDef.masterName })));
}

// Registry order (shared master data first), restricted to the given ids.
export function orderSections(ids: Iterable<string>): AvailableWorkbookDef[] {
  const wanted = new Set(ids);
  return IMPORT_WORKBOOKS.filter((w): w is AvailableWorkbookDef => isAvailableWorkbook(w) && wanted.has(w.id));
}

export async function parseMasterWorkbook(buffer: Buffer, rawFormulaDetected: boolean, allowedSectionIds: Set<string>): Promise<ParsedMasterWorkbook> {
  const fatal = (issues: ParsedWorkbook["issues"]): ParsedMasterWorkbook => ({ fatal: true, issues, rowsBySheet: {}, totalDataRows: 0, sections: [], bindings: [] });

  const loaded = await loadWorkbookForImport(buffer, rawFormulaDetected);
  if (!loaded.ok) return { ...loaded.result, sections: [], bindings: [] };
  const workbook = loaded.workbook;

  const meta = readMeta(workbook);
  if (!meta) return fatal([NOT_A_TEMPLATE_ISSUE()]);
  if (meta.get("workbookType") !== MASTER_WORKBOOK_ID) {
    return fatal([fileIssue("WRONG_WORKBOOK_TYPE", "This file is not the master onboarding workbook. Download the master onboarding template, or upload this file under its own business unit.")]);
  }
  if (meta.get("templateVersion") !== MASTER_TEMPLATE_VERSION) {
    return fatal([
      fileIssue(
        "TEMPLATE_VERSION_MISMATCH",
        `This file was made from an older version of the master template (${truncate(meta.get("templateVersion") ?? "unknown", 40)}). Download the current master template and copy your data into it.`,
      ),
    ]);
  }

  const declared: { id: string; version: string }[] = [];
  for (const [key, version] of meta) {
    if (key.startsWith("section:")) declared.push({ id: key.slice("section:".length), version });
  }
  if (declared.length === 0) return fatal([fileIssue("MALFORMED_MANIFEST", "This master workbook lists no sections. Download a fresh master template.")]);
  const issues: ParsedWorkbook["issues"] = [];
  const seen = new Set<string>();
  for (const { id, version } of declared) {
    const wb = findWorkbook(id);
    if (seen.has(id)) {
      issues.push(fileIssue("MALFORMED_MANIFEST", `The master workbook lists section "${truncate(id, 40)}" more than once. Download a fresh master template.`));
      continue;
    }
    seen.add(id);
    if (!wb || !isAvailableWorkbook(wb)) {
      issues.push(fileIssue("UNKNOWN_SECTION", `The master workbook contains an unknown section "${truncate(id, 40)}". Download a fresh master template.`));
      continue;
    }
    if (version !== wb.templateVersion) {
      issues.push(
        fileIssue(
          "TEMPLATE_VERSION_MISMATCH",
          `The ${wb.displayName} section was made from an older template version (${truncate(version, 40)}; current is ${wb.templateVersion}). Download a fresh master template and copy your data into it.`,
        ),
      );
      continue;
    }
    if (!allowedSectionIds.has(id)) {
      issues.push(
        fileIssue(
          "SECTION_NOT_AUTHORIZED",
          `This file includes the ${wb.displayName} section, which you can't import at this property (it needs that business unit to be active here and your role to manage it). Download a fresh master template — it only includes the sections you can use.`,
        ),
      );
    }
  }
  if (issues.length > 0) return fatal(issues);

  const sections = orderSections(seen);
  const bindings = masterBindings(sections);
  const setIssues = checkWorksheetSet(workbook, [START_HERE_SHEET, MANIFEST_SHEET, EXAMPLES_SHEET, META_SHEET], bindings, "master onboarding");
  if (setIssues.some((i) => i.severity === "ERROR")) return { ...fatal(setIssues), sections, bindings };

  const parsed = parseDataSheets(workbook, bindings, {
    maxDataRowsPerJob: MASTER_LIMITS.maxDataRowsPerJob,
    maxDataRowsPerSheet: MASTER_LIMITS.maxDataRowsPerSheet,
  });
  return { ...parsed, sections, bindings };
}
