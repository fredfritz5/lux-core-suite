import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { runWithRequestContext } from "../../shared/audit/requestContext.js";
import { errorHandler } from "../../shared/http/errorHandler.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { assignRole } from "../../modules/staff/roleAssignmentService.js";
import { recordGenericPayment } from "../../modules/payments/paymentService.js";
import { businessDateClock, faultInjection } from "../../modules/businessDate/businessDateService.js";
import businessDateRoutes from "../../modules/businessDate/businessDateRoutes.js";
import cashierSessionRoutes from "../../modules/cashierSessions/cashierSessionRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// Business-date foundation on real PostgreSQL: property timezones, the active business date, the controlled operational
// rollover, and the cashier-session relationship. The wall clock is injectable only for the "what local date is it" cases;
// the lifecycle cases run on the real clock so the ledger's intervals are genuine.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor { token: string; userId: string; staffId: string; role: string; tenantId: string; sessionId: string }
async function login(tenantId: string, role: string, propertyId: string | null): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }), userId, staffId, role, tenantId, sessionId: result.sessionId };
}
async function call(a: Actor | null, method: string, path: string, opts: { property?: string; body?: object } = {}) {
  const h: Record<string, string> = {};
  if (a) h.Authorization = `Bearer ${a.token}`;
  if (opts.property) h["x-property-id"] = opts.property;
  if (opts.body) h["Content-Type"] = "application/json";
  const r = await fetch(`${baseUrl}${path}`, { method, headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let body: any = null;
  try { body = await r.json(); } catch { body = null; }
  return { status: r.status, body };
}
async function defineRole(tenantId: string, key: string, resources: Resource[]) {
  await createCustomRole(tenantId, { key, name: key, scope: "ORGANIZATION" });
  await setRoleResources(tenantId, key, resources);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Business-date foundation (real Postgres)", { timeout: 240_000 }, () => {
  let H: TestTenant; // hotel group, 2 branches
  let C: TestTenant; // clock-controlled properties (never rolled over)
  let R: TestTenant; // restaurant-only
  let U: TestTenant; // stranger
  let P1: string;
  let P2: string;
  const a: Record<string, Actor> = {};
  const owner = { userId: "", role: "OWNER", unrestricted: true as const };

  const status = (who: Actor, p: string) => call(who, "GET", "/business-date", { property: p });
  const close = (who: Actor, p: string, body: object) => call(who, "POST", "/business-date/close", { property: p, body });

  beforeAll(async () => {
    H = await createTestTenant(2);
    C = await createTestTenant(2);
    R = await createTestTenant(1);
    U = await createTestTenant(1);
    [P1, P2] = H.propertyIds;
    for (const p of [P1, P2]) await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, p);
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);

    await defineRole(H.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
    await defineRole(H.tenantId, "DAY_MANAGER", ["operatingDay.close", "operatingDay.manage"]);
    await defineRole(H.tenantId, "NOBODY", ["maintenance_report"]);
    await defineRole(R.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
    await defineRole(R.tenantId, "DAY_MANAGER", ["operatingDay.close", "operatingDay.manage"]);
    owner.userId = await createTestUser(H.tenantId, "OWNER");
    a.owner = await login(H.tenantId, "OWNER", null);
    a.cashier = await login(H.tenantId, "CASHIER_R", P1);
    a.cashier2 = await login(H.tenantId, "CASHIER_R", P1);
    a.manager = await login(H.tenantId, "DAY_MANAGER", P1);
    a.gm1 = await login(H.tenantId, "GM", P1);
    a.multi = await login(H.tenantId, "NOBODY", P1);
    await assignRole(H.tenantId, owner, a.multi.staffId, { roleKey: "DAY_MANAGER", propertyId: P1 }, undefined);
    a.cOwner = await login(C.tenantId, "OWNER", null);
    a.rOwner = await login(R.tenantId, "OWNER", null);
    a.rCashier = await login(R.tenantId, "CASHIER_R", R.propertyIds[0]);
    a.rManager = await login(R.tenantId, "DAY_MANAGER", R.propertyIds[0]);
    a.stranger = await login(U.tenantId, "OWNER", null);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(businessDateRoutes);
    app.use(cashierSessionRoutes);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 200_000);

  afterEach(() => {
    businessDateClock.now = () => new Date();
    faultInjection.afterClosureInsert = undefined;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, C, R, U]) {
      await withTenant(t.tenantId, async (tx) => {
        await tx.payment.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.cashierSession.deleteMany({ where: { tenantId: t.tenantId } });
      }).catch(() => undefined);
      // (the append-only ledger rows go with their tenant/property by foreign-key cascade)
      await destroyTestTenant(t.tenantId);
    }
  }, 120_000);

  // ------------------------------------------------------------------ timezone: no assumption, validated
  it("an existing property has NO timezone and nothing is assumed; the feature will not start until a person sets one", async () => {
    const s = await status(a.manager, P1);
    expect(s.status).toBe(200);
    expect(s.body.state).toBe("TIMEZONE_NOT_CONFIGURED");
    expect(s.body.timezone).toBeNull();
    expect(s.body.currentBusinessDate).toBeNull();
    expect(s.body.financialClose.status).toBe("NOT_PERFORMED");
    const init = await call(a.manager, "POST", "/business-date/initialize", { property: P1, body: {} });
    expect(init.status).toBe(409);
    expect(init.body.code).toBe("TIMEZONE_NOT_CONFIGURED");
    expect((await call(a.manager, "GET", "/business-date/close-readiness", { property: P1 })).body.code).toBe("TIMEZONE_NOT_CONFIGURED");
  });

  it("timezones must be IANA ids: offsets, abbreviations and junk are refused; the database refuses them too", async () => {
    for (const bad of ["+03:00", "EAT", "GMT+3", "Nairobi", "Africa/Nowhere", ""]) {
      const r = await call(a.manager, "PUT", "/business-date/timezone", { property: P1, body: { timezone: bad } });
      expect(r.status, bad).toBe(400);
      expect(r.body.code, bad).toBe("TIMEZONE_INVALID");
    }
    await expect(withTenant(H.tenantId, (tx) => tx.$executeRawUnsafe(`UPDATE properties SET "timezone" = '+03:00' WHERE id = '${P1}'`))).rejects.toThrow();
    const ok = await call(a.manager, "PUT", "/business-date/timezone", { property: P1, body: { timezone: "Africa/Nairobi" } });
    expect(ok.status).toBe(200);
    expect(ok.body.changed).toBe(true);
    expect((await call(a.manager, "PUT", "/business-date/timezone", { property: P1, body: { timezone: "Africa/Nairobi" } })).body.changed).toBe(false);
    const audit = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "business_date.timezone_set", resourceId: P1 } }));
    expect(audit).toBe(1);
  });

  // ------------------------------------------------------------------ authorization
  it("authorization: viewing is for people who take payments; configuring and advancing need explicit operating-day keys", async () => {
    expect((await status(a.cashier, P1)).status).toBe(200); // collects payments -> may SEE the indicator
    for (const [path, method, body] of [["/business-date/timezone", "PUT", { timezone: "Africa/Nairobi" }], ["/business-date/initialize", "POST", {}], ["/business-date/close", "POST", { expectedBusinessDate: "2026-01-01", expectedVersion: 0 }]] as const) {
      const r = await call(a.cashier, method, path, { property: P1, body });
      expect(r.status, path).toBe(403);
      expect(r.body.code).toBe("NOT_AUTHORIZED");
    }
    expect((await call(a.cashier, "GET", "/business-date/close-readiness", { property: P1 })).status).toBe(403);
    // a General Manager holds refund/oversight power but NOT the operating-day keys unless granted
    expect((await close(a.gm1, P1, { expectedBusinessDate: "2026-01-01", expectedVersion: 0 })).status).toBe(403);
    expect((await call(a.gm1, "PUT", "/business-date/timezone", { property: P1, body: { timezone: "Africa/Nairobi" } })).status).toBe(403);
    // a login without payment/operating keys cannot even see it; no token -> 401; another organization -> nothing
    expect((await status(a.multi, P2)).status).toBe(403);
    expect((await call(null, "GET", "/business-date", { property: P1 })).status).toBe(401);
    expect((await call(a.stranger, "GET", "/business-date", { property: P1 })).status).toBeGreaterThanOrEqual(400);
    const denials = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "business_date.denied" } }));
    expect(denials).toBeGreaterThanOrEqual(5);
  });

  // ------------------------------------------------------------------ local date semantics (clock-controlled tenant)
  it("the starting business date is the property's LOCAL date: the same instant starts different dates in different zones", async () => {
    const [N, LA] = C.propertyIds;
    businessDateClock.now = () => new Date("2026-10-30T22:30:00Z"); // 01:30 on the 31st in Nairobi, 15:30 on the 30th in Los Angeles
    for (const [p, tz] of [[N, "Africa/Nairobi"], [LA, "America/Los_Angeles"]] as const) {
      expect((await call(a.cOwner, "PUT", "/business-date/timezone", { property: p, body: { timezone: tz } })).status).toBe(200);
    }
    expect((await call(a.cOwner, "POST", "/business-date/initialize", { property: N, body: {} })).body.currentBusinessDate).toBe("2026-10-31");
    expect((await call(a.cOwner, "POST", "/business-date/initialize", { property: LA, body: {} })).body.currentBusinessDate).toBe("2026-10-30");
    expect((await call(a.cOwner, "POST", "/business-date/initialize", { property: LA, body: {} })).body.code).toBe("ALREADY_INITIALIZED");
  });

  it("the business date does NOT change when the calendar reaches midnight - only an authorized advance changes it", async () => {
    const [N] = C.propertyIds;
    businessDateClock.now = () => new Date("2026-11-03T09:00:00Z"); // three local days later
    const s = await status(a.cOwner, N);
    expect(s.body.currentBusinessDate).toBe("2026-10-31"); // unchanged
    expect(s.body.localCalendarDate).toBe("2026-11-03");
    expect(s.body.lagDays).toBe(3); // an overdue close is VISIBLE, not silently applied
    const rd = await call(a.cOwner, "GET", "/business-date/close-readiness", { property: N });
    expect(rd.body.checks.map((c: any) => c.code)).toContain("BUSINESS_DATE_BEHIND_CALENDAR");
  });

  it("initialization refuses a starting date far from the local calendar, and daylight-saving zones resolve correctly", async () => {
    const t = await createTestTenant(1);
    try {
      const owner2 = await login(t.tenantId, "OWNER", null);
      const p = t.propertyIds[0];
      await call(owner2, "PUT", "/business-date/timezone", { property: p, body: { timezone: "America/New_York" } });
      businessDateClock.now = () => new Date("2026-03-08T06:30:00Z"); // 01:30 EST, the hour before the clocks jump
      expect((await call(owner2, "POST", "/business-date/initialize", { property: p, body: { businessDate: "2026-03-20" } })).body.code).toBe("BUSINESS_DATE_OUT_OF_RANGE");
      expect((await call(owner2, "POST", "/business-date/initialize", { property: p, body: { businessDate: "2026-02-30" } })).body.code).toBe("BUSINESS_DATE_INVALID");
      const ok = await call(owner2, "POST", "/business-date/initialize", { property: p, body: {} });
      expect(ok.body.currentBusinessDate).toBe("2026-03-08");
      businessDateClock.now = () => new Date("2026-03-09T03:59:00Z"); // 23:59 EDT on the 8th (the 8th was a 23-hour day)
      expect((await call(owner2, "GET", "/business-date", { property: p })).body.localCalendarDate).toBe("2026-03-08");
      businessDateClock.now = () => new Date("2026-03-09T04:01:00Z"); // 00:01 on the 9th
      expect((await call(owner2, "GET", "/business-date", { property: p })).body.localCalendarDate).toBe("2026-03-09");
    } finally {
      await destroyTestTenant(t.tenantId);
    }
  });

  // ------------------------------------------------------------------ the controlled rollover (real clock) - hotel P1
  describe("operational rollover", () => {
    let startDate: string;
    let version = 0;

    it("start P1 (Nairobi) with the real clock", async () => {
      const init = await call(a.manager, "POST", "/business-date/initialize", { property: P1, body: {} });
      expect(init.status).toBe(201);
      startDate = init.body.currentBusinessDate;
      version = init.body.version;
      const s = await status(a.cashier, P1);
      expect(s.body.state).toBe("ACTIVE");
      expect(s.body.currentBusinessDate).toBe(startDate);
    });

    it("an open cashier session BLOCKS the close; it is never closed for you; carrying it over is explicit, reasoned and recorded", async () => {
      const open = await call(a.cashier, "POST", "/cashier-sessions", { property: P1, body: { businessUnitId: "restaurant", collectionPoint: "Overnight", openingFloat: "100" } });
      expect(open.status).toBe(201);
      const rd = await call(a.manager, "GET", "/business-date/close-readiness", { property: P1 });
      expect(rd.body.canClose).toBe(false);
      const sessions = rd.body.checks.find((c: any) => c.code === "OPEN_CASHIER_SESSIONS");
      expect(sessions.severity).toBe("BLOCKER");
      expect(sessions.count).toBe(1);
      expect(rd.body.checks.find((c: any) => c.code === "ACCOUNTING_CLOSE_NOT_AVAILABLE").severity).toBe("INFO");
      expect(rd.body.financialClose.status).toBe("NOT_PERFORMED");

      const blocked = await close(a.manager, P1, { expectedBusinessDate: startDate, expectedVersion: version });
      expect(blocked.status).toBe(409);
      expect(blocked.body.code).toBe("CLOSE_PRECONDITIONS_NOT_MET");
      expect(blocked.body.details.blockers[0].code).toBe("OPEN_CASHIER_SESSIONS");
      expect((await status(a.cashier, P1)).body.currentBusinessDate).toBe(startDate); // nothing moved
      expect((await withTenant(H.tenantId, (tx) => tx.cashierSession.findUniqueOrThrow({ where: { id: open.body.id } }))).status).toBe("OPEN"); // nothing was closed for them
      expect(await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "business_date.close_blocked" } }))).toBe(1);

      // acknowledging needs a stated reason, and only a code that is actually blocking
      expect((await close(a.manager, P1, { expectedBusinessDate: startDate, expectedVersion: version, acknowledge: ["OPEN_CASHIER_SESSIONS"] })).body.code).toBe("REASON_REQUIRED");
      expect((await close(a.manager, P1, { expectedBusinessDate: startDate, expectedVersion: version, acknowledge: ["PENDING_PAYMENTS"], note: "not blocking" })).body.code).toBe("ACKNOWLEDGEMENT_NOT_APPLICABLE");

      // payments taken BEFORE the rollover belong to the old business date, AFTER it to the new one
      await sleep(30);
      const ctx = { requestId: "bd", staff: { userId: a.cashier.userId, tenantId: H.tenantId, role: a.cashier.role, sessionId: a.cashier.sessionId } };
      const before = await runWithRequestContext(ctx, () => recordGenericPayment(H.tenantId, { propertyId: P1, businessUnitId: "restaurant", amount: 200, method: "CASH" }));
      expect(before.cashierSessionId).toBe(open.body.id);
      await sleep(30);
      const carried = await close(a.manager, P1, { expectedBusinessDate: startDate, expectedVersion: version, acknowledge: ["OPEN_CASHIER_SESSIONS"], note: "overnight front-of-house till stays open" });
      expect(carried.status).toBe(200);
      expect(carried.body.closeKind).toBe("OPERATIONAL_ROLLOVER");
      expect(carried.body.carriedOver).toEqual([{ code: "OPEN_CASHIER_SESSIONS", count: 1 }]);
      expect(carried.body.financialClose.status).toBe("NOT_PERFORMED");
      version = carried.body.version;
      await sleep(30);
      const after = await runWithRequestContext(ctx, () => recordGenericPayment(H.tenantId, { propertyId: P1, businessUnitId: "restaurant", amount: 50, method: "CASH" }));
      expect(after.cashierSessionId).toBe(open.body.id); // the same session continued across the rollover

      const next = (await status(a.cashier, P1)).body.currentBusinessDate;
      expect(next).not.toBe(startDate);

      // the session spans two business dates; each payment is on the date active at ITS timestamp
      const bd = await call(a.cashier, "GET", `/cashier-sessions/${open.body.id}/business-dates`, { property: P1 });
      expect(bd.status).toBe(200);
      expect(bd.body.spansMultipleBusinessDates).toBe(true);
      expect(bd.body.openedOnBusinessDate).toBe(startDate);
      const byDate = Object.fromEntries(bd.body.byBusinessDate.map((x: any) => [x.businessDate, x]));
      expect(byDate[startDate].cashCollected).toBe("200.00");
      expect(byDate[next].cashCollected).toBe("50.00");
      // cashier-session financial semantics are untouched: one expected-cash figure over the whole session
      const rec = await call(a.cashier, "GET", `/cashier-sessions/${open.body.id}/reconciliation`, { property: P1 });
      expect(rec.body.expectedCash).toBe("350.00");
      expect((await call(a.cashier, "POST", `/cashier-sessions/${open.body.id}/close`, { property: P1, body: { countedCash: "350", expectedVersion: 0 } })).status).toBe(200);
      // closing one's own session never advanced the property's day
      expect((await status(a.cashier, P1)).body.currentBusinessDate).toBe(next);

      // the session-level view is access-controlled like the session itself
      expect((await call(a.stranger, "GET", `/cashier-sessions/${open.body.id}/business-dates`)).status).toBe(404);
    });

    it("stale and duplicate close requests are refused; concurrent closers produce exactly one rollover", async () => {
      const cur = (await status(a.manager, P1)).body;
      const old = { expectedBusinessDate: startDate, expectedVersion: version - 1 };
      const stale = await close(a.manager, P1, old);
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBe("BUSINESS_DATE_STALE");
      expect(stale.body.details.currentBusinessDate).toBe(cur.currentBusinessDate);
      const same = { expectedBusinessDate: cur.currentBusinessDate, expectedVersion: cur.version };
      const [x, y] = await Promise.all([close(a.manager, P1, same), close(a.multi, P1, same)]);
      expect([x.status, y.status].sort()).toEqual([200, 409]);
      const after = (await status(a.manager, P1)).body;
      expect(after.version).toBe(cur.version + 1); // advanced ONCE
      expect(after.currentBusinessDate).toBe(new Date(Date.parse(cur.currentBusinessDate) + 86_400_000).toISOString().slice(0, 10));
      version = after.version;
      startDate = cur.currentBusinessDate;
    });

    it("a pending payment blocks too; the unreviewed-variance warning is shown but never blocks", async () => {
      const pending = await withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 75, method: "MPESA", status: "PENDING" } }));
      await withTenant(H.tenantId, (tx) =>
        tx.cashierSession.create({
          data: {
            tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", collectionPoint: "Old till", status: "CLOSED", openedByStaffId: a.cashier2.staffId, openedByUserId: a.cashier2.userId,
            openedAt: new Date(Date.now() - 3_600_000), closedAt: new Date(Date.now() - 1_800_000), closedByUserId: a.cashier2.userId, closeMode: "SELF",
            countedCash: 90, expectedCash: 100, cashVariance: -10, discrepancyStatus: "PENDING_REVIEW", closingSummary: {},
          },
        }),
      );
      const cur = (await status(a.manager, P1)).body;
      const rd = await call(a.manager, "GET", "/business-date/close-readiness", { property: P1 });
      const codes = Object.fromEntries(rd.body.checks.map((c: any) => [c.code, c.severity]));
      expect(codes.PENDING_PAYMENTS).toBe("BLOCKER");
      expect(codes.UNREVIEWED_CASH_DISCREPANCIES).toBe("WARNING");
      const blocked = await close(a.manager, P1, { expectedBusinessDate: cur.currentBusinessDate, expectedVersion: cur.version });
      expect(blocked.body.details.blockers.map((b: any) => b.code)).toEqual(["PENDING_PAYMENTS"]); // the warning is not a blocker
      await withTenant(H.tenantId, (tx) => tx.payment.update({ where: { id: pending.id }, data: { status: "FAILED" } }));
      const ok = await close(a.manager, P1, { expectedBusinessDate: cur.currentBusinessDate, expectedVersion: cur.version });
      expect(ok.status).toBe(200);
      expect(ok.body.carriedOver).toEqual([]);
      version = ok.body.version;
    });

    it("an interrupted close leaves nothing behind: the date, the version and the ledger are exactly as before", async () => {
      const cur = (await status(a.manager, P1)).body;
      const ledgerBefore = await withTenant(H.tenantId, (tx) => tx.businessDayClosure.count({ where: { propertyId: P1 } }));
      faultInjection.afterClosureInsert = async () => { throw new Error("simulated crash after the ledger row was written"); };
      const r = await close(a.manager, P1, { expectedBusinessDate: cur.currentBusinessDate, expectedVersion: cur.version });
      expect(r.status).toBe(500);
      faultInjection.afterClosureInsert = undefined;
      const after = (await status(a.manager, P1)).body;
      expect(after.currentBusinessDate).toBe(cur.currentBusinessDate);
      expect(after.version).toBe(cur.version);
      expect(await withTenant(H.tenantId, (tx) => tx.businessDayClosure.count({ where: { propertyId: P1 } }))).toBe(ledgerBefore);
      // and the very same request succeeds afterwards
      const ok = await close(a.manager, P1, { expectedBusinessDate: cur.currentBusinessDate, expectedVersion: cur.version });
      expect(ok.status).toBe(200);
      version = ok.body.version;
    });

    it("the ledger tells the truth: contiguous intervals, append-only, derived dates, nothing known before tracking", async () => {
      const hist = await call(a.cashier, "GET", "/business-date/history?limit=10", { property: P1 });
      expect(hist.status).toBe(200);
      const items = hist.body.items as any[];
      expect(items.length).toBeGreaterThanOrEqual(4);
      const asc = [...items].reverse();
      for (let i = 1; i < asc.length; i++) {
        expect(asc[i].startedAt).toBe(asc[i - 1].closedAt); // no gaps, no overlaps
        expect(asc[i].businessDate).toBe(asc[i - 1].nextBusinessDate); // strictly sequential, no skipped day
      }
      expect(items.every((i) => i.closeKind === "OPERATIONAL_ROLLOVER" && i.timezone === "Africa/Nairobi")).toBe(true);
      // derivation
      const mid = new Date((new Date(asc[1].startedAt).getTime() + new Date(asc[1].closedAt).getTime()) / 2);
      expect((await call(a.cashier, "GET", `/business-date/resolve?at=${mid.toISOString()}`, { property: P1 })).body.businessDate).toBe(asc[1].businessDate);
      const before = await call(a.cashier, "GET", `/business-date/resolve?at=${new Date(new Date(asc[0].startedAt).getTime() - 86_400_000).toISOString()}`, { property: P1 });
      expect(before.body.businessDate).toBeNull(); // history is never reinterpreted
      expect(before.body.reason).toBe("BEFORE_TRACKING");
      expect((await call(a.cashier, "GET", `/business-date/resolve?at=${new Date().toISOString()}`, { property: P1 })).body.businessDate).toBe((await status(a.cashier, P1)).body.currentBusinessDate);
      // database guards
      const st = (await status(a.manager, P1)).body;
      await expect(withTenant(H.tenantId, (tx) => tx.propertyBusinessDate.update({ where: { propertyId: P1 }, data: { currentBusinessDate: new Date(Date.parse(st.currentBusinessDate) + 2 * 86_400_000), version: { increment: 1 }, activeSince: new Date() } }))).rejects.toThrow(/exactly one day/);
      await expect(withTenant(H.tenantId, (tx) => tx.propertyBusinessDate.update({ where: { propertyId: P1 }, data: { currentBusinessDate: new Date(Date.parse(st.currentBusinessDate) - 86_400_000), version: { increment: 1 }, activeSince: new Date() } }))).rejects.toThrow(/exactly one day/);
      await expect(withTenant(H.tenantId, (tx) => tx.businessDayClosure.updateMany({ where: { propertyId: P1 }, data: { note: "tampered" } }))).rejects.toThrow(/append-only/);
      await expect(withTenant(H.tenantId, (tx) => tx.businessDayClosure.deleteMany({ where: { propertyId: P1 } }))).rejects.toThrow();
    });

    it("scope: the manager's authority is for THIS property; another branch and another organization are untouched", async () => {
      // multi-role login: operating-day authority exists only through the P1 assignment
      expect((await call(a.multi, "GET", "/business-date/close-readiness", { property: P1 })).status).toBe(200);
      expect((await call(a.multi, "GET", "/business-date/close-readiness", { property: P2 })).status).toBeGreaterThanOrEqual(400);
      // the P1 manager cannot configure P2
      expect((await call(a.manager, "PUT", "/business-date/timezone", { property: P2, body: { timezone: "Africa/Nairobi" } })).status).toBeGreaterThanOrEqual(400);
      expect((await status(a.owner, P2)).body.state).toBe("TIMEZONE_NOT_CONFIGURED"); // untouched, still not assumed
      expect((await call(a.stranger, "POST", "/business-date/close", { body: { expectedBusinessDate: "2026-01-01", expectedVersion: 0 } })).status).toBeGreaterThanOrEqual(400);
    });
  });

  // ------------------------------------------------------------------ standalone Business Unit
  it("a Restaurant-only organization runs the whole lifecycle without Accommodation", async () => {
    const p = R.propertyIds[0];
    expect((await call(a.rManager, "PUT", "/business-date/timezone", { property: p, body: { timezone: "Europe/London" } })).status).toBe(200);
    const init = await call(a.rManager, "POST", "/business-date/initialize", { property: p, body: {} });
    expect(init.status).toBe(201);
    expect((await call(a.rCashier, "GET", "/business-date", { property: p })).body.state).toBe("ACTIVE");
    const done = await call(a.rManager, "POST", "/business-date/close", { property: p, body: { expectedBusinessDate: init.body.currentBusinessDate, expectedVersion: init.body.version } });
    expect(done.status).toBe(200);
    expect(done.body.currentBusinessDate).not.toBe(init.body.currentBusinessDate);
    expect((await call(a.rCashier, "POST", "/business-date/close", { property: p, body: { expectedBusinessDate: done.body.currentBusinessDate, expectedVersion: done.body.version } })).status).toBe(403);
  });
});
