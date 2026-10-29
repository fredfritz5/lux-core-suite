import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent, recordDeniedAuditEvent, type AuditAction } from "../../shared/audit/auditLog.js";
import { assertPropertyContextMatch, getUserBranchScope, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import type { AuthContext } from "../auth/authMiddleware.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { APPROVAL_OPERATIONS, ExecutionOutcomeUncertainError, type ApprovalOperation, type ApprovalScope } from "./approvalOperations.js";
import { findApplicablePolicy } from "./approvalGate.js";
import { publishEvent } from "../../shared/events/outbox.js";
import { notifyApprovalDecided } from "../notifications/operationalNotificationService.js";

export { findApplicablePolicy };

// P2-02 — the ONE shared approval service. It records requests, applies configurable policy, enforces who may decide, and
// drives a controlled lifecycle:
//
//   decision:   PENDING -> APPROVED | REJECTED | CANCELLED | EXPIRED          (APPROVED -> EXPIRED while unexecuted)
//   execution:  NOT_EXECUTED -> EXECUTING -> EXECUTED | EXECUTION_FAILED -> (retry) EXECUTING
//
// An approval is permission to ATTEMPT the operation. Approving never changes a balance: execution is a separate, explicit,
// re-validated call into the operation's own authoritative service (see approvalOperations.ts), and its outcome is stored
// separately. The database enforces the frozen states, write-once decisions, no self-decision and one live request per subject.

// PROVISIONAL defaults - safety bounds, not business thresholds (the business has not set them). Both are configurable:
//   APPROVAL_DEFAULT_VALIDITY_HOURS   how long a request stays usable when no policy says otherwise (default 24, 1-8760)
//   APPROVAL_EXECUTION_STALE_MINUTES  how long an EXECUTING attempt may run before it is treated as interrupted (default 15, 1-1440)
// A matching policy's expiresAfterHours overrides the validity default. A value is read when a request is made and stored on
// the request (expiresAt), so changing the setting never alters requests that already exist. Invalid settings fall back to
// the defaults (never to "no expiry").
export const DEFAULT_APPROVAL_VALIDITY_HOURS = 24;
export const DEFAULT_EXECUTION_STALE_MINUTES = 15;

function boundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}
export const approvalDefaults = () => ({
  validityHours: boundedInt(process.env.APPROVAL_DEFAULT_VALIDITY_HOURS, DEFAULT_APPROVAL_VALIDITY_HOURS, 1, 8760),
  validityHoursSource: boundedInt(process.env.APPROVAL_DEFAULT_VALIDITY_HOURS, -1, 1, 8760) !== -1 ? "environment" : "built-in provisional default",
  executionStaleMinutes: boundedInt(process.env.APPROVAL_EXECUTION_STALE_MINUTES, DEFAULT_EXECUTION_STALE_MINUTES, 1, 1440),
});

// Injectable clock: the only time source the approval lifecycle reads, so expiry can be exercised without privileged database edits.
export const approvalClock = { now: (): Date => new Date() };

export class ApprovalError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}
const fail = (code: string, message: string, status: number, details?: Record<string, unknown>): never => {
  throw new ApprovalError(code, message, status, details);
};

type Tx = Prisma.TransactionClient;
const HOUR_MS = 3_600_000;

function operationOrFail(type: string): ApprovalOperation {
  const op = APPROVAL_OPERATIONS[type];
  if (!op) return fail("UNKNOWN_OPERATION", `"${type}" cannot be put behind an approval (not integrated).`, 400);
  return op;
}

async function authFor(tenantId: string, userId: string): Promise<AuthContext | null> {
  const user = await withTenant(tenantId, (tx) => tx.user.findFirst({ where: { id: userId }, select: { id: true, role: true } }));
  return user ? { userId: user.id, tenantId, role: user.role } : null;
}

// Authority depends only on (login, property, unit), so one answer serves every row sharing that scope in a listing.
function scopeCache(op: (auth: AuthContext, scope: ApprovalScope) => Promise<boolean>, auth: AuthContext) {
  const memo = new Map<string, Promise<boolean>>();
  return (scope: ApprovalScope) => {
    const key = `${scope.propertyId}|${scope.businessUnitId}`;
    let hit = memo.get(key);
    if (!hit) memo.set(key, (hit = op(auth, scope)));
    return hit;
  };
}

// ----------------------------------------------------------------------------------------------- presentation
type RequestRow = Prisma.ApprovalRequestGetPayload<object>;

export function presentApproval(r: RequestRow, now = approvalClock.now()) {
  // An interrupted or uncertain execution never lapses: it must be reconciled with the record of truth first.
  const lapsed = r.expiresAt <= now && !r.executionUncertain && (r.status === "PENDING" || (r.status === "APPROVED" && r.executionStatus !== "EXECUTED" && r.executionStatus !== "EXECUTING"));
  const stale = r.status === "APPROVED" && r.executionStatus === "EXECUTING" && r.executionStartedAt !== null && r.executionStartedAt.getTime() <= now.getTime() - approvalDefaults().executionStaleMinutes * 60_000;
  return {
    id: r.id,
    operationType: r.operationType,
    subjectType: r.subjectType,
    subjectId: r.subjectId,
    propertyId: r.propertyId,
    businessUnitId: r.businessUnitId,
    requestedByUserId: r.requestedByUserId,
    reason: r.reason,
    amount: r.amount ? r.amount.toFixed(2) : null,
    currency: r.currency,
    policyId: r.policyId,
    policyVersion: r.policyVersion,
    status: r.status,
    // What a client should show: a lapsed request reads EXPIRED even before the lazy sweep persists it.
    effectiveStatus: lapsed ? "EXPIRED" : r.status,
    version: r.version,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    decidedAt: r.decidedAt,
    decidedByUserId: r.decidedByUserId,
    decisionNote: r.decisionNote,
    execution: {
      status: r.executionStatus,
      attempts: r.executionAttempts,
      executedAt: r.executedAt,
      executedByUserId: r.executedByUserId,
      error: r.executionError,
      resultResourceId: r.resultResourceId,
      uncertain: r.executionUncertain,
      startedAt: r.executionStartedAt,
      // Needs a person to reconcile (interrupted attempt, or a provider outcome that is not known). Never auto-retried.
      needsReconciliation: r.status === "APPROVED" && r.executionStatus !== "EXECUTED" && (stale || (r.executionStatus === "EXECUTION_FAILED" && r.executionUncertain)),
    },
  };
}

async function writeEvent(tx: Tx, tenantId: string, approvalRequestId: string, action: string, actorUserId: string | null, note?: string | null, metadata?: Record<string, unknown>) {
  await tx.approvalEvent.create({ data: { tenantId, approvalRequestId, action, actorUserId, note: note ?? null, metadata: (metadata ?? undefined) as Prisma.InputJsonValue | undefined } });
}

async function audit(tx: Tx, tenantId: string, action: AuditAction, r: RequestRow, extra: { reason?: string | null; metadata?: Record<string, unknown> } = {}) {
  await recordAuditEvent(tx, tenantId, {
    action,
    resourceType: "approval_request",
    resourceId: r.id,
    propertyId: r.propertyId,
    businessUnitId: r.businessUnitId,
    reason: extra.reason ?? null,
    metadata: { operationType: r.operationType, subjectType: r.subjectType, subjectId: r.subjectId, amount: r.amount?.toFixed(2) ?? null, ...(extra.metadata ?? {}) },
  });
}

async function denyAudit(tenantId: string, action: AuditAction, r: { id?: string; propertyId: string | null; businessUnitId: string | null }, metadata: Record<string, unknown>) {
  await recordDeniedAuditEvent(tenantId, { action, resourceType: "approval_request", resourceId: r.id ?? null, propertyId: r.propertyId, businessUnitId: r.businessUnitId, metadata });
}

// ----------------------------------------------------------------------------------------------- lazy expiry
// Persists PENDING -> EXPIRED (and unexecuted APPROVED -> EXPIRED) once expiresAt passes, so a lapsed request is never
// executable and its one-live-per-subject slot is freed. Compare-and-swap per row; each winner writes its own history.
async function expireDue(tx: Tx, tenantId: string, extraWhere: Prisma.ApprovalRequestWhereInput = {}) {
  const now = approvalClock.now();
  const due = await tx.approvalRequest.findMany({
    where: {
      tenantId,
      expiresAt: { lte: now },
      executionUncertain: false,
      OR: [{ status: "PENDING" }, { status: "APPROVED", executionStatus: { in: ["NOT_EXECUTED", "EXECUTION_FAILED"] } }],
      ...extraWhere,
    },
    take: 100,
  });
  for (const r of due) {
    const swapped = await tx.approvalRequest.updateMany({
      where: { id: r.id, status: r.status, executionStatus: r.executionStatus },
      data: { status: "EXPIRED", expiredAt: now, version: { increment: 1 } },
    });
    if (swapped.count === 1) {
      await writeEvent(tx, tenantId, r.id, "EXPIRED", null, null, { from: r.status });
      await audit(tx, tenantId, "approval.expired", r, { metadata: { from: r.status } });
    }
  }
}

// Own transaction: the sweep must commit even when the caller then refuses the request because it has just expired.
const sweepExpired = (tenantId: string, extraWhere: Prisma.ApprovalRequestWhereInput) => withTenant(tenantId, (tx) => expireDue(tx, tenantId, extraWhere));

// ----------------------------------------------------------------------------------------------- request
export async function requestApproval(auth: AuthContext, contextPropertyId: string | undefined, input: { operationType: string; subjectId: string; reason: string }) {
  const op = operationOrFail(input.operationType);
  const reason = input.reason?.trim() ?? "";
  if (reason.length < 3 || reason.length > 500) fail("REASON_REQUIRED", "Give a reason of 3 to 500 characters.", 400);

  const subject = await withTenant(auth.tenantId, (tx) => op.loadSubject(tx, input.subjectId));
  const notFound = () => fail("SUBJECT_NOT_FOUND", "That record was not found.", 404);
  if (!subject) return notFound();
  try {
    assertPropertyContextMatch(subject.propertyId, contextPropertyId);
  } catch (error) {
    if (error instanceof PropertyMismatchError) return notFound();
    throw error;
  }
  // Authorization against the SUBJECT's own scope. Refused callers cannot tell the record exists.
  if (!(await op.canRequest(auth, subject))) {
    await denyAudit(auth.tenantId, "approval.request_denied", { propertyId: subject.propertyId, businessUnitId: subject.businessUnitId }, { operationType: op.type, subjectId: input.subjectId });
    return notFound();
  }
  const ineligible = op.eligibility(subject);
  if (ineligible) fail(ineligible, "This record cannot be the target of that operation in its current state.", 409);

  const requestedByStaffId = await resolveStaffIdForUser(auth.tenantId, auth.userId);
  try {
    return await withTenant(auth.tenantId, async (tx) => {
      // Free the slot of any lapsed request for this subject before the one-live-per-subject rule is applied.
      await expireDue(tx, auth.tenantId, { operationType: op.type, subjectType: op.subjectType, subjectId: input.subjectId });
      const policy = await findApplicablePolicy(tx, auth.tenantId, op.type, subject);
      const hours = policy?.expiresAfterHours ?? approvalDefaults().validityHours;
      const created = await tx.approvalRequest.create({
        data: {
          tenantId: auth.tenantId,
          propertyId: subject.propertyId,
          businessUnitId: subject.businessUnitId,
          operationType: op.type,
          subjectType: op.subjectType,
          subjectId: input.subjectId,
          requestedByUserId: auth.userId,
          requestedByStaffId,
          reason,
          amount: subject.amount === null ? null : new Prisma.Decimal(subject.amount),
          currency: subject.currency,
          subjectSnapshot: subject.snapshot as Prisma.InputJsonValue,
          policyId: policy?.id ?? null,
          policyVersion: policy?.version ?? null,
          expiresAt: new Date(approvalClock.now().getTime() + hours * HOUR_MS),
        },
      });
      await writeEvent(tx, auth.tenantId, created.id, "REQUESTED", auth.userId, reason, { policyId: policy?.id ?? null, policyVersion: policy?.version ?? null });
      await audit(tx, auth.tenantId, "approval.requested", created, { reason, metadata: { policyId: policy?.id ?? null, policyVersion: policy?.version ?? null } });
      // P2-05: announce through the outbox (same transaction): deciders are resolved AFTER commit from their current authority.
      await publishEvent(tx, auth.tenantId, "approval.requested", {
        approvalId: created.id, operationType: created.operationType, propertyId: created.propertyId, businessUnitId: created.businessUnitId, requestedByUserId: auth.userId,
      });
      return presentApproval(created);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const existing = await withTenant(auth.tenantId, (tx) =>
        tx.approvalRequest.findFirst({
          where: { operationType: op.type, subjectType: op.subjectType, subjectId: input.subjectId, OR: [{ status: "PENDING" }, { status: "APPROVED", executionStatus: { not: "EXECUTED" } }] },
          select: { id: true, status: true, requestedByUserId: true },
        }),
      );
      return fail("APPROVAL_ALREADY_OPEN", "An approval for this record is already open.", 409, existing ? { existingId: existing.id, status: existing.status, requestedByMe: existing.requestedByUserId === auth.userId } : undefined);
    }
    throw error;
  }
}

// ----------------------------------------------------------------------------------------------- read
async function loadVisible(auth: AuthContext, tx: Tx, id: string, contextPropertyId: string | undefined): Promise<RequestRow> {
  const row = await tx.approvalRequest.findUnique({ where: { id } });
  const notFound = () => fail("APPROVAL_NOT_FOUND", "Approval request not found.", 404);
  if (!row) return notFound();
  try {
    assertPropertyContextMatch(row.propertyId, contextPropertyId);
  } catch (error) {
    if (error instanceof PropertyMismatchError) return notFound();
    throw error;
  }
  if (row.requestedByUserId === auth.userId) return row;
  const op = APPROVAL_OPERATIONS[row.operationType];
  if (op && (await op.canDecide(auth, row))) return row;
  return notFound();
}

// Display names for the people on a request (staff full name; falls back to nothing - never an email or id).
async function namesFor(tx: Tx, userIds: (string | null)[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  if (ids.length === 0) return new Map();
  const staff = await tx.staff.findMany({ where: { userId: { in: ids } }, select: { userId: true, fullName: true } });
  return new Map(staff.flatMap((x) => (x.userId ? [[x.userId, x.fullName] as [string, string]] : [])));
}
const withNames = <T extends { requestedByUserId: string; decidedByUserId: string | null }>(items: T[], names: Map<string, string>) =>
  items.map((i) => ({ ...i, requestedByName: names.get(i.requestedByUserId) ?? null, decidedByName: i.decidedByUserId ? (names.get(i.decidedByUserId) ?? null) : null }));

export async function getApproval(auth: AuthContext, id: string, contextPropertyId: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    await expireDue(tx, auth.tenantId, { id });
    const row = await loadVisible(auth, tx, id, contextPropertyId);
    const events = await tx.approvalEvent.findMany({ where: { approvalRequestId: id }, orderBy: { createdAt: "asc" } });
    // What the request was made against, and what that thing is NOW (status/method/amount only - no customer data). A decider
    // is only ever shown this after loadVisible has confirmed they may see the request at all.
    const op = APPROVAL_OPERATIONS[row.operationType];
    const live = op ? await op.loadSubject(tx, row.subjectId) : null;
    const names = await namesFor(tx, [row.requestedByUserId, row.decidedByUserId, ...events.map((e) => e.actorUserId)]);
    return {
      ...withNames([presentApproval(row)], names)[0],
      context: { atRequest: row.subjectSnapshot ?? null, now: live?.snapshot ?? null },
      history: events.map((e) => ({ id: e.id, action: e.action, actorUserId: e.actorUserId, actorName: e.actorUserId ? (names.get(e.actorUserId) ?? null) : null, note: e.note, createdAt: e.createdAt, metadata: e.metadata })),
    };
  });
}

export async function listMine(auth: AuthContext, contextPropertyId: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    await expireDue(tx, auth.tenantId, { requestedByUserId: auth.userId });
    const rows = await tx.approvalRequest.findMany({
      where: { requestedByUserId: auth.userId, ...(contextPropertyId ? { propertyId: contextPropertyId } : {}) },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
    });
    return { items: rows.map((r) => presentApproval(r)) };
  });
}

// The approver's queue: PENDING requests whose own scope the caller may decide, never their own.
export async function listPending(auth: AuthContext, contextPropertyId: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    await expireDue(tx, auth.tenantId);
    const rows = await tx.approvalRequest.findMany({
      where: { status: "PENDING", requestedByUserId: { not: auth.userId }, ...(contextPropertyId ? { propertyId: contextPropertyId } : {}) },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 300,
    });
    const items = [];
    const decide = new Map<string, ReturnType<typeof scopeCache>>();
    for (const r of rows) {
      const op = APPROVAL_OPERATIONS[r.operationType];
      if (!op) continue;
      let can = decide.get(r.operationType);
      if (!can) decide.set(r.operationType, (can = scopeCache(op.canDecide, auth)));
      if (await can(r)) items.push(presentApproval(r));
    }
    return { items: withNames(items, await namesFor(tx, items.map((i) => i.requestedByUserId))) };
  });
}

export async function listHistory(
  auth: AuthContext,
  contextPropertyId: string | undefined,
  q: { status?: string; operationType?: string; cursor?: string; limit?: number },
) {
  const limit = Math.min(Math.max(q.limit ?? 25, 1), 100);
  return withTenant(auth.tenantId, async (tx) => {
    await expireDue(tx, auth.tenantId);
    const items: ReturnType<typeof presentApproval>[] = [];
    const decideBy = new Map<string, ReturnType<typeof scopeCache>>();
    let cursor = q.cursor;
    let exhausted = false;
    scan: for (let batch = 0; batch < 5; batch++) {
      const rows = await tx.approvalRequest.findMany({
        where: {
          ...(q.status ? { status: q.status as Prisma.ApprovalRequestWhereInput["status"] } : {}),
          ...(q.operationType ? { operationType: q.operationType } : {}),
          ...(contextPropertyId ? { propertyId: contextPropertyId } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 100,
        ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      });
      for (const r of rows) {
        if (items.length >= limit) break scan;
        cursor = r.id;
        let visible = r.requestedByUserId === auth.userId;
        if (!visible) {
          const op = APPROVAL_OPERATIONS[r.operationType];
          if (op) {
            let can = decideBy.get(r.operationType);
            if (!can) decideBy.set(r.operationType, (can = scopeCache(op.canDecide, auth)));
            visible = await can(r);
          }
        }
        if (visible) items.push(presentApproval(r));
      }
      if (rows.length < 100) {
        exhausted = true;
        break;
      }
    }
    return { items: withNames(items, await namesFor(tx, items.flatMap((i) => [i.requestedByUserId, i.decidedByUserId]))), nextCursor: exhausted ? null : cursor ?? null };
  });
}

// ----------------------------------------------------------------------------------------------- decide / cancel
async function decide(auth: AuthContext, contextPropertyId: string | undefined, id: string, outcome: "APPROVED" | "REJECTED", note: string | undefined) {
  const trimmed = note?.trim();
  if (outcome === "REJECTED" && (!trimmed || trimmed.length < 3)) fail("REASON_REQUIRED", "Say why the request is rejected (at least 3 characters).", 400);
  const deniedAction: AuditAction = "approval.decision_denied";
  await sweepExpired(auth.tenantId, { id });
  return withTenant(auth.tenantId, async (tx) => {
    const row = await tx.approvalRequest.findUnique({ where: { id } });
    const notFound = () => fail("APPROVAL_NOT_FOUND", "Approval request not found.", 404);
    if (!row) return notFound();
    try {
      assertPropertyContextMatch(row.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) return notFound();
      throw error;
    }
    // Maker-checker: the requester can see their own request but can never decide it, whatever else they hold.
    if (row.requestedByUserId === auth.userId) {
      await denyAudit(auth.tenantId, deniedAction, row, { reason: "SELF_DECISION", outcome });
      return fail("SELF_APPROVAL_FORBIDDEN", "You cannot decide your own request.", 403);
    }
    const op = APPROVAL_OPERATIONS[row.operationType];
    if (!op || !(await op.canDecide(auth, row))) {
      await denyAudit(auth.tenantId, deniedAction, row, { reason: "NOT_AUTHORIZED", outcome });
      return notFound();
    }
    if (row.status !== "PENDING") {
      return fail(row.status === "EXPIRED" ? "APPROVAL_EXPIRED" : "APPROVAL_NOT_PENDING", "This request is no longer pending.", 409, { status: row.status });
    }
    if (outcome === "APPROVED") {
      // The resource must still be what was requested: approving a refund of a payment that is already refunded is refused.
      const subject = await op.loadSubject(tx, row.subjectId);
      const code = !subject ? "SUBJECT_CHANGED" : op.changedSince(subject, (row.subjectSnapshot ?? {}) as Record<string, unknown>);
      if (code) return fail(code, "The record changed after the request was made.", 409);
    }
    const now = new Date();
    const swapped = await tx.approvalRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: outcome, decidedAt: now, decidedByUserId: auth.userId, decisionNote: trimmed ?? null, version: { increment: 1 } },
    });
    if (swapped.count === 0) return fail("APPROVAL_NOT_PENDING", "This request is no longer pending.", 409);
    const updated = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
    await writeEvent(tx, auth.tenantId, id, outcome, auth.userId, trimmed);
    await audit(tx, auth.tenantId, outcome === "APPROVED" ? "approval.approved" : "approval.rejected", updated, { reason: trimmed ?? null });
    await notifyApprovalDecided(tx, updated, outcome); // P2-05: the requester learns the outcome, atomically with the decision
    return presentApproval(updated);
  });
}

export const approveRequest = (auth: AuthContext, ctx: string | undefined, id: string, note?: string) => decide(auth, ctx, id, "APPROVED", note);
export const rejectRequest = (auth: AuthContext, ctx: string | undefined, id: string, note?: string) => decide(auth, ctx, id, "REJECTED", note);

export async function cancelRequest(auth: AuthContext, contextPropertyId: string | undefined, id: string, note?: string) {
  await sweepExpired(auth.tenantId, { id });
  return withTenant(auth.tenantId, async (tx) => {
    const row = await tx.approvalRequest.findUnique({ where: { id } });
    const notFound = () => fail("APPROVAL_NOT_FOUND", "Approval request not found.", 404);
    if (!row || row.requestedByUserId !== auth.userId) return notFound(); // only the requester may withdraw it
    try {
      assertPropertyContextMatch(row.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) return notFound();
      throw error;
    }
    if (row.status !== "PENDING") return fail("APPROVAL_NOT_PENDING", "Only a pending request can be cancelled.", 409, { status: row.status });
    const swapped = await tx.approvalRequest.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "CANCELLED", decidedAt: new Date(), decidedByUserId: auth.userId, decisionNote: note?.trim() || null, version: { increment: 1 } },
    });
    if (swapped.count === 0) return fail("APPROVAL_NOT_PENDING", "This request is no longer pending.", 409);
    const updated = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
    await writeEvent(tx, auth.tenantId, id, "CANCELLED", auth.userId, note?.trim());
    await audit(tx, auth.tenantId, "approval.cancelled", updated, { reason: note?.trim() ?? null });
    return presentApproval(updated);
  });
}

// ----------------------------------------------------------------------------------------------- execute
// Explicit, re-validated, single-winner. Three short steps so no database transaction is held open across the operation's
// own (possibly slow, external) work:
//   1. gate + claim (one transaction): live authority of the executor AND of the recorded approver, resource unchanged,
//      then compare-and-swap NOT_EXECUTED|EXECUTION_FAILED -> EXECUTING. Exactly one concurrent caller wins.
//   2. run the operation through its authoritative service (outside any approval transaction).
//   3. record the outcome (EXECUTED or EXECUTION_FAILED) with its own history and audit row.
// If the process dies between 2 and 3 the request stays EXECUTING for investigation: the operation's own compare-and-swap
// (e.g. refundPayment's status flip) still prevents a second execution.
export async function executeApproval(auth: AuthContext, contextPropertyId: string | undefined, id: string) {
  await sweepExpired(auth.tenantId, { id });
  const claimed = await withTenant(auth.tenantId, async (tx) => {
    const row = await tx.approvalRequest.findUnique({ where: { id } });
    const notFound = () => fail("APPROVAL_NOT_FOUND", "Approval request not found.", 404);
    if (!row) return notFound();
    try {
      assertPropertyContextMatch(row.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) return notFound();
      throw error;
    }
    const op = APPROVAL_OPERATIONS[row.operationType];
    if (!op) return fail("UNKNOWN_OPERATION", "This operation is no longer integrated.", 409);
    const isRequester = row.requestedByUserId === auth.userId;
    const mayExecute = await op.canDecide(auth, row);
    if (!isRequester && !mayExecute) return notFound();
    if (!mayExecute) {
      await denyAudit(auth.tenantId, "approval.execution_denied", row, { reason: "EXECUTOR_NOT_AUTHORIZED" });
      return fail("NOT_AUTHORIZED_TO_EXECUTE", "You do not have authority to carry out this operation.", 403);
    }
    if (row.status === "EXPIRED") return fail("APPROVAL_EXPIRED", "This approval has expired. Request it again.", 409);
    if (row.status !== "APPROVED") return fail("APPROVAL_NOT_APPROVED", "This request has not been approved.", 409, { status: row.status });
    if (row.executionStatus === "EXECUTED") return fail("ALREADY_EXECUTED", "This approval has already been carried out.", 409, { resultResourceId: row.resultResourceId });
    if (row.executionStatus === "EXECUTING") {
      const stale = row.executionStartedAt !== null && row.executionStartedAt.getTime() <= approvalClock.now().getTime() - approvalDefaults().executionStaleMinutes * 60_000;
      return stale ? fail("RECONCILIATION_REQUIRED", "An earlier attempt did not report back. Reconcile it before doing anything else.", 409) : fail("EXECUTION_IN_PROGRESS", "This approval is being carried out.", 409);
    }
    if (row.executionStatus === "EXECUTION_FAILED" && row.executionUncertain) return fail("RECONCILIATION_REQUIRED", "The provider's outcome for the last attempt is unknown. Reconcile it before retrying - a blind retry could refund twice.", 409);

    // The approver of record must STILL hold the authority they approved with (revocation during the workflow).
    const approver = row.decidedByUserId ? await authFor(auth.tenantId, row.decidedByUserId) : null;
    if (!approver || !(await op.canDecide(approver, row))) {
      await denyAudit(auth.tenantId, "approval.execution_denied", row, { reason: "APPROVER_AUTHORITY_REVOKED" });
      return fail("APPROVER_AUTHORITY_REVOKED", "The person who approved this no longer holds that authority.", 409);
    }

    const subject = await op.loadSubject(tx, row.subjectId);
    const changed = !subject ? "SUBJECT_CHANGED" : op.changedSince(subject, (row.subjectSnapshot ?? {}) as Record<string, unknown>);
    const swapped = await tx.approvalRequest.updateMany({
      where: { id, status: "APPROVED", executionUncertain: false, executionStatus: { in: ["NOT_EXECUTED", "EXECUTION_FAILED"] } },
      data: { executionStatus: "EXECUTING", executionStartedAt: approvalClock.now(), executionAttempts: { increment: 1 }, version: { increment: 1 } },
    });
    if (swapped.count === 0) return fail("EXECUTION_IN_PROGRESS", "This approval is being carried out or already finished.", 409);
    await writeEvent(tx, auth.tenantId, id, "EXECUTION_STARTED", auth.userId, null, { attempt: row.executionAttempts + 1 });
    if (changed) {
      // Resource changed since approval: durable failure record, nothing executed.
      await tx.approvalRequest.updateMany({ where: { id, executionStatus: "EXECUTING" }, data: { executionStatus: "EXECUTION_FAILED", executionError: changed, version: { increment: 1 } } });
      const failedRow = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
      await writeEvent(tx, auth.tenantId, id, "EXECUTION_FAILED", auth.userId, changed);
      await audit(tx, auth.tenantId, "approval.execution_failed", failedRow, { reason: changed });
      return { op, row, preFailed: changed };
    }
    return { op, row, preFailed: null as string | null };
  });

  if (claimed.preFailed) return fail(claimed.preFailed, "The record changed after approval; nothing was executed.", 409);

  let resultResourceId: string | undefined;
  let failure: { code: string; message: string; uncertain: boolean } | null = null;
  try {
    ({ resultResourceId } = await claimed.op.execute({ auth, subjectId: claimed.row.subjectId, reason: claimed.row.reason, approvalId: id }));
  } catch (error) {
    failure = {
      code: error instanceof ExecutionOutcomeUncertainError ? "OUTCOME_UNCERTAIN" : error instanceof Error && error.name !== "Error" ? error.name : "EXECUTION_ERROR",
      message: (error instanceof Error ? error.message : String(error)).slice(0, 300),
      uncertain: error instanceof ExecutionOutcomeUncertainError,
    };
  }

  return withTenant(auth.tenantId, async (tx) => {
    if (failure) {
      await tx.approvalRequest.updateMany({
        where: { id, executionStatus: "EXECUTING" },
        data: { executionStatus: "EXECUTION_FAILED", executionError: `${failure.code}: ${failure.message}`.slice(0, 400), executionUncertain: failure.uncertain, version: { increment: 1 } },
      });
      const failedRow = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
      await writeEvent(tx, auth.tenantId, id, "EXECUTION_FAILED", auth.userId, failure.code, { message: failure.message });
      await audit(tx, auth.tenantId, "approval.execution_failed", failedRow, { reason: failure.code, metadata: { message: failure.message } });
      return { outcome: "FAILED" as const, approval: presentApproval(failedRow) };
    }
    await tx.approvalRequest.updateMany({
      where: { id, executionStatus: "EXECUTING" },
      data: { executionStatus: "EXECUTED", executedAt: new Date(), executedByUserId: auth.userId, resultResourceId: resultResourceId ?? null, executionError: null, version: { increment: 1 } },
    });
    const done = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
    await writeEvent(tx, auth.tenantId, id, "EXECUTED", auth.userId, null, { resultResourceId: resultResourceId ?? null });
    await audit(tx, auth.tenantId, "approval.executed", done, { metadata: { resultResourceId: resultResourceId ?? null } });
    return { outcome: "EXECUTED" as const, approval: presentApproval(done) };
  });
}

// ----------------------------------------------------------------------------------------------- policy administration
async function assertPolicyAuthority(auth: AuthContext, propertyId: string | null) {
  // A property-scoped policy needs the key at that property. A tenant-wide one needs the key AND an organization-wide
  // (unrestricted) login: a branch-restricted manager must not be able to set policy for branches that are not theirs
  // (the resolver treats "no property" as "legacy, branch-agnostic", so the branch scope is checked explicitly here).
  if (propertyId === null && (await getUserBranchScope(auth)).kind !== "UNRESTRICTED") fail("NOT_AUTHORIZED", "Organization-wide policies need an organization-wide login.", 403);
  if (!(await hasPermissionInContext(auth, propertyId ?? undefined, "approvals.policy.manage"))) fail("NOT_AUTHORIZED", "You cannot manage approval policies here.", 403);
}

export interface PolicyInput {
  operationType: string;
  propertyId?: string | null;
  businessUnitId?: string | null;
  minAmount?: string | number | null;
  maxAmount?: string | number | null;
  directExecution?: "ALLOW" | "REQUIRE_APPROVAL";
  expiresAfterHours?: number | null;
  status?: "ACTIVE" | "INACTIVE";
}

function money(v: string | number | null | undefined, field: string): Prisma.Decimal | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim();
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(s)) return fail("INVALID_AMOUNT", `${field} must be a non-negative amount with at most 2 decimals.`, 400);
  return new Prisma.Decimal(s);
}

const presentPolicy = (p: Prisma.ApprovalPolicyGetPayload<object>) => ({
  id: p.id,
  operationType: p.operationType,
  propertyId: p.propertyId,
  businessUnitId: p.businessUnitId,
  minAmount: p.minAmount?.toFixed(2) ?? null,
  maxAmount: p.maxAmount?.toFixed(2) ?? null,
  directExecution: p.directExecution,
  expiresAfterHours: p.expiresAfterHours,
  status: p.status,
  version: p.version,
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

export async function createPolicy(auth: AuthContext, input: PolicyInput) {
  operationOrFail(input.operationType);
  const propertyId = input.propertyId ?? null;
  await assertPolicyAuthority(auth, propertyId);
  const min = money(input.minAmount, "minAmount");
  const max = money(input.maxAmount, "maxAmount");
  if (min && max && max.lt(min)) fail("INVALID_AMOUNT", "maxAmount must not be below minAmount.", 400);
  if (input.expiresAfterHours != null && (!Number.isInteger(input.expiresAfterHours) || input.expiresAfterHours < 1 || input.expiresAfterHours > 8760)) fail("INVALID_REQUEST", "expiresAfterHours must be a whole number of hours (1-8760).", 400);
  return withTenant(auth.tenantId, async (tx) => {
    if (propertyId && !(await tx.property.findUnique({ where: { id: propertyId }, select: { id: true } }))) return fail("PROPERTY_NOT_FOUND", "Property not found.", 404);
    const created = await tx.approvalPolicy.create({
      data: {
        tenantId: auth.tenantId,
        operationType: input.operationType,
        propertyId,
        businessUnitId: input.businessUnitId ?? null,
        minAmount: min,
        maxAmount: max,
        directExecution: input.directExecution ?? "ALLOW",
        expiresAfterHours: input.expiresAfterHours ?? null,
        status: input.status ?? "ACTIVE",
        createdByUserId: auth.userId,
      },
    });
    await recordAuditEvent(tx, auth.tenantId, {
      action: "approval_policy.created",
      resourceType: "approval_policy",
      resourceId: created.id,
      propertyId: created.propertyId,
      businessUnitId: created.businessUnitId,
      metadata: presentPolicy(created) as unknown as Record<string, unknown>,
    });
    return presentPolicy(created);
  });
}

export async function updatePolicy(auth: AuthContext, id: string, input: Partial<Omit<PolicyInput, "operationType" | "propertyId" | "businessUnitId">> & { expectedVersion: number }) {
  const current = await withTenant(auth.tenantId, (tx) => tx.approvalPolicy.findUnique({ where: { id } }));
  if (!current) return fail("POLICY_NOT_FOUND", "Policy not found.", 404);
  await assertPolicyAuthority(auth, current.propertyId);
  const data: Prisma.ApprovalPolicyUpdateManyMutationInput = { updatedByUserId: auth.userId, version: { increment: 1 }, updatedAt: new Date() };
  if (input.minAmount !== undefined) data.minAmount = money(input.minAmount, "minAmount");
  if (input.maxAmount !== undefined) data.maxAmount = money(input.maxAmount, "maxAmount");
  if (input.directExecution) data.directExecution = input.directExecution;
  if (input.status) data.status = input.status;
  if (input.expiresAfterHours !== undefined) data.expiresAfterHours = input.expiresAfterHours;
  return withTenant(auth.tenantId, async (tx) => {
    const swapped = await tx.approvalPolicy.updateMany({ where: { id, version: input.expectedVersion }, data });
    if (swapped.count === 0) return fail("POLICY_VERSION_STALE", "The policy changed; reload and try again.", 409);
    const updated = await tx.approvalPolicy.findUniqueOrThrow({ where: { id } });
    await recordAuditEvent(tx, auth.tenantId, {
      action: "approval_policy.updated",
      resourceType: "approval_policy",
      resourceId: id,
      propertyId: updated.propertyId,
      businessUnitId: updated.businessUnitId,
      metadata: { before: presentPolicy(current), after: presentPolicy(updated) } as unknown as Record<string, unknown>,
    });
    return presentPolicy(updated);
  });
}

export async function listPolicies(auth: AuthContext, contextPropertyId: string | undefined) {
  await assertPolicyAuthority(auth, contextPropertyId ?? null);
  return withTenant(auth.tenantId, async (tx) => {
    const rows = await tx.approvalPolicy.findMany({
      where: contextPropertyId ? { OR: [{ propertyId: null }, { propertyId: contextPropertyId }] } : {},
      orderBy: [{ createdAt: "desc" }],
    });
    return { items: rows.map(presentPolicy), defaults: approvalDefaults() };
  });
}


// ----------------------------------------------------------------------------------------------- reconcile (manual recovery)
// Resolves an interrupted attempt (EXECUTING past the stale window) or an uncertain provider outcome (EXECUTION_FAILED with
// executionUncertain) by READING the record of truth - the payment row, then the provider - never by repeating the operation.
//   EXECUTED      -> the effect is real: the request is closed as executed (the local record is caught up if only the provider had acted)
//   NOT_EXECUTED  -> the effect certainly did not happen: the request becomes a plain failure, so a retry is now safe
//   UNKNOWN       -> nothing changes; the request stays blocked and a person must investigate (the response says what was found)
// Only someone with decision authority for the subject's scope may reconcile; every attempt is audited and kept in history.
export async function reconcileApproval(auth: AuthContext, contextPropertyId: string | undefined, id: string) {
  const row = await withTenant(auth.tenantId, async (tx) => {
    const r = await tx.approvalRequest.findUnique({ where: { id } });
    const notFound = () => fail("APPROVAL_NOT_FOUND", "Approval request not found.", 404);
    if (!r) return notFound();
    try {
      assertPropertyContextMatch(r.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) return notFound();
      throw error;
    }
    const op = APPROVAL_OPERATIONS[r.operationType];
    if (!op || !(await op.canDecide(auth, r))) return notFound();
    if (r.status !== "APPROVED") return fail("APPROVAL_NOT_APPROVED", "Only an approved request has an execution to reconcile.", 409, { status: r.status });
    const stale = r.executionStatus === "EXECUTING" && r.executionStartedAt !== null && r.executionStartedAt.getTime() <= approvalClock.now().getTime() - approvalDefaults().executionStaleMinutes * 60_000;
    const uncertainFailure = r.executionStatus === "EXECUTION_FAILED" && r.executionUncertain;
    if (r.executionStatus === "EXECUTING" && !stale) return fail("EXECUTION_IN_PROGRESS", "An attempt is still within its allowed time. Try again later.", 409);
    if (!stale && !uncertainFailure) return fail("NOTHING_TO_RECONCILE", "There is no interrupted or uncertain attempt on this request.", 409, { executionStatus: r.executionStatus });
    // One reconciler at a time (version compare-and-swap); an uncertain failure is re-opened as EXECUTING while we look.
    const claim = await tx.approvalRequest.updateMany({
      where: { id, status: "APPROVED", version: r.version },
      data: { executionStatus: "EXECUTING", executionStartedAt: approvalClock.now(), version: { increment: 1 } },
    });
    if (claim.count === 0) return fail("EXECUTION_IN_PROGRESS", "Someone else is reconciling this request.", 409);
    await writeEvent(tx, auth.tenantId, id, "RECONCILIATION_STARTED", auth.userId, null, { from: r.executionStatus, uncertain: r.executionUncertain });
    return { r, op, cameFrom: r.executionStatus as "EXECUTING" | "EXECUTION_FAILED" };
  });

  let result: Awaited<ReturnType<ApprovalOperation["reconcile"]>>;
  try {
    result = await row.op.reconcile({ auth, subjectId: row.r.subjectId, reason: row.r.reason });
  } catch (error) {
    result = { outcome: "UNKNOWN", detail: "Reconciliation could not complete: " + (error instanceof Error ? error.message.slice(0, 200) : "error") };
  }

  return withTenant(auth.tenantId, async (tx) => {
    const now = new Date();
    if (result.outcome === "EXECUTED") {
      await tx.approvalRequest.updateMany({
        where: { id, executionStatus: "EXECUTING" },
        data: { executionStatus: "EXECUTED", executedAt: now, executedByUserId: auth.userId, resultResourceId: result.resultResourceId ?? null, executionError: null, executionUncertain: false, version: { increment: 1 } },
      });
    } else if (result.outcome === "NOT_EXECUTED") {
      await tx.approvalRequest.updateMany({
        where: { id, executionStatus: "EXECUTING" },
        data: { executionStatus: "EXECUTION_FAILED", executionError: ("RECONCILED_NOT_EXECUTED: " + result.detail).slice(0, 400), executionUncertain: false, version: { increment: 1 } },
      });
    } else if (row.cameFrom === "EXECUTION_FAILED") {
      // still unknown: put it back exactly as it was (uncertain, failed) so it stays blocked
      await tx.approvalRequest.updateMany({
        where: { id, executionStatus: "EXECUTING" },
        data: { executionStatus: "EXECUTION_FAILED", executionUncertain: true, executionError: ("UNRESOLVED: " + result.detail).slice(0, 400), version: { increment: 1 } },
      });
    }
    // (an interrupted EXECUTING attempt with an unknown outcome simply stays EXECUTING)
    const after = await tx.approvalRequest.findUniqueOrThrow({ where: { id } });
    await writeEvent(tx, auth.tenantId, id, result.outcome === "UNKNOWN" ? "RECONCILIATION_INCONCLUSIVE" : "RECONCILED_" + result.outcome, auth.userId, result.detail);
    await audit(tx, auth.tenantId, "approval.reconciled", after, { reason: result.outcome, metadata: { detail: result.detail, resultResourceId: result.resultResourceId ?? null } });
    return { outcome: result.outcome, detail: result.detail, approval: presentApproval(after) };
  });
}
