import { Prisma } from "@prisma/client";
import type { Prisma as PrismaNs } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent, recordDeniedAuditEvent } from "../../shared/audit/auditLog.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import type { AuthContext } from "../auth/authMiddleware.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import { isBusinessUnitActiveForRequest } from "../businessUnits/businessUnitService.js";
import { isBusinessUnitEntitled } from "../subscriptions/subscriptionService.js";
import { makeBusinessDateResolver } from "../businessDate/businessDateService.js";
import { publishEvent } from "../../shared/events/outbox.js";

// P2-01 — the ONE shared cashier-session service. A session is an accountability layer over the existing payments
// (the payments table stays the only financial ledger): it records who was responsible for a drawer at an outlet, over
// which period, and reconciles the cash that SHOULD be there (from attributed payments) with what was COUNTED.
//
// Outlet model (no new structure invented): outlet = (property, Business Unit); drawer = a named collection point inside it.
// Decisions (documented in RAZZO_P2_01_CASHIER_SESSION_ARCHITECTURE.md): one OPEN session per drawer and per cashier
// (database-enforced); a hand-over is close-then-open; sessions are never auto-closed; no operating-day boundary is assumed.

// Business Units that can run a cashier session today, and the key that authorizes COLLECTING in each. Other units are
// refused explicitly (UNIT_NOT_SUPPORTED) rather than guessed.
export const SESSION_UNITS: Readonly<Record<string, Resource>> = {
  accommodation: "payments",
  restaurant: "restaurant.orders.settle",
  bar: "bar.orders.settle",
  coffee_shop: "coffeeShop.orders.settle",
};

export class CashierSessionError extends Error {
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
  throw new CashierSessionError(code, message, status, details);
};

const D = (v: Prisma.Decimal.Value) => new Prisma.Decimal(v);

export function parseMoney(value: unknown, field: string): Prisma.Decimal {
  const s = typeof value === "number" ? String(value) : value;
  if (typeof s !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(s.trim())) {
    return fail("INVALID_AMOUNT", `${field} must be a non-negative amount with at most 2 decimals.`, 400);
  }
  return D(s.trim());
}

// ----------------------------------------------------------------------------- authorization
async function can(auth: AuthContext, propertyId: string, key: Resource, businessUnitId: string): Promise<boolean> {
  return hasPermissionInContext(auth, propertyId, key, { businessUnitId });
}

async function assertUnitOperational(tenantId: string, propertyId: string, businessUnitId: string): Promise<void> {
  if (!SESSION_UNITS[businessUnitId]) fail("UNIT_NOT_SUPPORTED", `Cashier sessions are not available for "${businessUnitId}" yet.`, 400);
  const [active, entitled] = await Promise.all([
    isBusinessUnitActiveForRequest(tenantId, businessUnitId, propertyId),
    isBusinessUnitEntitled(tenantId, businessUnitId),
  ]);
  if (!entitled || !active) fail("UNIT_NOT_ACTIVE", "That business unit is not active at this property.", 403);
}

// ----------------------------------------------------------------------------- totals (derived, never stored as a ledger)
type PaymentLite = { id: string; method: string; status: string; amount: Prisma.Decimal; refundedAt: Date | null };

export interface SessionTotals {
  openingFloat: string;
  cash: { collected: string; refundedInSession: string; expected: string };
  nonCash: Record<string, { collected: string; refundedInSession: string }>;
  counts: { completed: number; refunded: number; pending: number; failed: number };
  pending: { count: number; amount: string };
  postCloseRefunds: { count: number; amount: string };
}

export function computeTotals(
  openingFloat: Prisma.Decimal,
  payments: PaymentLite[],
  window: { from: Date; to: Date | null },
): SessionTotals {
  let cashIn = D(0);
  let cashOut = D(0);
  let pendingAmt = D(0);
  let pendingCount = 0;
  let postCount = 0;
  let postAmt = D(0);
  const counts = { completed: 0, refunded: 0, pending: 0, failed: 0 };
  const nonCash: Record<string, { in: Prisma.Decimal; out: Prisma.Decimal }> = {};
  for (const p of payments) {
    if (p.status === "PENDING") {
      counts.pending += 1;
      pendingCount += 1;
      pendingAmt = pendingAmt.plus(p.amount);
      continue;
    }
    if (p.status === "FAILED") {
      counts.failed += 1;
      continue;
    }
    const received = p.status === "COMPLETED" || p.status === "REFUNDED";
    if (!received) continue;
    if (p.status === "COMPLETED") counts.completed += 1;
    // A refund counts inside the session only if it happened while the session was open; a later refund is reported
    // separately and never alters a closed session's figures.
    const refundedInside = p.status === "REFUNDED" && p.refundedAt !== null && p.refundedAt >= window.from && (window.to === null || p.refundedAt <= window.to);
    const refundedAfter = p.status === "REFUNDED" && p.refundedAt !== null && window.to !== null && p.refundedAt > window.to;
    if (p.status === "REFUNDED") counts.refunded += 1;
    if (refundedAfter) {
      postCount += 1;
      postAmt = postAmt.plus(p.amount);
    }
    if (p.method === "CASH") {
      cashIn = cashIn.plus(p.amount);
      if (refundedInside) cashOut = cashOut.plus(p.amount);
    } else {
      const slot = (nonCash[p.method] ??= { in: D(0), out: D(0) });
      slot.in = slot.in.plus(p.amount);
      if (refundedInside) slot.out = slot.out.plus(p.amount);
    }
  }
  return {
    openingFloat: openingFloat.toFixed(2),
    cash: { collected: cashIn.toFixed(2), refundedInSession: cashOut.toFixed(2), expected: openingFloat.plus(cashIn).minus(cashOut).toFixed(2) },
    nonCash: Object.fromEntries(Object.entries(nonCash).map(([m, v]) => [m, { collected: v.in.toFixed(2), refundedInSession: v.out.toFixed(2) }])),
    counts,
    pending: { count: pendingCount, amount: pendingAmt.toFixed(2) },
    postCloseRefunds: { count: postCount, amount: postAmt.toFixed(2) },
  };
}

async function loadPayments(tx: PrismaNs.TransactionClient, sessionId: string): Promise<PaymentLite[]> {
  return tx.payment.findMany({ where: { cashierSessionId: sessionId }, select: { id: true, method: true, status: true, amount: true, refundedAt: true } });
}

type SessionRow = NonNullable<Awaited<ReturnType<PrismaNs.TransactionClient["cashierSession"]["findFirst"]>>>;

export function presentSession(s: SessionRow) {
  return {
    id: s.id,
    propertyId: s.propertyId,
    businessUnitId: s.businessUnitId,
    collectionPoint: s.collectionPoint,
    status: s.status,
    version: s.version,
    openedByStaffId: s.openedByStaffId,
    openedAt: s.openedAt,
    openingFloat: s.openingFloat.toFixed(2),
    closedAt: s.closedAt,
    closeMode: s.closeMode,
    closingNote: s.closingNote,
    countedCash: s.countedCash?.toFixed(2) ?? null,
    expectedCash: s.expectedCash?.toFixed(2) ?? null,
    cashVariance: s.cashVariance?.toFixed(2) ?? null,
    discrepancyStatus: s.discrepancyStatus,
    reviewedAt: s.reviewedAt,
    reviewNote: s.reviewNote,
    closingSummary: s.closingSummary,
  };
}

// ----------------------------------------------------------------------------- open
export async function openSession(
  auth: AuthContext,
  input: { propertyId: string; businessUnitId: string; collectionPoint?: string; openingFloat?: unknown },
) {
  const { tenantId } = auth;
  const point = (input.collectionPoint ?? "MAIN").trim();
  if (point.length === 0 || point.length > 60) fail("INVALID_COLLECTION_POINT", "The collection point must be 1-60 characters.", 400);
  const float = input.openingFloat === undefined ? D(0) : parseMoney(input.openingFloat, "openingFloat");

  await assertUnitOperational(tenantId, input.propertyId, input.businessUnitId);
  const collectKey = SESSION_UNITS[input.businessUnitId];
  const allowed = (await can(auth, input.propertyId, "cashier.session.open", input.businessUnitId)) && (await can(auth, input.propertyId, collectKey, input.businessUnitId));
  if (!allowed) {
    await recordDeniedAuditEvent(tenantId, {
      action: "cashier_session.open_denied",
      resourceType: "cashier_session",
      propertyId: input.propertyId,
      businessUnitId: input.businessUnitId,
      metadata: { reason: "not_authorized_for_outlet", collectionPoint: point },
    });
    fail("NOT_AUTHORIZED_FOR_OUTLET", "You are not authorized to run a cashier session at this outlet.", 403);
  }

  try {
    return await withTenant(tenantId, async (tx) => {
      const staff = await tx.staff.findFirst({ where: { userId: auth.userId }, select: { id: true, employmentStatus: true } });
      if (!staff || staff.employmentStatus !== "ACTIVE") fail("NO_STAFF_PROFILE", "A cashier session needs an active linked staff profile.", 403);
      const created = await tx.cashierSession.create({
        data: { tenantId, propertyId: input.propertyId, businessUnitId: input.businessUnitId, collectionPoint: point, openedByStaffId: staff!.id, openedByUserId: auth.userId, openingFloat: float },
      });
      await recordAuditEvent(tx, tenantId, {
        action: "cashier_session.opened",
        resourceType: "cashier_session",
        resourceId: created.id,
        propertyId: created.propertyId,
        businessUnitId: created.businessUnitId,
        metadata: { collectionPoint: point, openingFloat: float.toFixed(2), openedByStaffId: staff!.id },
      });
      return presentSession(created);
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      // Postgres reports which partial unique index fired; map to a stable code.
      // Prisma does not always name partial/expression indexes in meta, so decide by looking at the state.
      const target = JSON.stringify(error.meta ?? {});
      const cashierAlreadyOpen =
        target.includes("one_open_per_cashier") ||
        (!target.includes("one_open_per_drawer") &&
          (await withTenant(auth.tenantId, (tx) => tx.cashierSession.count({ where: { tenantId: auth.tenantId, openedByUserId: auth.userId, status: "OPEN" } }))) > 0);
      if (cashierAlreadyOpen) fail("SESSION_ALREADY_OPEN_FOR_CASHIER", "You already have an open cashier session. Close it before opening another.", 409);
      fail("SESSION_ALREADY_OPEN_AT_POINT", "This collection point already has an open session. It must be closed (hand-over) before another opens.", 409);
    }
    throw error;
  }
}

// ----------------------------------------------------------------------------- read
async function loadAuthorized(
  auth: AuthContext,
  tx: PrismaNs.TransactionClient,
  sessionId: string,
  contextPropertyId: string | undefined,
  need: "own_or_view" | "own" = "own_or_view",
): Promise<{ session: SessionRow; isOwn: boolean; canView: boolean }> {
  const session = await tx.cashierSession.findFirst({ where: { id: sessionId } });
  if (!session) return fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
  try {
    assertPropertyContextMatch(session.propertyId, contextPropertyId);
  } catch (error) {
    if (error instanceof PropertyMismatchError) return fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
    throw error;
  }
  const isOwn = session.openedByUserId === auth.userId;
  const canView = isOwn || (need === "own_or_view" && (await can(auth, session.propertyId, "cashier.session.view", session.businessUnitId)));
  if (!canView) return fail("SESSION_NOT_FOUND", "Cashier session not found.", 404); // existence is not disclosed
  return { session, isOwn, canView };
}

export async function getMyActiveSession(auth: AuthContext, contextPropertyId: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    const s = await tx.cashierSession.findFirst({ where: { openedByUserId: auth.userId, status: "OPEN", ...(contextPropertyId ? { propertyId: contextPropertyId } : {}) } });
    return s ? presentSession(s) : null;
  });
}

export async function getSession(auth: AuthContext, sessionId: string, contextPropertyId: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    const { session } = await loadAuthorized(auth, tx, sessionId, contextPropertyId);
    const payments = await loadPayments(tx, session.id);
    const totals = computeTotals(session.openingFloat, payments, { from: session.openedAt, to: session.closedAt });
    return { session: presentSession(session), totals };
  });
}

export async function listSessionTransactions(auth: AuthContext, sessionId: string, contextPropertyId: string | undefined, opts: { cursor?: string; limit?: number }) {
  const take = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  return withTenant(auth.tenantId, async (tx) => {
    const { session } = await loadAuthorized(auth, tx, sessionId, contextPropertyId);
    const rows = await tx.payment.findMany({
      where: { cashierSessionId: session.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: take + 1,
      ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
      // No guest identity or phone numbers: a cashier's session list is about money, not people.
      select: { id: true, createdAt: true, method: true, status: true, amount: true, referenceType: true, referenceId: true, reservationId: true, refundedAt: true },
    });
    const page = rows.slice(0, take);
    return {
      items: page.map((p) => ({ ...p, amount: p.amount.toFixed(2) })),
      nextCursor: rows.length > take ? page[page.length - 1].id : null,
    };
  });
}

export async function reconciliationPreview(auth: AuthContext, sessionId: string, contextPropertyId: string | undefined, countedCash?: unknown) {
  return withTenant(auth.tenantId, async (tx) => {
    const { session } = await loadAuthorized(auth, tx, sessionId, contextPropertyId);
    const payments = await loadPayments(tx, session.id);
    const totals = computeTotals(session.openingFloat, payments, { from: session.openedAt, to: session.closedAt });
    const expected = D(totals.cash.expected);
    const counted = countedCash === undefined ? null : parseMoney(countedCash, "countedCash");
    // Evidence-based hint only (never auto-attributed): collections this cashier received at this outlet during the window
    // that carry no session pointer — e.g. taken before the session was opened or through a path that does not attribute.
    const unattributed = await tx.payment.findMany({
      where: {
        receivedByStaffId: session.openedByStaffId,
        propertyId: session.propertyId,
        businessUnitId: session.businessUnitId,
        cashierSessionId: null,
        createdAt: { gte: session.openedAt, ...(session.closedAt ? { lte: session.closedAt } : {}) },
      },
      select: { amount: true },
    });
    const blockers = totals.pending.count > 0 ? [{ code: "SESSION_HAS_PENDING_PAYMENTS", count: totals.pending.count, amount: totals.pending.amount }] : [];
    return {
      session: presentSession(session),
      totals,
      expectedCash: expected.toFixed(2),
      countedCash: counted?.toFixed(2) ?? null,
      cashVariance: counted ? counted.minus(expected).toFixed(2) : null,
      explanation:
        counted === null
          ? "Enter the cash you counted to see the variance."
          : counted.equals(expected)
            ? "Counted cash matches the expected cash."
            : counted.greaterThan(expected)
              ? `Counted cash is ${counted.minus(expected).toFixed(2)} MORE than expected (opening float + cash collected - cash refunded in this session).`
              : `Counted cash is ${expected.minus(counted).toFixed(2)} LESS than expected (opening float + cash collected - cash refunded in this session).`,
      unattributedCollections: { count: unattributed.length, amount: unattributed.reduce((a, p) => a.plus(p.amount), D(0)).toFixed(2) },
      blockers,
      canClose: session.status === "OPEN" && blockers.length === 0,
    };
  });
}

export async function listSessions(
  auth: AuthContext,
  contextPropertyId: string | undefined,
  q: { businessUnitId?: string; status?: "OPEN" | "CLOSED"; discrepancy?: string; from?: Date; to?: Date; cursor?: string; limit?: number },
) {
  const take = Math.min(Math.max(q.limit ?? 25, 1), 100);
  // Units whose sessions this login may see beyond its own: decided per unit, at the property, by the same resolver.
  const viewable: string[] = [];
  if (contextPropertyId) for (const bu of Object.keys(SESSION_UNITS)) if (await can(auth, contextPropertyId, "cashier.session.view", bu)) viewable.push(bu);
  return withTenant(auth.tenantId, async (tx) => {
    const where: PrismaNs.CashierSessionWhereInput = {
      ...(contextPropertyId ? { propertyId: contextPropertyId } : {}),
      OR: [{ openedByUserId: auth.userId }, ...(viewable.length > 0 ? [{ businessUnitId: { in: viewable } }] : [])],
      ...(q.businessUnitId ? { businessUnitId: q.businessUnitId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.discrepancy ? { discrepancyStatus: q.discrepancy as PrismaNs.CashierSessionWhereInput["discrepancyStatus"] } : {}),
      ...(q.from || q.to ? { openedAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lte: q.to } : {}) } } : {}),
    };
    const rows = await tx.cashierSession.findMany({ where, orderBy: [{ openedAt: "desc" }, { id: "desc" }], take: take + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}) });
    const page = rows.slice(0, take);
    return { items: page.map(presentSession), nextCursor: rows.length > take ? page[page.length - 1].id : null };
  });
}

// ----------------------------------------------------------------------------- close
async function closeInternal(
  auth: AuthContext,
  sessionId: string,
  contextPropertyId: string | undefined,
  input: { countedCash: unknown; expectedVersion: unknown; note?: string; mode: "SELF" | "SUPERVISOR" },
) {
  const counted = parseMoney(input.countedCash, "countedCash");
  if (typeof input.expectedVersion !== "number" || !Number.isInteger(input.expectedVersion)) fail("INVALID_VERSION", "expectedVersion (the session version you last saw) is required.", 400);
  if (input.mode === "SUPERVISOR" && !(input.note && input.note.trim().length >= 3)) fail("REASON_REQUIRED", "A supervisor close needs a reason.", 400);

  return withTenant(auth.tenantId, async (tx) => {
    // Serialize with attribution (FOR SHARE in the payment guard) and with any concurrent close.
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM cashier_sessions WHERE id = ${sessionId} FOR UPDATE`;
    if (locked.length === 0) fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
    const session = (await tx.cashierSession.findFirst({ where: { id: sessionId } }))!;
    try {
      assertPropertyContextMatch(session.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
      throw error;
    }
    const isOwn = session.openedByUserId === auth.userId;
    if (input.mode === "SELF") {
      if (!isOwn) fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
      if (!(await can(auth, session.propertyId, "cashier.session.close", session.businessUnitId))) fail("NOT_AUTHORIZED_FOR_OUTLET", "You are no longer authorized to close this session. Ask a supervisor.", 403);
    } else {
      if (isOwn) fail("SUPERVISOR_CANNOT_CLOSE_OWN", "Close your own session normally; supervisor close is for someone else's session.", 403);
      if (!(await can(auth, session.propertyId, "cashier.session.supervise", session.businessUnitId))) fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
    }
    if (session.status === "CLOSED") fail("SESSION_CLOSED", "This session is already closed.", 409);
    if (session.version !== input.expectedVersion) fail("SESSION_VERSION_STALE", "This session changed since you loaded it. Reload and try again.", 409, { currentVersion: session.version });

    const payments = await loadPayments(tx, session.id);
    const now = new Date();
    const totals = computeTotals(session.openingFloat, payments, { from: session.openedAt, to: now });
    if (totals.pending.count > 0) fail("SESSION_HAS_PENDING_PAYMENTS", "Payments attributed to this session are still pending. Wait for them to complete or fail before closing.", 409, { pending: totals.pending });
    const expected = D(totals.cash.expected);
    const variance = counted.minus(expected);
    const mode = input.mode;
    const updated = await tx.cashierSession.update({
      where: { id: session.id },
      data: {
        status: "CLOSED",
        version: { increment: 1 },
        closedAt: now,
        closedByUserId: auth.userId,
        closeMode: mode,
        closingNote: input.note?.trim() || null,
        countedCash: counted,
        expectedCash: expected,
        cashVariance: variance,
        closingSummary: totals as unknown as PrismaNs.InputJsonValue,
        discrepancyStatus: variance.isZero() ? "NONE" : "PENDING_REVIEW",
      },
    });
    await recordAuditEvent(tx, auth.tenantId, {
      action: mode === "SELF" ? "cashier_session.closed" : "cashier_session.supervisor_closed",
      resourceType: "cashier_session",
      resourceId: session.id,
      propertyId: session.propertyId,
      businessUnitId: session.businessUnitId,
      metadata: { expectedCash: expected.toFixed(2), countedCash: counted.toFixed(2), cashVariance: variance.toFixed(2), openedByStaffId: session.openedByStaffId, closeMode: mode, reason: mode === "SUPERVISOR" ? input.note : undefined },
    });
    if (!variance.isZero()) {
      // P2-05: reviewers are resolved after commit from their current authority at this branch and unit (never the closer/opener).
      await publishEvent(tx, auth.tenantId, "cashier.discrepancy_pending", {
        sessionId: session.id, propertyId: session.propertyId, businessUnitId: session.businessUnitId, openedByUserId: session.openedByUserId, closedByUserId: auth.userId,
      });
    }
    return { session: presentSession(updated), totals };
  });
}

export const closeSession = (auth: AuthContext, id: string, ctx: string | undefined, input: { countedCash: unknown; expectedVersion: unknown; note?: string }) =>
  closeInternal(auth, id, ctx, { ...input, mode: "SELF" });
export const supervisorCloseSession = (auth: AuthContext, id: string, ctx: string | undefined, input: { countedCash: unknown; expectedVersion: unknown; note?: string }) =>
  closeInternal(auth, id, ctx, { ...input, mode: "SUPERVISOR" });

// ----------------------------------------------------------------------------- discrepancy review
export async function reviewDiscrepancy(auth: AuthContext, sessionId: string, contextPropertyId: string | undefined, note: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM cashier_sessions WHERE id = ${sessionId} FOR UPDATE`;
    if (locked.length === 0) fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
    const session = (await tx.cashierSession.findFirst({ where: { id: sessionId } }))!;
    try {
      assertPropertyContextMatch(session.propertyId, contextPropertyId);
    } catch (error) {
      if (error instanceof PropertyMismatchError) fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
      throw error;
    }
    if (!(await can(auth, session.propertyId, "cashier.session.review", session.businessUnitId))) fail("SESSION_NOT_FOUND", "Cashier session not found.", 404);
    if (session.status !== "CLOSED") fail("SESSION_NOT_CLOSED", "Only a closed session can be reviewed.", 409);
    if (session.discrepancyStatus === "NONE") fail("REVIEW_NOT_REQUIRED", "This session closed without a discrepancy.", 409);
    if (session.discrepancyStatus === "REVIEWED") fail("REVIEW_ALREADY_DONE", "This discrepancy has already been reviewed.", 409);
    // Separation of duties: nobody reviews a discrepancy on a session they opened or closed. (No configured policy waives this.)
    if (auth.userId === session.openedByUserId || auth.userId === session.closedByUserId) fail("REVIEWER_IS_CLOSER", "A discrepancy must be reviewed by someone other than the person who ran or closed the session.", 403);
    if (!note || note.trim().length < 3) fail("REASON_REQUIRED", "A review note is required.", 400);
    const updated = await tx.cashierSession.update({ where: { id: session.id }, data: { discrepancyStatus: "REVIEWED", reviewedByUserId: auth.userId, reviewedAt: new Date(), reviewNote: note!.trim(), version: { increment: 1 } } });
    await recordAuditEvent(tx, auth.tenantId, {
      action: "cashier_session.discrepancy_reviewed",
      resourceType: "cashier_session",
      resourceId: session.id,
      propertyId: session.propertyId,
      businessUnitId: session.businessUnitId,
      metadata: { cashVariance: session.cashVariance?.toFixed(2), note: note!.trim() },
    });
    return presentSession(updated);
  });
}

// ----------------------------------------------------------------------------------------------- business dates (read-only)
// A cashier session is bounded by its own timestamps and MAY span several business dates (an overnight front desk). Nothing
// about expected cash, counted cash or variance changes. For reporting, each attributed payment is placed on the business
// date that was ACTIVE AT ITS OWN TIMESTAMP (derived from the rollover ledger) - never all on the session's opening date.
// Instants from before business-date tracking began have no business date (reported under "untracked"), never a guess.
export async function sessionBusinessDates(auth: AuthContext, sessionId: string, contextPropertyId: string | undefined) {
  return withTenant(auth.tenantId, async (tx) => {
    const { session } = await loadAuthorized(auth, tx, sessionId, contextPropertyId);
    const end = session.closedAt ?? new Date();
    const resolve = await makeBusinessDateResolver(tx, auth.tenantId, session.propertyId, session.openedAt, new Date(end.getTime() + 1));
    const payments = await tx.payment.findMany({
      where: { cashierSessionId: session.id },
      select: { method: true, status: true, amount: true, createdAt: true, refundedAt: true },
    });
    type Bucket = { cashCollected: PrismaNs.Decimal; nonCashCollected: PrismaNs.Decimal; cashRefunded: PrismaNs.Decimal; payments: number };
    const buckets = new Map<string, Bucket>();
    const bucket = (key: string): Bucket => {
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { cashCollected: D(0), nonCashCollected: D(0), cashRefunded: D(0), payments: 0 }));
      return b;
    };
    for (const p of payments) {
      if (p.status !== "COMPLETED" && p.status !== "REFUNDED") continue;
      const b = bucket(resolve(p.createdAt).businessDate ?? "untracked");
      b.payments += 1;
      if (p.method === "CASH") b.cashCollected = b.cashCollected.plus(p.amount);
      else b.nonCashCollected = b.nonCashCollected.plus(p.amount);
      if (p.status === "REFUNDED" && p.method === "CASH" && p.refundedAt) bucket(resolve(p.refundedAt).businessDate ?? "untracked").cashRefunded = bucket(resolve(p.refundedAt).businessDate ?? "untracked").cashRefunded.plus(p.amount);
    }
    const opened = resolve(session.openedAt);
    const closed = session.closedAt ? resolve(session.closedAt) : null;
    const dates = [...buckets.keys()].sort();
    return {
      sessionId: session.id,
      openedOnBusinessDate: opened.businessDate,
      closedOnBusinessDate: closed?.businessDate ?? null,
      // true when the session's own period crossed at least one business-day rollover
      spansMultipleBusinessDates: closed ? opened.businessDate !== closed.businessDate : resolve(new Date()).businessDate !== opened.businessDate,
      byBusinessDate: dates.map((date) => {
        const b = buckets.get(date)!;
        return { businessDate: date === "untracked" ? null : date, untracked: date === "untracked", payments: b.payments, cashCollected: b.cashCollected.toFixed(2), nonCashCollected: b.nonCashCollected.toFixed(2), cashRefunded: b.cashRefunded.toFixed(2) };
      }),
      note: "Attribution is by each payment's own timestamp. Expected cash and variance are unaffected and still computed over the whole session.",
    };
  });
}

// ----------------------------------------------------------------------------------------------- outlet picker
// The outlets THIS login may open a session for at this branch: a supported unit that is installed, active and entitled, where
// the person holds both the session key and that unit's own collection key (the exact check openSession makes). The picker never
// offers anything the server would then refuse. Drawer names are suggestions from this person's own past sessions; "MAIN" is the default.
const OUTLET_LABEL: Record<string, string> = { accommodation: "Front desk", restaurant: "Restaurant", bar: "Bar", coffee_shop: "Coffee shop" };

export async function listAuthorizedOutlets(auth: AuthContext, propertyId: string) {
  const out: { businessUnitId: string; label: string; collectionPoints: string[] }[] = [];
  for (const [unit, collectKey] of Object.entries(SESSION_UNITS)) {
    const [active, entitled] = await Promise.all([isBusinessUnitActiveForRequest(auth.tenantId, unit, propertyId), isBusinessUnitEntitled(auth.tenantId, unit)]);
    if (!active || !entitled) continue;
    if (!(await can(auth, propertyId, "cashier.session.open", unit)) || !(await can(auth, propertyId, collectKey, unit))) continue;
    const past = await withTenant(auth.tenantId, (tx) =>
      tx.cashierSession.findMany({ where: { openedByUserId: auth.userId, propertyId, businessUnitId: unit }, select: { collectionPoint: true }, orderBy: { openedAt: "desc" }, take: 20 }),
    );
    out.push({ businessUnitId: unit, label: OUTLET_LABEL[unit] ?? unit, collectionPoints: [...new Set(["MAIN", ...past.map((p) => p.collectionPoint)])] });
  }
  return out;
}
