import { Prisma, type ImportRowStatus, type RoomCategory } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { getUserBranchScope } from "../../shared/http/propertyContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { createRoomType } from "../accommodation/roomTypeService.js";
import { createUnits } from "../accommodation/unitService.js";
import { InventoryValidationError } from "../accommodation/inventoryErrors.js";
import { runValidationEngine, type PreviewRow, type PreviewSheet } from "./importValidationEngine.js";
import { SHEET_DOMAINS } from "./importDomains.js";
import type { ParsedRow } from "./importParser.js";
import type { ImportActor } from "./importAuthorization.js";
import { findWorkbook, type AvailableWorkbookDef } from "./importRegistry.js";
import { getImportJob, loadAuthorizedJob, neutralizeSpreadsheetValue, type PreviewPayload } from "./importJobService.js";
import { loadExecutionSummary, type ExecutionSummary } from "./importExecutionReport.js";

// Import-II — confirm + persist for the Accommodation workbook (Room Types,
// then Rooms). This module is the ONLY place an import creates operational
// records, and it creates them exclusively through the same domain services
// the manual screens use (createRoomType, createUnits). There is no second
// inventory-writing system: if a rule exists for hand-entered rooms (room
// type belongs to the property, label unique, eligibility, audit event), it
// applies here because it is the same function.
//
// Contract (approval spec §8–§10, §15):
//  * Confirm re-authorizes (permission, business unit, property) and
//    RE-VALIDATES every previewed row against the database's CURRENT state;
//    a stale preview never authorizes a write.
//  * VALIDATED -> IMPORTING is one conditional UPDATE whose row count is
//    checked, so a job is confirmed exactly once however many times the
//    browser re-submits.
//  * Every candidate row gets a ledger row (import_row_results) up front. The
//    unique (job, sheet, row) key plus per-batch advisory locking make
//    retries and concurrent resumes unable to create a record twice.
//  * Rows are written in small batches; each batch (domain writes + ledger
//    updates) is ONE transaction. If a batch fails it rolls back completely
//    and its rows are re-run one-per-transaction so a single bad row cannot
//    take its neighbours down.
//  * Create-only: an existing room type / room is never changed.

export const EXECUTABLE_WORKBOOKS = new Set(["ACCOMMODATION"]);
// Approval spec §9 proposes 10-25 rows per transaction; the low end keeps each
// interactive transaction well inside Prisma's short default timeout on slow
// hosting. A 500-row file is 50 small transactions.
export const EXECUTION_BATCH_SIZE = 10;
export const MAX_ROW_ATTEMPTS = 3;

export type ImportExecutionErrorCode =
  | "NOT_EXECUTABLE"
  | "NOT_CONFIRMABLE"
  | "NOTHING_TO_IMPORT"
  | "ACKNOWLEDGEMENT_REQUIRED"
  | "NOT_RESUMABLE"
  | "NOTHING_TO_RETRY";

export class ImportExecutionError extends Error {
  constructor(
    public readonly code: ImportExecutionErrorCode,
    message: string,
    public readonly status: 409 | 400,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

// A per-row refusal that is the customer's data problem, not a crash.
class ImportRowError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
  }
}

const TERMINAL_JOB_STATUSES = new Set(["IMPORTING", "COMPLETED", "COMPLETED_WITH_ERRORS"]);
const EXCLUDED_AT_PREVIEW = new Set(["INVALID", "AMBIGUOUS_REFERENCE", "MISSING_DEPENDENCY"]);

function rowLabel(sheetId: string, values: PreviewRow["values"]): string {
  const raw = sheetId === "ROOM_TYPES" ? values.name : values.label;
  return String(raw ?? "").slice(0, 200);
}

function rowKey(sheetId: string, rowNumber: number): string {
  return `${sheetId}:${rowNumber}`;
}

// ---------------------------------------------------------------- confirm

export interface ConfirmOptions {
  // The customer has seen that rows with errors are left out and agrees.
  acknowledgeExcludedRows: boolean;
}

export async function confirmImport(actor: ImportActor, jobId: string, options: ConfirmOptions) {
  // 1. Object-level authorization, re-checked now (never trusted from the
  //    preview): tenant (RLS), property, destination permission(s) for BOTH
  //    sheets, business unit active + entitled. Any denial is a 404.
  const job = await loadAuthorizedJob(actor, jobId, (tx) =>
    tx.importJob.findUniqueOrThrow({
      where: { id: jobId },
      select: { id: true, propertyId: true, workbookType: true, status: true, previewPayload: true, expiresAt: true, fileName: true },
    }),
  );

  if (!EXECUTABLE_WORKBOOKS.has(job.workbookType)) {
    throw new ImportExecutionError(
      "NOT_EXECUTABLE",
      "Importing this kind of file is not available yet. It can be validated, but no records can be created from it.",
      409,
    );
  }
  // Idempotent: a second confirmation (double click, browser retry, a
  // second tab) reports the current state and does nothing else.
  if (TERMINAL_JOB_STATUSES.has(job.status)) return { alreadyConfirmed: true as const, job: await getImportJob(actor, jobId) };
  if (job.status !== "VALIDATED" || !job.previewPayload || !job.propertyId) {
    throw new ImportExecutionError(
      "NOT_CONFIRMABLE",
      job.status === "EXPIRED" ? "This check has expired. Upload the file again to re-check it." : "This file did not pass the structural check, so it cannot be imported. Fix the file and upload it again.",
      409,
    );
  }
  const propertyId = job.propertyId;
  const payload = job.previewPayload as unknown as PreviewPayload;
  const workbook = findWorkbook(job.workbookType) as AvailableWorkbookDef;

  // 2. Re-validate the previewed rows against the CURRENT database. Only
  //    rows that were importable at preview time are candidates; rows that
  //    already had errors stay excluded no matter what.
  const rowsBySheet: Record<string, ParsedRow[]> = {};
  for (const sheet of payload.sheets) {
    rowsBySheet[sheet.sheetId] = sheet.rows
      .filter((r) => !EXCLUDED_AT_PREVIEW.has(r.outcome))
      .map((r) => ({ rowNumber: r.rowNumber, values: r.values, hasFieldErrors: false }));
  }
  const scope = await getUserBranchScope({ tenantId: actor.tenantId, userId: actor.userId, role: actor.role } as Parameters<typeof getUserBranchScope>[0]);
  const fresh = await runValidationEngine(
    { tenantId: actor.tenantId, propertyId, actorUnrestricted: scope.kind === "UNRESTRICTED" },
    workbook.sheets.map((sheetDef) => ({ sheetDef, tabName: sheetDef.name })),
    rowsBySheet,
    SHEET_DOMAINS,
    new Map(workbook.sheets.map((s) => [s.id, workbook.id])),
  );
  const freshByKey = new Map<string, PreviewRow>();
  for (const sheet of fresh.sheets) for (const row of sheet.rows) freshByKey.set(rowKey(sheet.sheetId, row.rowNumber), row);
  const freshMessages = new Map<string, string[]>();
  for (const issue of fresh.issues) {
    if (issue.severity !== "ERROR" || issue.rowNumber === null) continue;
    const k = `${issue.sheetName}:${issue.rowNumber}`;
    freshMessages.set(k, [...(freshMessages.get(k) ?? []), issue.message]);
  }
  const previewMessages = await withTenant(actor.tenantId, async (tx) => {
    const issues = await tx.importIssue.findMany({
      where: { importJobId: jobId, severity: "ERROR", rowNumber: { not: null } },
      select: { sheetName: true, rowNumber: true, message: true },
    });
    const map = new Map<string, string[]>();
    for (const i of issues) {
      const k = `${i.sheetName}:${i.rowNumber}`;
      map.set(k, [...(map.get(k) ?? []), i.message]);
    }
    return map;
  });

  // 3. Decide every row's fate, one ledger row each.
  interface Planned {
    sheet: PreviewSheet;
    row: PreviewRow;
    status: ImportRowStatus;
    errorCode: string | null;
    errorMessage: string | null;
  }
  const planned: Planned[] = [];
  for (const sheet of payload.sheets) {
    for (const row of sheet.rows) {
      const previewText = (previewMessages.get(`${sheet.sheetName}:${row.rowNumber}`) ?? []).join(" ");
      if (EXCLUDED_AT_PREVIEW.has(row.outcome)) {
        planned.push({ sheet, row, status: "EXCLUDED", errorCode: row.outcome, errorMessage: previewText || "This row had errors in the check and was not imported." });
        continue;
      }
      const now = freshByKey.get(rowKey(sheet.sheetId, row.rowNumber));
      if (now?.outcome === "WOULD_CREATE") {
        planned.push({ sheet, row, status: "PENDING", errorCode: null, errorMessage: null });
      } else if (now?.outcome === "DUPLICATE_SKIP") {
        planned.push({
          sheet,
          row,
          status: "SKIPPED_DUPLICATE",
          errorCode: null,
          errorMessage: row.outcome === "WOULD_CREATE" ? "This already exists now (it was added after the check), so it was left unchanged." : "Already exists. Left unchanged.",
        });
      } else {
        const text = (freshMessages.get(`${sheet.sheetName}:${row.rowNumber}`) ?? []).join(" ");
        planned.push({
          sheet,
          row,
          status: "EXCLUDED",
          errorCode: "CHANGED_SINCE_PREVIEW",
          errorMessage: `${text || "This row is no longer valid."} It changed since the check, so it was not imported.`,
        });
      }
    }
  }
  const toCreate = planned.filter((p) => p.status === "PENDING").length;
  const excluded = planned.filter((p) => p.status === "EXCLUDED").length;
  const alreadyThere = planned.filter((p) => p.status === "SKIPPED_DUPLICATE").length;
  if (toCreate === 0) {
    throw new ImportExecutionError(
      "NOTHING_TO_IMPORT",
      alreadyThere > 0 && excluded === 0
        ? "Everything in this file already exists, so there is nothing new to import. Nothing was changed."
        : "There are no valid new rows to import. Fix the errors and upload the file again.",
      409,
      { alreadyExisting: alreadyThere, withErrors: excluded },
    );
  }
  if (excluded > 0 && !options.acknowledgeExcludedRows) {
    throw new ImportExecutionError(
      "ACKNOWLEDGEMENT_REQUIRED",
      `${excluded} row${excluded === 1 ? " has" : "s have"} errors and will be left out. Confirm to import the ${toCreate} valid row${toCreate === 1 ? "" : "s"} anyway, or fix the file and upload it again.`,
      409,
      { rowsToCreate: toCreate, rowsWithErrors: excluded, alreadyExisting: alreadyThere },
    );
  }

  // 4. Atomic claim + ledger creation + audit, in ONE transaction. The
  //    conditional UPDATE is the exactly-once guard.
  const claimed = await withTenant(actor.tenantId, async (tx) => {
    const updated = await tx.importJob.updateMany({
      where: { id: jobId, status: "VALIDATED", expiresAt: { gt: new Date() } },
      data: { status: "IMPORTING", confirmedByUserId: actor.userId, confirmedAt: new Date() },
    });
    if (updated.count !== 1) return false;
    await tx.importRowResult.createMany({
      data: planned.map((p) => ({
        tenantId: actor.tenantId,
        importJobId: jobId,
        sheetId: p.sheet.sheetId,
        sheetName: p.sheet.sheetName,
        rowNumber: p.row.rowNumber,
        targetEntity: p.sheet.sheetId === "ROOM_TYPES" ? "RoomType" : "Room",
        label: rowLabel(p.sheet.sheetId, p.row.values),
        status: p.status,
        errorCode: p.errorCode,
        errorMessage: p.errorMessage,
      })),
    });
    await recordAuditEvent(tx, actor.tenantId, {
      action: "import.confirmed",
      resourceType: "import_job",
      resourceId: jobId,
      propertyId,
      businessUnitId: "accommodation",
      metadata: { workbookType: job.workbookType, fileName: job.fileName, rowsToCreate: toCreate, rowsAlreadyExisting: alreadyThere, rowsLeftOut: excluded },
    });
    return true;
  });
  if (!claimed) return { alreadyConfirmed: true as const, job: await getImportJob(actor, jobId) };

  await runExecution(actor, jobId);
  return { alreadyConfirmed: false as const, job: await getImportJob(actor, jobId) };
}

// ----------------------------------------------------------------- resume

// Explicit resume (never automatic): continues a job interrupted part-way
// (IMPORTING) or retries rows that failed (COMPLETED_WITH_ERRORS). Rows
// already SUCCEEDED are never touched — the ledger is the proof.
export async function resumeImport(actor: ImportActor, jobId: string) {
  const job = await loadAuthorizedJob(actor, jobId, (tx) =>
    tx.importJob.findUniqueOrThrow({ where: { id: jobId }, select: { workbookType: true, status: true } }),
  );
  if (!EXECUTABLE_WORKBOOKS.has(job.workbookType)) {
    throw new ImportExecutionError("NOT_EXECUTABLE", "This kind of file cannot be imported yet.", 409);
  }
  if (job.status !== "IMPORTING" && job.status !== "COMPLETED_WITH_ERRORS") {
    throw new ImportExecutionError("NOT_RESUMABLE", "Only an import that was interrupted, or that finished with failed rows, can be continued.", 409);
  }
  const ready = await withTenant(actor.tenantId, async (tx) => {
    // Failed rows get another chance, up to a cap, then stay failed for good.
    await tx.importRowResult.updateMany({
      where: { importJobId: jobId, status: "FAILED", attemptCount: { lt: MAX_ROW_ATTEMPTS } },
      data: { status: "PENDING" },
    });
    const pending = await tx.importRowResult.count({ where: { importJobId: jobId, status: "PENDING" } });
    if (pending === 0) return false;
    await tx.importJob.updateMany({ where: { id: jobId, status: { in: ["IMPORTING", "COMPLETED_WITH_ERRORS"] } }, data: { status: "IMPORTING", completedAt: null } });
    return true;
  });
  if (!ready) {
    throw new ImportExecutionError("NOTHING_TO_RETRY", "Nothing can be retried. The remaining failures have already been attempted the maximum number of times.", 409);
  }
  await runExecution(actor, jobId);
  return getImportJob(actor, jobId);
}

// -------------------------------------------------------------- execution

function describeRowError(error: unknown): { code: string; message: string } {
  if (error instanceof ImportRowError) return { code: error.code, message: error.message };
  if (error instanceof InventoryValidationError) return { code: error.code, message: error.message };
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return { code: "ALREADY_EXISTS", message: "A record with this name or label was created at the same moment. Retry to confirm it exists." };
    if (error.code === "P2003") return { code: "REFERENCE_MISSING", message: "A record this row depends on no longer exists." };
  }
  // Never leak internals to the customer; the full error is logged.
  console.error("[import-execution] unexpected row failure", error);
  return { code: "UNEXPECTED", message: "Something went wrong creating this row. Nothing was partly saved; you can retry it." };
}

interface ExecutionContext {
  tenantId: string;
  jobId: string;
  propertyId: string;
  actorStaffId: string | undefined;
  rows: Map<string, PreviewRow>;
  // sheetId -> position in the registry's dependency order (Room Types
  // before Rooms). Never derived from sheet NAMES: database collation
  // ignores spaces, so "Rooms" sorts before "Room Types".
  sheetOrder: Map<string, number>;
}

async function runExecution(actor: ImportActor, jobId: string): Promise<void> {
  const loaded = await withTenant(actor.tenantId, (tx) =>
    tx.importJob.findUniqueOrThrow({ where: { id: jobId }, select: { propertyId: true, previewPayload: true } }),
  );
  const payload = loaded.previewPayload as unknown as PreviewPayload;
  const rows = new Map<string, PreviewRow>();
  for (const sheet of payload.sheets) for (const row of sheet.rows) rows.set(rowKey(sheet.sheetId, row.rowNumber), row);
  const ctx: ExecutionContext = {
    tenantId: actor.tenantId,
    jobId,
    propertyId: loaded.propertyId!,
    actorStaffId: await resolveStaffIdForUser(actor.tenantId, actor.userId),
    rows,
    sheetOrder: new Map((findWorkbook(payload.workbookType) as AvailableWorkbookDef).sheets.map((sheet, index) => [sheet.id, index])),
  };

  for (;;) {
    // A job is at most a few hundred rows, so read the pending set and order
    // it in code: parents (Room Types) strictly before children (Rooms),
    // then file order within a sheet.
    const pending = await withTenant(actor.tenantId, (tx) =>
      tx.importRowResult.findMany({ where: { importJobId: jobId, status: "PENDING" }, select: { id: true, sheetId: true, rowNumber: true } }),
    );
    if (pending.length === 0) break;
    pending.sort((a, b) => (ctx.sheetOrder.get(a.sheetId) ?? 99) - (ctx.sheetOrder.get(b.sheetId) ?? 99) || a.rowNumber - b.rowNumber);
    const ids = pending.slice(0, EXECUTION_BATCH_SIZE).map((b) => b.id);
    try {
      await withTenant(actor.tenantId, (tx) => processRows(tx, ctx, ids));
    } catch {
      // The whole batch rolled back (nothing of it persisted). Re-run its
      // rows one per transaction so only the genuinely bad row fails.
      for (const id of ids) {
        try {
          await withTenant(actor.tenantId, (tx) => processRows(tx, ctx, [id]));
        } catch (error) {
          const { code, message } = describeRowError(error);
          await withTenant(actor.tenantId, (tx) =>
            tx.importRowResult.updateMany({
              where: { id, status: "PENDING" },
              data: { status: "FAILED", attemptCount: { increment: 1 }, errorCode: code, errorMessage: message },
            }),
          );
        }
      }
    }
  }
  await finalizeJob(actor, ctx);
}

// One transaction. The advisory lock serializes any two executors of the
// same job (a resume racing the original request); each row's status is
// re-read INSIDE the lock, so whichever runs second finds it done and skips.
async function processRows(tx: Prisma.TransactionClient, ctx: ExecutionContext, ids: string[]): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"hc:import-exec:" + ctx.jobId}, 0))`;
  for (const id of ids) {
    const ledger = await tx.importRowResult.findUnique({ where: { id } });
    if (!ledger || ledger.status !== "PENDING") continue;
    const row = ctx.rows.get(rowKey(ledger.sheetId, ledger.rowNumber));
    if (!row) throw new ImportRowError("PREVIEW_ROW_MISSING", "The stored check for this row is missing.");

    let outcome: { status: "SUCCEEDED" | "SKIPPED_DUPLICATE"; createdRecordId: string | null; note?: string };
    if (ledger.sheetId === "ROOM_TYPES") outcome = await createRoomTypeRow(tx, ctx, row);
    else if (ledger.sheetId === "ROOMS") outcome = await createRoomRow(tx, ctx, row);
    else throw new ImportRowError("UNSUPPORTED_SHEET", "This worksheet cannot be imported yet.");

    await tx.importRowResult.update({
      where: { id },
      data: {
        status: outcome.status,
        createdRecordId: outcome.createdRecordId,
        attemptCount: { increment: 1 },
        errorCode: null,
        errorMessage: outcome.note ?? null,
      },
    });
  }
}

async function createRoomTypeRow(tx: Prisma.TransactionClient, ctx: ExecutionContext, row: PreviewRow) {
  const v = row.values;
  const name = String(v.name);
  // RoomType has no database unique on (property, name); re-check inside the
  // lock so a type created since the check is left alone, not duplicated.
  const existing = await tx.roomType.count({ where: { propertyId: ctx.propertyId, name } });
  if (existing > 0) return { status: "SKIPPED_DUPLICATE" as const, createdRecordId: null, note: "Already exists. Left unchanged." };
  const created = await createRoomType(
    {
      tenantId: ctx.tenantId,
      propertyId: ctx.propertyId,
      data: {
        name,
        basePrice: String(v.basePrice),
        ...(typeof v.category === "string" ? { category: v.category as RoomCategory } : {}),
        ...(typeof v.maxAdults === "number" ? { maxAdults: v.maxAdults } : {}),
        ...(typeof v.maxChildren === "number" ? { maxChildren: v.maxChildren } : {}),
        ...(typeof v.description === "string" ? { description: v.description } : {}),
      },
    },
    tx,
  );
  return { status: "SUCCEEDED" as const, createdRecordId: created.id };
}

async function createRoomRow(tx: Prisma.TransactionClient, ctx: ExecutionContext, row: PreviewRow) {
  const v = row.values;
  const label = String(v.label);
  const typeName = String(v.roomTypeName);
  // rooms.@@unique([propertyId, label]) is the real guard; this pre-check
  // turns the normal "already there" case into a clean skip, not an error.
  const existing = await tx.room.count({ where: { propertyId: ctx.propertyId, label } });
  if (existing > 0) return { status: "SKIPPED_DUPLICATE" as const, createdRecordId: null, note: "A room with this label already exists. Left unchanged." };

  // The room type is whatever this job just created under that name, else
  // exactly one existing type at THIS property — never another property's.
  const createdHere = await tx.importRowResult.findFirst({
    where: { importJobId: ctx.jobId, sheetId: "ROOM_TYPES", label: typeName, status: "SUCCEEDED" },
    select: { createdRecordId: true },
  });
  let roomTypeId = createdHere?.createdRecordId ?? null;
  if (!roomTypeId) {
    const matches = await tx.roomType.findMany({ where: { propertyId: ctx.propertyId, name: typeName }, select: { id: true }, take: 2 });
    if (matches.length > 1) throw new ImportRowError("AMBIGUOUS_REFERENCE", `More than one room type is named "${typeName}", so room "${label}" cannot be placed.`);
    roomTypeId = matches[0]?.id ?? null;
  }
  if (!roomTypeId) throw new ImportRowError("MISSING_DEPENDENCY", `Room type "${typeName}" was not created or found, so room "${label}" cannot be added.`);

  const [room] = await createUnits(
    {
      tenantId: ctx.tenantId,
      propertyId: ctx.propertyId,
      roomTypeId,
      labels: [label],
      attributes: { ...(typeof v.floor === "string" ? { floor: v.floor } : {}), ...(typeof v.wing === "string" ? { wing: v.wing } : {}) },
      actorStaffId: ctx.actorStaffId,
    },
    tx,
  );
  return { status: "SUCCEEDED" as const, createdRecordId: room.id };
}

async function finalizeJob(actor: ImportActor, ctx: ExecutionContext): Promise<void> {
  await withTenant(actor.tenantId, async (tx) => {
    const grouped = await tx.importRowResult.groupBy({ by: ["status"], where: { importJobId: ctx.jobId }, _count: { _all: true } });
    const n = (s: ImportRowStatus) => grouped.find((g) => g.status === s)?._count._all ?? 0;
    if (n("PENDING") > 0) return; // still has work: stays IMPORTING (resumable)
    const status = n("FAILED") > 0 || n("EXCLUDED") > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED";
    // Only the executor that actually flips the state writes the audit event.
    const flipped = await tx.importJob.updateMany({
      where: { id: ctx.jobId, status: "IMPORTING" },
      data: { status, completedAt: new Date() },
    });
    if (flipped.count !== 1) return;
    await recordAuditEvent(tx, actor.tenantId, {
      action: "import.completed",
      resourceType: "import_job",
      resourceId: ctx.jobId,
      propertyId: ctx.propertyId,
      businessUnitId: "accommodation",
      metadata: { status, created: n("SUCCEEDED"), alreadyExisting: n("SKIPPED_DUPLICATE"), failed: n("FAILED"), leftOut: n("EXCLUDED") },
    });
  });
}

// ------------------------------------------------------------ result CSV

function csvCell(value: string | number | null): string {
  const text = value === null ? "" : neutralizeSpreadsheetValue(String(value));
  return `"${text.replace(/"/g, '""')}"`;
}

const RESULT_WORDS: Record<ImportRowStatus, string> = {
  SUCCEEDED: "Created",
  SKIPPED_DUPLICATE: "Already existed (left unchanged)",
  FAILED: "Failed",
  EXCLUDED: "Not imported (had errors)",
  PENDING: "Not yet processed",
};

export function executionToCsv(summary: ExecutionSummary): string {
  const lines = [["Worksheet", "Row", "Record", "Result", "Details"].map(csvCell).join(",")];
  for (const r of summary.rows) {
    lines.push([r.sheetName, r.rowNumber, r.label, RESULT_WORDS[r.status], r.errorMessage].map(csvCell).join(","));
  }
  return `﻿${lines.join("\r\n")}\r\n`;
}

export async function getExecutionCsv(actor: ImportActor, jobId: string): Promise<string | null> {
  const summary = await loadAuthorizedJob(actor, jobId, (tx) => loadExecutionSummary(tx, jobId));
  return summary ? executionToCsv(summary) : null;
}
