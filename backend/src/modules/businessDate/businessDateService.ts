import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent, recordDeniedAuditEvent } from "../../shared/audit/auditLog.js";
import { addDays, daysBetween, isCalendarDate, isValidTimeZone, localDateString } from "../../shared/time/zonedTime.js";
import type { AuthContext } from "../auth/authMiddleware.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";

// Phase 2 business-date foundation - ONE shared operating-date service per property, used by every Business Unit at that
// property (no per-unit calendars). Vocabulary (see RAZZO_PHASE2_BUSINESS_DATE_ARCHITECTURE.md):
//   transaction timestamp   an instant (UTC) already on every record; never rewritten here
//   local calendar date     derived from an instant + the property's IANA timezone; changes at local midnight
//   ACTIVE BUSINESS DATE    this service's authoritative state; changes ONLY when an authorized person advances it
//   business-day close      an OPERATIONAL ROLLOVER recorded in an append-only ledger - NOT an accounting close
//   cashier session         unchanged (P2-01); may span several business dates
// The server clock reaching midnight never changes the business date. Historical records are never given or re-given a
// business date: the date of an instant is DERIVED from the ledger and is null before tracking began.

export class BusinessDateError extends Error {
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
  throw new BusinessDateError(code, message, status, details);
};

// Test seam: lets a test make a rollover fail half-way to prove it leaves nothing behind. No production code sets it.
export const faultInjection: { afterClosureInsert?: () => Promise<void> } = {};
// Injectable clock (same idea as approvalClock): the only time source the service reads.
export const businessDateClock = { now: (): Date => new Date() };

type Tx = Prisma.TransactionClient;
const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const fromDate = (d: Date) => d.toISOString().slice(0, 10);

// ----------------------------------------------------------------------------------------------- authorization
// Property-level keys (the operating day belongs to the property, not to one unit), evaluated by the same scope-aware
// resolver as everything else: a login that cannot act at THIS property is refused whatever else it holds.
async function requireKey(auth: AuthContext, propertyId: string, key: Resource, action: string): Promise<void> {
  if (await hasPermissionInContext(auth, propertyId, key)) return;
  await recordDeniedAuditEvent(auth.tenantId, { action: "business_date.denied", resourceType: "business_date", resourceId: propertyId, propertyId, metadata: { action, requiredKey: key } });
  fail("NOT_AUTHORIZED", "You do not have permission for this business-date action at this property.", 403, { requiredKey: key });
}

async function loadProperty(tx: Tx, propertyId: string) {
  const property = await tx.property.findUnique({ where: { id: propertyId }, select: { id: true, name: true, timezone: true } });
  if (!property) return fail("PROPERTY_NOT_FOUND", "Property not found.", 404);
  return property;
}

// ----------------------------------------------------------------------------------------------- status
export type BusinessDateState = "TIMEZONE_NOT_CONFIGURED" | "NOT_STARTED" | "ACTIVE";

export async function getBusinessDateStatus(auth: AuthContext, propertyId: string) {
  await requireKey(auth, propertyId, "operatingDay.view", "view");
  return withTenant(auth.tenantId, async (tx) => {
    const property = await loadProperty(tx, propertyId);
    const state = await tx.propertyBusinessDate.findUnique({ where: { propertyId } });
    const now = businessDateClock.now();
    const base = { propertyId, timezone: property.timezone, financialClose: { status: "NOT_PERFORMED", note: "The business day is an operational date only. No accounting close, night audit or journal posting exists yet." } };
    if (!property.timezone) {
      return { ...base, state: "TIMEZONE_NOT_CONFIGURED" as BusinessDateState, currentBusinessDate: null, localCalendarDate: null, lagDays: null, activeSince: null, version: null };
    }
    const local = localDateString(now, property.timezone);
    if (!state) {
      return { ...base, state: "NOT_STARTED" as BusinessDateState, currentBusinessDate: null, localCalendarDate: local, lagDays: null, activeSince: null, version: null };
    }
    const current = fromDate(state.currentBusinessDate);
    return {
      ...base,
      state: "ACTIVE" as BusinessDateState,
      currentBusinessDate: current,
      localCalendarDate: local,
      // positive = the business date is behind the calendar (a night close is overdue); 0 = same day; negative = ahead
      lagDays: daysBetween(current, local),
      activeSince: state.activeSince,
      version: state.version,
    };
  });
}

// ----------------------------------------------------------------------------------------------- timezone
export async function setPropertyTimezone(auth: AuthContext, propertyId: string, timezone: unknown) {
  await requireKey(auth, propertyId, "operatingDay.manage", "set_timezone");
  if (!isValidTimeZone(timezone)) fail("TIMEZONE_INVALID", "Use an IANA time zone such as Africa/Nairobi or Europe/London (not an offset like +03:00).", 400);
  const tz = timezone as string;
  return withTenant(auth.tenantId, async (tx) => {
    const property = await loadProperty(tx, propertyId);
    if (property.timezone === tz) return { propertyId, timezone: tz, changed: false };
    await tx.property.update({ where: { id: propertyId }, data: { timezone: tz } });
    // The running state keeps its date; only the zone used to compare with the calendar changes. Past ledger rows keep
    // the zone they were closed under - history is never reinterpreted.
    await tx.propertyBusinessDate.updateMany({ where: { propertyId }, data: { timezone: tz } });
    await recordAuditEvent(tx, auth.tenantId, {
      action: "business_date.timezone_set",
      resourceType: "business_date",
      resourceId: propertyId,
      propertyId,
      changes: [{ field: "timezone", from: property.timezone, to: tz }],
    });
    return { propertyId, timezone: tz, changed: true, previousTimezone: property.timezone };
  });
}

// ----------------------------------------------------------------------------------------------- start the calendar
export async function initializeBusinessDate(auth: AuthContext, propertyId: string, input: { businessDate?: string }) {
  await requireKey(auth, propertyId, "operatingDay.manage", "initialize");
  return withTenant(auth.tenantId, async (tx) => {
    const property = await loadProperty(tx, propertyId);
    if (!property.timezone) return fail("TIMEZONE_NOT_CONFIGURED", "Set the property's time zone first.", 409);
    if (await tx.propertyBusinessDate.findUnique({ where: { propertyId } })) return fail("ALREADY_INITIALIZED", "This property already has a business date.", 409);
    const now = businessDateClock.now();
    const local = localDateString(now, property.timezone);
    const date = input.businessDate ?? local;
    if (!isCalendarDate(date)) return fail("BUSINESS_DATE_INVALID", "Use a real calendar date (YYYY-MM-DD).", 400);
    // Guard against typos: starting more than a day away from the local calendar is almost certainly a mistake.
    if (Math.abs(daysBetween(local, date)) > 1) return fail("BUSINESS_DATE_OUT_OF_RANGE", "The starting business date must be within a day of the property's local date.", 400, { localCalendarDate: local });
    const created = await tx.propertyBusinessDate.create({
      data: { tenantId: auth.tenantId, propertyId, currentBusinessDate: toDate(date), activeSince: now, timezone: property.timezone, initializedByUserId: auth.userId },
    });
    await recordAuditEvent(tx, auth.tenantId, {
      action: "business_date.initialized",
      resourceType: "business_date",
      resourceId: propertyId,
      propertyId,
      metadata: { businessDate: date, localCalendarDate: local, timezone: property.timezone },
    });
    return { propertyId, currentBusinessDate: date, activeSince: created.activeSince, version: created.version, timezone: property.timezone };
  });
}

// ----------------------------------------------------------------------------------------------- derivation
// The business date in force at an instant, from the rollover ledger. null with a reason when it cannot be known.
export type BusinessDateAt = { businessDate: string | null; reason: "OK" | "NOT_TRACKED" | "BEFORE_TRACKING" };

export async function makeBusinessDateResolver(tx: Tx, tenantId: string, propertyId: string, from: Date, to: Date) {
  const [closures, state] = await Promise.all([
    tx.businessDayClosure.findMany({ where: { tenantId, propertyId, closedAt: { gt: from }, startedAt: { lt: to } }, orderBy: { startedAt: "asc" } }),
    tx.propertyBusinessDate.findUnique({ where: { propertyId } }),
  ]);
  return (instant: Date): BusinessDateAt => {
    if (!state) return { businessDate: null, reason: "NOT_TRACKED" };
    for (const c of closures) if (c.startedAt <= instant && instant < c.closedAt) return { businessDate: fromDate(c.businessDate), reason: "OK" };
    if (state.activeSince <= instant) return { businessDate: fromDate(state.currentBusinessDate), reason: "OK" };
    return { businessDate: null, reason: "BEFORE_TRACKING" };
  };
}

export async function businessDateForInstant(auth: AuthContext, propertyId: string, at: Date) {
  await requireKey(auth, propertyId, "operatingDay.view", "resolve");
  return withTenant(auth.tenantId, async (tx) => {
    await loadProperty(tx, propertyId);
    const resolve = await makeBusinessDateResolver(tx, auth.tenantId, propertyId, new Date(at.getTime() - 1), new Date(at.getTime() + 1));
    const result = resolve(at);
    return { propertyId, at, ...result };
  });
}

// ----------------------------------------------------------------------------------------------- close readiness
export type CheckSeverity = "BLOCKER" | "WARNING" | "INFO";
export interface ReadinessCheck {
  code: string;
  severity: CheckSeverity;
  count: number;
  message: string;
  sample?: Record<string, unknown>[];
  // A BLOCKER can be carried over only by explicitly acknowledging its code (with a reason); nothing is ever closed for you.
  acknowledgeable: boolean;
}

async function evaluateReadiness(tx: Tx, tenantId: string, propertyId: string, businessDate: string, timezone: string, now: Date) {
  const checks: ReadinessCheck[] = [];
  const sessions = await tx.cashierSession.findMany({ where: { tenantId, propertyId, status: "OPEN" }, select: { id: true, businessUnitId: true, collectionPoint: true, openedAt: true }, orderBy: { openedAt: "asc" }, take: 20 });
  const sessionCount = await tx.cashierSession.count({ where: { tenantId, propertyId, status: "OPEN" } });
  if (sessionCount > 0) {
    checks.push({ code: "OPEN_CASHIER_SESSIONS", severity: "BLOCKER", count: sessionCount, acknowledgeable: true, message: "Cashier sessions are still open. They are not closed for you; close them, or carry them over knowingly (a session may span business dates).", sample: sessions });
  }
  const pending = await tx.payment.findMany({ where: { tenantId, propertyId, status: "PENDING", createdAt: { lt: now } }, select: { id: true, businessUnitId: true, method: true, amount: true }, take: 20 });
  const pendingCount = await tx.payment.count({ where: { tenantId, propertyId, status: "PENDING", createdAt: { lt: now } } });
  if (pendingCount > 0) {
    checks.push({ code: "PENDING_PAYMENTS", severity: "BLOCKER", count: pendingCount, acknowledgeable: true, message: "Payments are still pending with the provider. They will complete or fail under whatever business date is active then.", sample: pending.map((p) => ({ ...p, amount: p.amount.toFixed(2) })) });
  }
  const stuck = await tx.approvalRequest.findMany({
    where: { tenantId, propertyId, status: "APPROVED", OR: [{ executionStatus: "EXECUTING" }, { executionStatus: "EXECUTION_FAILED", executionUncertain: true }] },
    select: { id: true, operationType: true, subjectId: true, executionStatus: true },
    take: 20,
  });
  if (stuck.length > 0) {
    checks.push({ code: "UNRESOLVED_FINANCIAL_EXECUTIONS", severity: "BLOCKER", count: stuck.length, acknowledgeable: true, message: "An approved financial operation was interrupted or has an unknown provider outcome. Reconcile it (it is never retried blindly).", sample: stuck });
  }
  const unreviewed = await tx.cashierSession.count({ where: { tenantId, propertyId, status: "CLOSED", discrepancyStatus: "PENDING_REVIEW" } });
  if (unreviewed > 0) {
    checks.push({ code: "UNREVIEWED_CASH_DISCREPANCIES", severity: "WARNING", count: unreviewed, acknowledgeable: false, message: "Closed cashier sessions have cash variances awaiting review." });
  }
  const openApprovals = await tx.approvalRequest.count({
    where: { tenantId, propertyId, expiresAt: { gt: now }, executionUncertain: false, OR: [{ status: "PENDING" }, { status: "APPROVED", executionStatus: { in: ["NOT_EXECUTED", "EXECUTION_FAILED"] } }] },
  });
  if (openApprovals > 0) {
    checks.push({ code: "OPEN_APPROVAL_REQUESTS", severity: "WARNING", count: openApprovals, acknowledgeable: false, message: "Approval requests are still waiting for a decision or for execution." });
  }
  const local = localDateString(now, timezone);
  if (daysBetween(businessDate, local) <= 0) {
    checks.push({ code: "BEFORE_CALENDAR_DAY_END", severity: "INFO", count: 1, acknowledgeable: false, message: `The property's local calendar date is still ${local}; the business day is being closed before the calendar day has ended.` });
  } else if (daysBetween(businessDate, local) > 1) {
    checks.push({ code: "BUSINESS_DATE_BEHIND_CALENDAR", severity: "INFO", count: daysBetween(businessDate, local), acknowledgeable: false, message: `The business date is ${daysBetween(businessDate, local)} days behind the local calendar; each day must be closed in turn.` });
  }
  checks.push({ code: "ACCOUNTING_CLOSE_NOT_AVAILABLE", severity: "INFO", count: 1, acknowledgeable: false, message: "No accounting close, night audit or journal posting exists yet: closing the business day only advances the operating date." });
  return { checks, localCalendarDate: local };
}

export async function closeReadiness(auth: AuthContext, propertyId: string) {
  await requireKey(auth, propertyId, "operatingDay.close", "readiness");
  return withTenant(auth.tenantId, async (tx) => {
    const property = await loadProperty(tx, propertyId);
    const state = await tx.propertyBusinessDate.findUnique({ where: { propertyId } });
    if (!property.timezone || !state) return fail(property.timezone ? "NOT_STARTED" : "TIMEZONE_NOT_CONFIGURED", "The business date has not been started for this property.", 409);
    const businessDate = fromDate(state.currentBusinessDate);
    const { checks, localCalendarDate } = await evaluateReadiness(tx, auth.tenantId, propertyId, businessDate, property.timezone, businessDateClock.now());
    return {
      propertyId,
      businessDate,
      nextBusinessDate: addDays(businessDate, 1),
      localCalendarDate,
      version: state.version,
      canClose: !checks.some((c) => c.severity === "BLOCKER"),
      checks,
      financialClose: { status: "NOT_PERFORMED" },
    };
  });
}

// ----------------------------------------------------------------------------------------------- the rollover
export async function closeBusinessDay(
  auth: AuthContext,
  propertyId: string,
  input: { expectedBusinessDate: string; expectedVersion: number; acknowledge?: string[]; note?: string },
) {
  await requireKey(auth, propertyId, "operatingDay.close", "close");
  const acknowledge = [...new Set(input.acknowledge ?? [])];
  const note = input.note?.trim();
  if (!isCalendarDate(input.expectedBusinessDate)) fail("BUSINESS_DATE_INVALID", "Use a real calendar date (YYYY-MM-DD).", 400);

  const ctl = { blocked: false };
  try {
    return await withTenant(auth.tenantId, async (tx) => {
      const property = await loadProperty(tx, propertyId);
      if (!property.timezone) return fail("TIMEZONE_NOT_CONFIGURED", "Set the property's time zone first.", 409);
      // One closer at a time per property: the state row is locked for the whole rollover.
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM property_business_dates WHERE "propertyId" = ${propertyId} FOR UPDATE`;
      if (locked.length === 0) return fail("NOT_STARTED", "The business date has not been started for this property.", 409);
      const state = await tx.propertyBusinessDate.findUniqueOrThrow({ where: { propertyId } });
      const current = fromDate(state.currentBusinessDate);
      // A stale or duplicate request (someone already advanced, or the screen is old) is refused without changing anything.
      if (input.expectedBusinessDate !== current || input.expectedVersion !== state.version) {
        return fail("BUSINESS_DATE_STALE", "The business date has changed since this screen was loaded.", 409, { currentBusinessDate: current, version: state.version });
      }
      const now = businessDateClock.now();
      const { checks, localCalendarDate } = await evaluateReadiness(tx, auth.tenantId, propertyId, current, property.timezone, now);
      const blockers = checks.filter((c) => c.severity === "BLOCKER");
      const unacknowledged = blockers.filter((b) => !acknowledge.includes(b.code));
      for (const code of acknowledge) if (!blockers.some((b) => b.code === code)) return fail("ACKNOWLEDGEMENT_NOT_APPLICABLE", `"${code}" is not currently blocking.`, 400);
      if (unacknowledged.length > 0) {
        ctl.blocked = true;
        return fail("CLOSE_PRECONDITIONS_NOT_MET", "The business day cannot be closed yet.", 409, { businessDate: current, blockers: unacknowledged.map((b) => ({ code: b.code, count: b.count, message: b.message })) });
      }
      if (blockers.length > 0 && (!note || note.length < 3)) return fail("REASON_REQUIRED", "Say why the open items are being carried over (at least 3 characters).", 400);

      const next = addDays(current, 1);
      await tx.businessDayClosure.create({
        data: {
          tenantId: auth.tenantId,
          propertyId,
          businessDate: toDate(current),
          nextBusinessDate: toDate(next),
          startedAt: state.activeSince,
          closedAt: now,
          timezone: property.timezone,
          localCalendarDateAtClose: toDate(localCalendarDate),
          closedBeforeCalendarEnd: daysBetween(current, localCalendarDate) <= 0,
          closedByUserId: auth.userId,
          readiness: checks as unknown as Prisma.InputJsonValue,
          acknowledged: acknowledge as unknown as Prisma.InputJsonValue,
          note: note ?? null,
        },
      });
      if (faultInjection.afterClosureInsert) await faultInjection.afterClosureInsert();
      // Compare-and-swap on the version, in the same transaction as the ledger row: both happen or neither does.
      const swapped = await tx.propertyBusinessDate.updateMany({
        where: { propertyId, version: state.version },
        data: { currentBusinessDate: toDate(next), activeSince: now, timezone: property.timezone, version: { increment: 1 } },
      });
      if (swapped.count === 0) return fail("BUSINESS_DATE_STALE", "The business date has changed since this screen was loaded.", 409);
      await recordAuditEvent(tx, auth.tenantId, {
        action: "business_date.advanced",
        resourceType: "business_date",
        resourceId: propertyId,
        propertyId,
        reason: note ?? null,
        changes: [{ field: "currentBusinessDate", from: current, to: next }],
        metadata: { closeKind: "OPERATIONAL_ROLLOVER", localCalendarDate, acknowledged: acknowledge, blockersCarriedOver: blockers.map((b) => ({ code: b.code, count: b.count })) },
      });
      return {
        closedBusinessDate: current,
        currentBusinessDate: next,
        activeSince: now,
        version: state.version + 1,
        closeKind: "OPERATIONAL_ROLLOVER" as const,
        carriedOver: blockers.map((b) => ({ code: b.code, count: b.count })),
        financialClose: { status: "NOT_PERFORMED" },
      };
    });
  } catch (error) {
    if (ctl.blocked && error instanceof BusinessDateError && error.code === "CLOSE_PRECONDITIONS_NOT_MET") {
      await recordDeniedAuditEvent(auth.tenantId, { action: "business_date.close_blocked", resourceType: "business_date", resourceId: propertyId, propertyId, metadata: { businessDate: input.expectedBusinessDate, blockers: error.details?.blockers ?? [] } });
    }
    // A concurrent duplicate that lost the race on the ledger's unique key is simply a stale request.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new BusinessDateError("BUSINESS_DATE_STALE", "The business date has already been closed.", 409);
    }
    throw error;
  }
}

// ----------------------------------------------------------------------------------------------- history
export async function listClosures(auth: AuthContext, propertyId: string, q: { limit?: number; cursor?: string }) {
  await requireKey(auth, propertyId, "operatingDay.view", "history");
  const limit = Math.min(Math.max(q.limit ?? 30, 1), 100);
  return withTenant(auth.tenantId, async (tx) => {
    await loadProperty(tx, propertyId);
    const rows = await tx.businessDayClosure.findMany({
      where: { propertyId },
      orderBy: [{ businessDate: "desc" }],
      take: limit + 1,
      ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    });
    const page = rows.slice(0, limit);
    return {
      items: page.map((c) => ({
        id: c.id,
        businessDate: fromDate(c.businessDate),
        nextBusinessDate: fromDate(c.nextBusinessDate),
        startedAt: c.startedAt,
        closedAt: c.closedAt,
        timezone: c.timezone,
        localCalendarDateAtClose: fromDate(c.localCalendarDateAtClose),
        closedBeforeCalendarEnd: c.closedBeforeCalendarEnd,
        closedByUserId: c.closedByUserId,
        closeKind: c.closeKind,
        acknowledged: c.acknowledged,
        note: c.note,
      })),
      nextCursor: rows.length > limit ? page[page.length - 1].id : null,
    };
  });
}
