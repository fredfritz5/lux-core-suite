import { createHash } from "node:crypto";
import { Prisma, type ImportIssueSeverity, type ImportJobStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { preflightXlsx, XlsxPreflightError } from "./xlsxPreflight.js";
import { fileIssue, parseWorkbook, type IssueDraft, type ParsedRow } from "./importParser.js";
import { validateAccommodation, type PreviewSheet, type ValidationOutcome } from "./accommodationValidator.js";
import { checkWorkbookAccess, type ImportActor } from "./importAuthorization.js";
import { IMPORT_LIMITS, findWorkbook, type AvailableWorkbookDef } from "./importRegistry.js";

// Import-I — orchestration + persistence for one validation run:
//   upload buffer -> security preflight -> parse (structural + field) ->
//   relationship + business validation -> persist ImportJob/ImportIssue.
// READ-ONLY toward every operational table. The only writes anywhere in
// this module are to import_jobs / import_issues (import metadata).

type WorkbookValidator = (
  tenantId: string,
  propertyId: string,
  workbookDef: AvailableWorkbookDef,
  rowsBySheet: Record<string, ParsedRow[]>,
) => Promise<ValidationOutcome>;

// One entry per AVAILABLE workbook. A workbook marked AVAILABLE in the
// registry without a validator here is a programming error, caught by
// the import tests (every available workbook is exercised end to end).
const VALIDATORS: Record<string, WorkbookValidator> = {
  ACCOMMODATION: validateAccommodation,
};

export class ImportJobNotFoundError extends Error {}

export interface PreviewPayload {
  formatVersion: 1;
  workbookType: string;
  templateVersion: string;
  validatedAt: string;
  // Normalized, validated input (never the raw file) — what a future
  // Import-II confirmation must RE-validate against current data before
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

export async function runImportValidation(
  actor: ImportActor,
  workbook: AvailableWorkbookDef,
  propertyId: string | null,
  file: UploadedFile,
) {
  const fileHash = createHash("sha256").update(file.buffer).digest("hex");
  const fileName = sanitizeFileName(file.originalName);
  let issues: IssueDraft[] = [];
  let status: ImportJobStatus = "FAILED";
  let payload: PreviewPayload | null = null;
  let counts = { totalRows: 0, createRows: 0, duplicateRows: 0, errorRows: 0 };

  try {
    const preflight = preflightXlsx(file.buffer, file.originalName);
    const parsed = await parseWorkbook(file.buffer, workbook, preflight.rawFormulaDetected);
    issues = parsed.issues;
    if (!parsed.fatal) {
      const validator = VALIDATORS[workbook.id];
      if (!validator || !propertyId) {
        // Defensive: route-level authorization guarantees both for every
        // AVAILABLE property-scoped workbook. Fail closed, never guess.
        throw new Error(`No validator/property for available workbook ${workbook.id}`);
      }
      const outcome = await validator(actor.tenantId, propertyId, workbook, parsed.rowsBySheet);
      issues = [...issues, ...outcome.issues];
      status = "VALIDATED";
      payload = {
        formatVersion: 1,
        workbookType: workbook.id,
        templateVersion: workbook.templateVersion,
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

  return withTenant(actor.tenantId, async (tx) => {
    // Advisory only (approval spec §7): the same bytes uploaded again is a
    // new, independent job — never merged, never used to skip validation.
    const previous = await tx.importJob.findFirst({
      where: { fileHash, workbookType: workbook.id, propertyId, status: { in: ["VALIDATED", "EXPIRED"] } },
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
        businessUnitId: workbook.businessUnitId,
        workbookType: workbook.id,
        templateVersion: workbook.templateVersion,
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
  property: { select: { name: true } },
} satisfies Prisma.ImportJobSelect;

// Object-level authorization for an existing job, re-checked on every
// request (never trusted from upload time): tenant (RLS — a foreign job is
// simply invisible), property (assertPropertyContextMatch), and the
// workbook's destination permission + business unit at the job's own
// bound property. Every denial is a 404 so a job id never confirms its
// own existence to someone not allowed to see it.
async function loadAuthorizedJob<T>(actor: ImportActor, jobId: string, run: (tx: Prisma.TransactionClient) => Promise<T>) {
  const job = await withTenant(actor.tenantId, async (tx) => {
    await expireStaleJobs(tx);
    return tx.importJob.findUnique({ where: { id: jobId }, select: { id: true, propertyId: true, workbookType: true } });
  });
  if (!job) throw new ImportJobNotFoundError();
  try {
    assertPropertyContextMatch(job.propertyId, actor.contextPropertyId);
  } catch (error) {
    if (error instanceof PropertyMismatchError) throw new ImportJobNotFoundError();
    throw error;
  }
  const access = await checkWorkbookAccess(actor, findWorkbook(job.workbookType), { forPropertyId: job.propertyId, requireAvailable: false });
  if (!access.allowed) throw new ImportJobNotFoundError();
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
    return { ...job, issues };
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
    const key = `${job.workbookType}:${job.propertyId ?? ""}`;
    if (!decisions.has(key)) {
      const access = await checkWorkbookAccess(actor, findWorkbook(job.workbookType), { forPropertyId: job.propertyId, requireAvailable: false });
      decisions.set(key, access.allowed);
    }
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
