import { createHash } from "node:crypto";
import { Prisma, type ImportIssueSeverity, type ImportJobStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch, getUserBranchScope, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { preflightXlsx, XlsxPreflightError, type PreflightLimits } from "./xlsxPreflight.js";
import { fileIssue, parseWorkbook, type IssueDraft, type ParsedWorkbook, type SheetBinding } from "./importParser.js";
import { runValidationEngine, type PreviewSheet } from "./importValidationEngine.js";
import { SHEET_DOMAINS } from "./importDomains.js";
import { MASTER_PREFLIGHT_LIMITS, parseMasterWorkbook } from "./importMaster.js";
import { canAccessMasterSections, checkMasterAccess, checkWorkbookAccess, type ImportActor } from "./importAuthorization.js";
import { IMPORT_LIMITS, MASTER_TEMPLATE_VERSION, MASTER_WORKBOOK_ID, findWorkbook, type AvailableWorkbookDef } from "./importRegistry.js";
import { loadExecutionSummary } from "./importExecutionReport.js";

// Import-I / Milestone A — orchestration + persistence for one validation
// run, for an individual workbook OR the master onboarding workbook:
//   upload buffer -> security preflight -> parse (structural + field) ->
//   relationship + business validation (one shared engine for all 28
//   worksheets) -> persist ImportJob/ImportIssue.
// READ-ONLY toward every operational table. The only writes anywhere in
// this module are to import_jobs / import_issues (import metadata). Creating
// operational records is a separate, deliberately isolated module:
// importExecutionService.ts (Import-II), which reuses loadAuthorizedJob below.

export class ImportJobNotFoundError extends Error {}

export interface PreviewPayload {
  // 1 = Import-I (Accommodation only); 2 = Milestone A (every workbook and
  // the master workbook; sheets carry workbookType + column labels).
  formatVersion: 2;
  workbookType: string; // a workbook id, or "MASTER"
  templateVersion: string;
  // The workbook types this preview covers (one, or each master section)
  // with the template version each was validated against.
  sections: { workbookType: string; templateVersion: string }[];
  validatedAt: string;
  // Normalized, validated input (never the raw file) — what a future
  // confirmation step must RE-validate against current data before
  // executing anything. Contains no internal database ids.
  sheets: PreviewSheet[];
}

export interface UploadedFile {
  buffer: Buffer;
  originalName: string;
  size: number;
}

export function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "upload.xlsx";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  return (cleaned || "upload.xlsx").slice(0, 200);
}

function summarizeIssues(issues: IssueDraft[]) {
  let errorCount = 0;
  let warningCount = 0;
  for (const i of issues) {
    if (i.severity === "ERROR") errorCount++;
    else warningCount++;
  }
  return { errorCount, warningCount };
}

// What one validation run is about: the job's identity (an individual
// workbook, or the master workbook with its sections) and how to turn the
// uploaded bytes into parsed rows plus the sheet bindings to validate.
interface ValidationRunSpec {
  workbookType: string;
  templateVersion: string;
  businessUnitId: string | null;
  propertyId: string | null;
  preflightLimits?: PreflightLimits;
  parse(buffer: Buffer, rawFormulaDetected: boolean): Promise<{ parsed: ParsedWorkbook; sections: AvailableWorkbookDef[]; bindings: SheetBinding[] }>;
  // Sections recorded on the job before parsing succeeds (used for a file
  // rejected before its own section list could be read).
  fallbackSections: AvailableWorkbookDef[];
}

async function runValidation(actor: ImportActor, spec: ValidationRunSpec, file: UploadedFile) {
  const fileHash = createHash("sha256").update(file.buffer).digest("hex");
  const fileName = sanitizeFileName(file.originalName);
  let issues: IssueDraft[] = [];
  let status: ImportJobStatus = "FAILED";
  let payload: PreviewPayload | null = null;
  let counts = { totalRows: 0, createRows: 0, duplicateRows: 0, errorRows: 0 };
  let includedWorkbookTypes = spec.fallbackSections.map((s) => s.id);

  try {
    const preflight = preflightXlsx(file.buffer, file.originalName, spec.preflightLimits);
    const { parsed, sections, bindings } = await spec.parse(file.buffer, preflight.rawFormulaDetected);
    issues = parsed.issues;
    if (sections.length > 0) includedWorkbookTypes = sections.map((s) => s.id);
    if (!parsed.fatal) {
      // The organization-wide rule for Departments/Positions/Staff is the
      // exact one departmentService/positionService/createStaff apply.
      const scope = await getUserBranchScope({ tenantId: actor.tenantId, userId: actor.userId, role: actor.role } as Parameters<typeof getUserBranchScope>[0]);
      const workbookTypeBySheet = new Map<string, string>();
      for (const section of sections) for (const sheet of section.sheets) workbookTypeBySheet.set(sheet.id, section.id);
      const outcome = await runValidationEngine(
        { tenantId: actor.tenantId, propertyId: spec.propertyId, actorUnrestricted: scope.kind === "UNRESTRICTED" },
        bindings,
        parsed.rowsBySheet,
        SHEET_DOMAINS,
        workbookTypeBySheet,
      );
      issues = [...issues, ...outcome.issues];
      status = "VALIDATED";
      payload = {
        formatVersion: 2,
        workbookType: spec.workbookType,
        templateVersion: spec.templateVersion,
        sections: sections.map((s) => ({ workbookType: s.id, templateVersion: s.templateVersion })),
        validatedAt: new Date().toISOString(),
        sheets: outcome.sheets,
      };
      for (const sheet of outcome.sheets) {
        counts.totalRows += sheet.rows.length;
        counts.createRows += sheet.counts.WOULD_CREATE;
        counts.duplicateRows += sheet.counts.DUPLICATE_SKIP;
        counts.errorRows += sheet.counts.INVALID + sheet.counts.AMBIGUOUS_REFERENCE + sheet.counts.MISSING_DEPENDENCY;
      }
    }
  } catch (error) {
    if (!(error instanceof XlsxPreflightError)) throw error;
    issues = [fileIssue(`FILE_${error.code}`, error.message)];
    status = "FAILED";
    counts = { totalRows: 0, createRows: 0, duplicateRows: 0, errorRows: 0 };
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + IMPORT_LIMITS.previewRetentionDays * 24 * 60 * 60 * 1000);
  const { workbookType, propertyId } = spec;

  return withTenant(actor.tenantId, async (tx) => {
    // Advisory only (approval spec §7): the same bytes uploaded again is a
    // new, independent job — never merged, never used to skip validation.
    const previous = await tx.importJob.findFirst({
      where: { fileHash, workbookType, propertyId, status: { in: ["VALIDATED", "EXPIRED"] } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (previous) {
      issues.push(
        fileIssue(
          "SAME_FILE_UPLOADED_BEFORE",
          `This exact file was already validated on ${previous.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC. This is a new, separate validation run.`,
          "WARNING",
        ),
      );
    }

    const { errorCount, warningCount } = summarizeIssues(issues);
    let toPersist = issues;
    if (issues.length > IMPORT_LIMITS.maxIssuesPersisted) {
      toPersist = [
        ...issues.slice(0, IMPORT_LIMITS.maxIssuesPersisted),
        fileIssue(
          "TOO_MANY_ISSUES",
          `${issues.length - IMPORT_LIMITS.maxIssuesPersisted} further issues were found and are not listed. Fix the issues shown and upload again.`,
          "WARNING",
        ),
      ];
    }

    const job = await tx.importJob.create({
      data: {
        tenantId: actor.tenantId,
        propertyId,
        businessUnitId: spec.businessUnitId,
        workbookType,
        templateVersion: spec.templateVersion,
        includedWorkbookTypes,
        initiatedByUserId: actor.userId,
        status,
        fileName,
        fileSizeBytes: file.size,
        fileHash,
        ...counts,
        errorCount,
        warningCount,
        previewPayload: payload === null ? Prisma.DbNull : (payload as unknown as Prisma.InputJsonValue),
        expiresAt,
      },
    });
    if (toPersist.length > 0) {
      await tx.importIssue.createMany({
        data: toPersist.map((i) => ({
          tenantId: actor.tenantId,
          importJobId: job.id,
          sheetName: i.sheetName,
          rowNumber: i.rowNumber,
          columnName: i.columnName,
          cellRef: i.cellRef,
          severity: i.severity as ImportIssueSeverity,
          code: i.code,
          message: i.message,
        })),
      });
    }
    return job.id;
  });
}

// One individual workbook. `propertyId` is the scope route-level
// authorization resolved (null only for the tenant-wide Suppliers workbook).
export function runImportValidation(actor: ImportActor, workbook: AvailableWorkbookDef, propertyId: string | null, file: UploadedFile) {
  if (workbook.scope === "PROPERTY" && !propertyId) {
    // Defensive: checkWorkbookAccess guarantees a property for every
    // property-scoped workbook. Fail closed, never guess.
    throw new Error(`Property-scoped workbook ${workbook.id} reached validation without a bound property`);
  }
  return runValidation(
    actor,
    {
      workbookType: workbook.id,
      templateVersion: workbook.templateVersion,
      businessUnitId: workbook.businessUnitId,
      propertyId,
      fallbackSections: [workbook],
      async parse(buffer, rawFormulaDetected) {
        const parsed = await parseWorkbook(buffer, workbook, rawFormulaDetected);
        return { parsed, sections: [workbook], bindings: workbook.sheets.map((sheetDef) => ({ sheetDef, tabName: sheetDef.name })) };
      },
    },
    file,
  );
}

// The master onboarding workbook (importMaster.ts contract). `allowedSections`
// are the workbooks the caller may use at `propertyId` RIGHT NOW (from
// checkMasterAccess); the file's own section list must be a subset of them.
export function runMasterValidation(actor: ImportActor, allowedSections: AvailableWorkbookDef[], propertyId: string, file: UploadedFile) {
  return runValidation(
    actor,
    {
      workbookType: MASTER_WORKBOOK_ID,
      templateVersion: MASTER_TEMPLATE_VERSION,
      businessUnitId: null,
      propertyId,
      preflightLimits: MASTER_PREFLIGHT_LIMITS,
      fallbackSections: [],
      async parse(buffer, rawFormulaDetected) {
        const parsed = await parseMasterWorkbook(buffer, rawFormulaDetected, new Set(allowedSections.map((s) => s.id)));
        return { parsed, sections: parsed.sections, bindings: parsed.bindings };
      },
    },
    file,
  );
}

// Re-authorization of an existing job against EVERY workbook type it
// covers, at the job's own bound scope. An Import-I row has an empty
// includedWorkbookTypes and covers just its own workbookType. A master job
// whose section list is unknown (rejected before its marker could be read)
// is visible only to someone who could use the master workbook at all —
// checked as "may use at least one section here".
async function canAccessJob(actor: ImportActor, job: { workbookType: string; includedWorkbookTypes: string[]; propertyId: string | null }): Promise<boolean> {
  if (job.workbookType === MASTER_WORKBOOK_ID) {
    if (job.includedWorkbookTypes.length > 0) return canAccessMasterSections(actor, job.includedWorkbookTypes, job.propertyId);
    const access = await checkMasterAccess(actor, { forPropertyId: job.propertyId });
    return access.allowed;
  }
  const covered = job.includedWorkbookTypes.length > 0 ? job.includedWorkbookTypes : [job.workbookType];
  for (const type of covered) {
    const access = await checkWorkbookAccess(actor, findWorkbook(type), { forPropertyId: job.propertyId, requireAvailable: false });
    if (!access.allowed) return false;
  }
  return true;
}

// Lazy expiry (approval spec §8: "checked lazily on next read, no
// sweeper"): a VALIDATED preview past expiresAt has its stored input
// purged and becomes EXPIRED. Runs inside the caller's withTenant, so it
// only ever touches the caller's own tenant's rows.
async function expireStaleJobs(tx: Prisma.TransactionClient): Promise<void> {
  await tx.importJob.updateMany({
    where: { status: "VALIDATED", expiresAt: { lt: new Date() } },
    data: { status: "EXPIRED", previewPayload: Prisma.DbNull },
  });
}

const JOB_SUMMARY_SELECT = {
  id: true,
  propertyId: true,
  businessUnitId: true,
  workbookType: true,
  templateVersion: true,
  includedWorkbookTypes: true,
  initiatedByUserId: true,
  status: true,
  fileName: true,
  fileSizeBytes: true,
  totalRows: true,
  createRows: true,
  duplicateRows: true,
  errorRows: true,
  errorCount: true,
  warningCount: true,
  expiresAt: true,
  createdAt: true,
  confirmedByUserId: true,
  confirmedAt: true,
  completedAt: true,
  property: { select: { name: true } },
} satisfies Prisma.ImportJobSelect;

// Object-level authorization for an existing job, re-checked on every
// request (never trusted from upload time): tenant (RLS — a foreign job is
// simply invisible), property (assertPropertyContextMatch), and the
// destination permission + business unit of EVERY workbook type the job
// covers (all sections of a master job) at the job's own bound property.
// Every denial is a 404 so a job id never confirms its own existence to
// someone not allowed to see it.
export async function loadAuthorizedJob<T>(actor: ImportActor, jobId: string, run: (tx: Prisma.TransactionClient) => Promise<T>) {
  const job = await withTenant(actor.tenantId, async (tx) => {
    await expireStaleJobs(tx);
    return tx.importJob.findUnique({ where: { id: jobId }, select: { id: true, propertyId: true, workbookType: true, includedWorkbookTypes: true } });
  });
  if (!job) throw new ImportJobNotFoundError();
  try {
    assertPropertyContextMatch(job.propertyId, actor.contextPropertyId);
  } catch (error) {
    if (error instanceof PropertyMismatchError) throw new ImportJobNotFoundError();
    throw error;
  }
  if (!(await canAccessJob(actor, job))) throw new ImportJobNotFoundError();
  return withTenant(actor.tenantId, run);
}

export async function getImportJob(actor: ImportActor, jobId: string) {
  return loadAuthorizedJob(actor, jobId, async (tx) => {
    const job = await tx.importJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { ...JOB_SUMMARY_SELECT, previewPayload: true },
    });
    const issues = await tx.importIssue.findMany({
      where: { importJobId: jobId },
      orderBy: [{ sheetName: "asc" }, { rowNumber: "asc" }, { createdAt: "asc" }],
      select: { sheetName: true, rowNumber: true, columnName: true, cellRef: true, severity: true, code: true, message: true },
    });
    // Import-II: null until the job is confirmed; then the per-row results.
    const execution = await loadExecutionSummary(tx, jobId);
    return { ...job, issues, execution };
  });
}

export async function listImportIssues(actor: ImportActor, jobId: string, filter: { severity?: ImportIssueSeverity } = {}) {
  return loadAuthorizedJob(actor, jobId, (tx) =>
    tx.importIssue.findMany({
      where: { importJobId: jobId, ...(filter.severity ? { severity: filter.severity } : {}) },
      orderBy: [{ sheetName: "asc" }, { rowNumber: "asc" }, { createdAt: "asc" }],
      select: { sheetName: true, rowNumber: true, columnName: true, cellRef: true, severity: true, code: true, message: true },
    }),
  );
}

export async function listImportJobs(actor: ImportActor, limit = 50) {
  const jobs = await withTenant(actor.tenantId, async (tx) => {
    await expireStaleJobs(tx);
    return tx.importJob.findMany({
      // A property-bound caller (every restricted user, or an Owner who
      // selected one property) sees only that property's jobs plus any
      // organization-wide ones; "All properties" (unrestricted only) sees
      // the whole tenant. Never interpreted as "all" for a restricted user
      // — attachPropertyContext has already forced their own branch.
      where: actor.contextPropertyId ? { OR: [{ propertyId: actor.contextPropertyId }, { propertyId: null }] } : undefined,
      orderBy: { createdAt: "desc" },
      take: Math.min(Math.max(limit, 1), 100),
      select: JOB_SUMMARY_SELECT,
    });
  });

  // Re-check the destination permission + BU for every job's workbook at
  // its own property — a job is only listed if its preview could also be
  // opened. Cached per (workbook, property) for this one request.
  const decisions = new Map<string, boolean>();
  const visible = [];
  for (const job of jobs) {
    const key = `${job.workbookType}:${job.includedWorkbookTypes.join(",")}:${job.propertyId ?? ""}`;
    if (!decisions.has(key)) decisions.set(key, await canAccessJob(actor, job));
    if (decisions.get(key)) visible.push(job);
  }
  return visible;
}

// Output-side spreadsheet-formula-injection guard (approval spec §11): any
// value written into a downloadable report that a spreadsheet program
// would interpret as a formula is prefixed with a single quote, which
// makes Excel/Sheets/LibreOffice treat it as literal text. Issue messages
// echo customer-typed cell text, so this matters even though the upload
// side already rejects formulas.
export function neutralizeSpreadsheetValue(value: string): string {
  return /^[=+\-@\t\r|]/.test(value) ? `'${value}` : value;
}

function csvCell(value: string | number | null): string {
  const text = value === null ? "" : neutralizeSpreadsheetValue(String(value));
  return `"${text.replace(/"/g, '""')}"`;
}

export function issuesToCsv(
  issues: { sheetName: string | null; rowNumber: number | null; columnName: string | null; cellRef: string | null; severity: string; code: string; message: string }[],
): string {
  const lines = [["Worksheet", "Row", "Column", "Cell", "Severity", "Code", "Message"].map(csvCell).join(",")];
  for (const i of issues) {
    lines.push([i.sheetName, i.rowNumber, i.columnName, i.cellRef, i.severity, i.code, i.message].map(csvCell).join(","));
  }
  // BOM so Excel opens UTF-8 (KSh, accented guest names) correctly.
  return `﻿${lines.join("\r\n")}\r\n`;
}
