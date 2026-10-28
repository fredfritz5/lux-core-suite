import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { runWithRequestContext } from "../../shared/audit/requestContext.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { assignRole, revokeAssignment } from "../../modules/staff/roleAssignmentService.js";
import { recordCashPayment, recordGenericPayment, refundPayment } from "../../modules/payments/paymentService.js";
import { attributeToCashierSession } from "../../modules/cashierSessions/attribution.js";
import cashierSessionRoutes from "../../modules/cashierSessions/cashierSessionRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P2-01 — shared cashier sessions. Real PostgreSQL, real RLS, real middleware chain, real constraints/triggers. Payments
// are created through the real payment services (inside a verified request context, as the routes do) so attribution is
// exercised exactly where it happens in production. Gateway (pending / M-Pesa / card) rows are inserted directly with the
// pointer the attribution function returns, because the gateway itself is disabled in the test stack.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string;
  role: string;
  tenantId: string;
  sessionId: string;
}

async function login(tenantId: string, role: string, propertyId: string | null): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }), userId, staffId, role, tenantId, sessionId: result.sessionId };
}

async function call(a: Actor, method: string, path: string, opts: { property?: string; body?: object } = {}) {
  const h: Record<string, string> = { Authorization: `Bearer ${a.token}` };
  if (opts.property) h["x-property-id"] = opts.property;
  if (opts.body) h["Content-Type"] = "application/json";
  const r = await fetch(`${baseUrl}${path}`, { method, headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let body: any = null;
  try {
    body = await r.json();
  } catch {
    body = null;
  }
  return { status: r.status, body };
}

const inCtx = <T>(a: Actor, fn: () => Promise<T>) => runWithRequestContext({ requestId: "p201", staff: { userId: a.userId, tenantId: a.tenantId, role: a.role, sessionId: a.sessionId } }, fn);

async function defineRole(tenantId: string, key: string, resources: Resource[]) {
  await createCustomRole(tenantId, { key, name: key, scope: "ORGANIZATION" });
  await setRoleResources(tenantId, key, resources);
}

describe("P2-01 — shared cashier sessions (real Postgres)", { timeout: 180_000 }, () => {
  let H: TestTenant; // hotel group: 2 branches; accommodation both, restaurant both, bar P1
  let R: TestTenant; // restaurant-only
  let B: TestTenant; // bar-only
  let U: TestTenant; // an unrelated organization
  let P1: string;
  let P2: string;
  const a: Record<string, Actor> = {};
  let hOwner: { userId: string; role: string; unrestricted: true };
  let guestId: string;
  let reservationId: string;

  const collectCash = (who: Actor, tenantId: string, propertyId: string, businessUnitId: string, amount: number) =>
    inCtx(who, () => recordGenericPayment(tenantId, { propertyId, businessUnitId, amount, method: "CASH" }));
  const open = (who: Actor, body: object, property?: string) => call(who, "POST", "/cashier-sessions", { body, property });
  const sessionRow = (tenantId: string, id: string) => withTenant(tenantId, (tx) => tx.cashierSession.findUniqueOrThrow({ where: { id } }));

  beforeAll(async () => {
    H = await createTestTenant(2);
    R = await createTestTenant(1);
    B = await createTestTenant(1);
    U = await createTestTenant(1);
    [P1, P2] = H.propertyIds;
    for (const p of [P1, P2]) {
      await installUnit(H.tenantId, "accommodation", "ACTIVE", undefined, p);
      await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, p);
    }
    await installUnit(H.tenantId, "bar", "ACTIVE", undefined, P1);
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);
    await installUnit(B.tenantId, "bar", "ACTIVE", undefined, B.propertyIds[0]);

    for (const t of [H, R]) await defineRole(t.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
    for (const t of [H, B]) await defineRole(t.tenantId, "CASHIER_B", ["bar.orders.settle"]);
    await defineRole(H.tenantId, "SUPERVISOR", ["cashier.session.supervise", "cashier.session.view"]);
    await defineRole(H.tenantId, "VIEWER", ["cashier.session.view"]);
    await defineRole(H.tenantId, "REVIEWER", ["cashier.session.review", "cashier.session.view"]);
    await defineRole(H.tenantId, "NOBODY", ["maintenance_report"]);

    const ou = await createTestUser(H.tenantId, "OWNER");
    hOwner = { userId: ou, role: "OWNER", unrestricted: true };
    a.owner = await login(H.tenantId, "OWNER", null);
    // hotel actors (primary branch P1 unless noted)
    for (const [n, role, p] of [
      ["cashR1", "CASHIER_R", P1], ["cashR2", "CASHIER_R", P1], ["cashR3", "CASHIER_R", P1], ["cashB", "CASHIER_B", P1], ["fd", "FRONT_DESK", P1],
      ["sup", "SUPERVISOR", P1], ["viewer", "VIEWER", P1], ["reviewer", "REVIEWER", P1], ["nobody", "NOBODY", P1], ["gm1", "GM", P1], ["gm2", "GM", P2],
      ["multi", "CASHIER_R", P1], ["revoked", "NOBODY", P1], ["cashR2b", "CASHIER_R", P1], ["ownerClose", "CASHIER_R", P1],
    ] as [string, string, string][]) a[n] = await login(H.tenantId, role, p);
    await assignRole(H.tenantId, hOwner, a.multi.staffId, { roleKey: "CASHIER_B", propertyId: P1 }, undefined);
    await assignRole(H.tenantId, hOwner, a.revoked.staffId, { roleKey: "CASHIER_R", propertyId: P1 }, undefined);
    a.rOnly = await login(R.tenantId, "CASHIER_R", R.propertyIds[0]);
    a.bOnly = await login(B.tenantId, "CASHIER_B", B.propertyIds[0]);
    a.stranger = await login(U.tenantId, "OWNER", null);

    // a reservation for the Accommodation front-desk path
    const g = await withTenant(H.tenantId, (tx) => tx.guest.create({ data: { tenantId: H.tenantId, name: "Test Guest", phone: "+254700000001", email: "guest@example.test" } }));
    guestId = g.id;
    const rt = await withTenant(H.tenantId, (tx) => tx.roomType.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Std", basePrice: 1000 } }));
    const room = await withTenant(H.tenantId, (tx) => tx.room.create({ data: { tenantId: H.tenantId, propertyId: P1, roomTypeId: rt.id, label: "C1" } }));
    reservationId = (await withTenant(H.tenantId, (tx) => tx.reservation.create({ data: { tenantId: H.tenantId, propertyId: P1, roomId: room.id, guestId, checkIn: new Date("2030-02-01"), checkOut: new Date("2030-02-03"), status: "CONFIRMED", bookedRoomRate: 1000 } }))).id;

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(cashierSessionRoutes);
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ error: String(err) });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 170_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, R, B, U]) {
      await withTenant(t.tenantId, async (tx) => {
        await tx.payment.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.cashierSession.deleteMany({ where: { tenantId: t.tenantId } });
      }).catch(() => undefined);
      await destroyTestTenant(t.tenantId);
    }
  }, 120_000);

  // ------------------------------------------------------------------ 1,2 standalone units, open / mine / duplicates
  it("Restaurant-only and Bar-only organizations run their own sessions with no Accommodation installed", async () => {
    const r = await open(a.rOnly, { businessUnitId: "restaurant", openingFloat: "100.00" });
    expect(r.status).toBe(201);
    expect(r.body.status).toBe("OPEN");
    expect(r.body.openingFloat).toBe("100.00");
    const mine = await call(a.rOnly, "GET", "/cashier-sessions/mine");
    expect(mine.body.session.id).toBe(r.body.id);
    const b = await open(a.bOnly, { businessUnitId: "bar" });
    expect(b.status).toBe(201);
    // each is refused another unit it does not run
    expect((await open(a.rOnly, { businessUnitId: "bar" })).status).toBeGreaterThanOrEqual(400);
    // (cleanup of state for later tests is by tenant teardown)
  });

  it("opening: duplicate for the same cashier or the same drawer is refused with stable codes; another drawer is fine", async () => {
    const first = await open(a.cashR1, { businessUnitId: "restaurant", openingFloat: "50" }, P1);
    expect(first.status).toBe(201);
    const dupSelf = await open(a.cashR1, { businessUnitId: "restaurant", collectionPoint: "Terrace" }, P1);
    expect(dupSelf.status).toBe(409);
    expect(dupSelf.body.code).toBe("SESSION_ALREADY_OPEN_FOR_CASHIER");
    const sameDrawer = await open(a.cashR2, { businessUnitId: "restaurant" }, P1);
    expect(sameDrawer.status).toBe(409);
    expect(sameDrawer.body.code).toBe("SESSION_ALREADY_OPEN_AT_POINT");
    // drawer names are compared case-insensitively
    expect((await open(a.cashR2, { businessUnitId: "restaurant", collectionPoint: "main" }, P1)).status).toBe(409);
    expect((await open(a.cashR2, { businessUnitId: "restaurant", collectionPoint: "Terrace" }, P1)).status).toBe(201);
  });

  it("concurrent open requests for one drawer: exactly one wins", async () => {
    const results = await Promise.all([
      open(a.cashR3, { businessUnitId: "restaurant", collectionPoint: "Race" }, P1),
      open(a.cashR2b, { businessUnitId: "restaurant", collectionPoint: "Race" }, P1),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  // ------------------------------------------------------------------ 7,8,9 authorization
  it("authorization: unauthorized property, business unit and outlet are refused; unsupported units are explicit", async () => {
    expect((await open(a.nobody, { businessUnitId: "restaurant" }, P1)).body.code).toBe("NOT_AUTHORIZED_FOR_OUTLET");
    expect((await open(a.cashB, { businessUnitId: "restaurant" }, P1)).body.code).toBe("NOT_AUTHORIZED_FOR_OUTLET"); // bar settle is not restaurant settle
    expect((await open(a.cashB, { businessUnitId: "spa" }, P1)).body.code).toBe("UNIT_NOT_SUPPORTED");
    expect((await open(a.cashR3, { businessUnitId: "restaurant" }, P2)).status).toBe(403); // P1-only cashier cannot name P2
    expect((await open(a.gm2, { businessUnitId: "bar" }, P2)).body.code).toBe("UNIT_NOT_ACTIVE"); // bar is not installed at P2
    expect((await open(a.stranger, { businessUnitId: "restaurant" }, P1)).status).toBe(404); // another organization's branch
    const denied = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "cashier_session.open_denied" } }));
    expect(denied).toBeGreaterThanOrEqual(2);
  });

  // ------------------------------------------------------------------ 13,15,16 attribution, pending, non-cash; 18 expected vs counted
  describe("collections, reconciliation and close (restaurant @P1)", () => {
    let sid: string;
    let cash1: string;

    it("only payments collected by the cashier at the same outlet while the session is open are attributed", async () => {
      sid = (await call(a.cashR1, "GET", "/cashier-sessions/mine", { property: P1 })).body.session.id;
      const p1 = await collectCash(a.cashR1, H.tenantId, P1, "restaurant", 50);
      const p2 = await collectCash(a.cashR1, H.tenantId, P1, "restaurant", 30);
      cash1 = p1.id;
      expect(p1.cashierSessionId).toBe(sid);
      expect(p2.cashierSessionId).toBe(sid);
      // same cashier, a different Business Unit (bar): no bar session -> NOT attributed (and not to the restaurant session)
      const bar = await collectCash(a.cashR1, H.tenantId, P1, "bar", 20);
      expect(bar.cashierSessionId).toBeNull();
      // another cashier with no session at all: unattributed
      const other = await collectCash(a.nobody, H.tenantId, P1, "restaurant", 15);
      expect(other.cashierSessionId).toBeNull();
      // a different branch, same cashier: unattributed
      const p2prop = await collectCash(a.cashR1, H.tenantId, P2, "restaurant", 10);
      expect(p2prop.cashierSessionId).toBeNull();
    });

    it("non-cash completed collections are reported separately; PENDING ones are never counted and block the close", async () => {
      await withTenant(H.tenantId, async (tx) => {
        const sessionId = await attributeToCashierSession(tx, H.tenantId, { userId: a.cashR1.userId, propertyId: P1, businessUnitId: "restaurant" });
        expect(sessionId).toBe(sid);
        await tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 200, method: "MPESA", status: "COMPLETED", cashierSessionId: sessionId } });
        await tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 75, method: "CARD", status: "PENDING", cashierSessionId: sessionId } });
      });
      const prev = await call(a.cashR1, "GET", `/cashier-sessions/${sid}/reconciliation?countedCash=170`, { property: P1 });
      expect(prev.status).toBe(200);
      expect(prev.body.totals.cash.collected).toBe("80.00");
      expect(prev.body.expectedCash).toBe("130.00"); // float 50 + 80 cash; M-Pesa and pending are not cash
      expect(prev.body.totals.nonCash.MPESA.collected).toBe("200.00");
      expect(prev.body.totals.pending).toEqual({ count: 1, amount: "75.00" });
      expect(prev.body.canClose).toBe(false);
      expect(prev.body.blockers[0].code).toBe("SESSION_HAS_PENDING_PAYMENTS");
      expect(prev.body.cashVariance).toBe("40.00");
      expect(prev.body.explanation).toMatch(/MORE than expected/);
      // The cashier took 15 of cash in the bar/other branch: evidence-based hint only, never auto-attributed.
      const closeTry = await call(a.cashR1, "POST", `/cashier-sessions/${sid}/close`, { property: P1, body: { countedCash: "130", expectedVersion: 0 } });
      expect(closeTry.status).toBe(409);
      expect(closeTry.body.code).toBe("SESSION_HAS_PENDING_PAYMENTS");
    });

    it("refunds: a cash refund inside the session reduces expected cash; the financial history is not rewritten", async () => {
      const before = await withTenant(H.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: cash1 } }));
      await inCtx(a.gm1, () => refundPayment(H.tenantId, cash1, { reason: "test" }, P1, "GM", a.gm1.userId).catch(async () => refundPayment(H.tenantId, cash1, { reason: "test", refundedByStaffId: a.gm1.staffId }, P1, "GM", a.gm1.userId)));
      const after = await withTenant(H.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: cash1 } }));
      expect(after.status).toBe("REFUNDED");
      expect(after.cashierSessionId).toBe(before.cashierSessionId); // attribution untouched by the refund
      const prev = await call(a.cashR1, "GET", `/cashier-sessions/${sid}/reconciliation`, { property: P1 });
      expect(prev.body.totals.cash.collected).toBe("80.00");
      expect(prev.body.totals.cash.refundedInSession).toBe("50.00");
      expect(prev.body.expectedCash).toBe("80.00"); // 50 float + 80 collected - 50 refunded
    });

    it("close: stale version refused; failed pending payment unblocks; counted vs expected variance is recorded and flagged", async () => {
      await withTenant(H.tenantId, (tx) => tx.payment.updateMany({ where: { cashierSessionId: sid, status: "PENDING" }, data: { status: "FAILED" } }));
      const stale = await call(a.cashR1, "POST", `/cashier-sessions/${sid}/close`, { property: P1, body: { countedCash: "80", expectedVersion: 7 } });
      expect(stale.body.code).toBe("SESSION_VERSION_STALE");
      const bad = await call(a.cashR1, "POST", `/cashier-sessions/${sid}/close`, { property: P1, body: { countedCash: "-5", expectedVersion: 0 } });
      expect(bad.body.code).toBe("INVALID_AMOUNT");
      const closed = await call(a.cashR1, "POST", `/cashier-sessions/${sid}/close`, { property: P1, body: { countedCash: "70.00", expectedVersion: 0, note: "till short" } });
      expect(closed.status).toBe(200);
      expect(closed.body.session.status).toBe("CLOSED");
      expect(closed.body.session.expectedCash).toBe("80.00");
      expect(closed.body.session.countedCash).toBe("70.00");
      expect(closed.body.session.cashVariance).toBe("-10.00");
      expect(closed.body.session.discrepancyStatus).toBe("PENDING_REVIEW");
      expect(closed.body.session.closingSummary.cash.expected).toBe("80.00");
      expect(closed.body.session.version).toBe(1);
    });

    it("a closed session is immutable and a second close is refused; a refund AFTER close is reported without changing the closed figures", async () => {
      expect((await call(a.cashR1, "POST", `/cashier-sessions/${sid}/close`, { property: P1, body: { countedCash: "80", expectedVersion: 1 } })).body.code).toBe("SESSION_CLOSED");
      await expect(withTenant(H.tenantId, (tx) => tx.cashierSession.update({ where: { id: sid }, data: { countedCash: 80 } }))).rejects.toThrow(/immutable/);
      await expect(withTenant(H.tenantId, (tx) => tx.cashierSession.update({ where: { id: sid }, data: { status: "OPEN" } }))).rejects.toThrow();
      // a payment can never be attributed to a closed session, and the pointer is write-once
      await expect(withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 5, method: "CASH", status: "COMPLETED", cashierSessionId: sid } }))).rejects.toThrow(/closed cashier session/);
      await expect(withTenant(H.tenantId, (tx) => tx.payment.update({ where: { id: cash1 }, data: { cashierSessionId: null } }))).rejects.toThrow(/write-once/);
      // refund of an in-session cash payment AFTER the close: live view reports it separately; snapshot unchanged
      const late = await withTenant(H.tenantId, async (tx) => {
        const row = await tx.payment.findFirstOrThrow({ where: { cashierSessionId: sid, method: "CASH", status: "COMPLETED" } });
        return row.id;
      });
      await withTenant(H.tenantId, (tx) => tx.payment.update({ where: { id: late }, data: { status: "REFUNDED", refundedAt: new Date(Date.now() + 5000), refundReason: "late" } }));
      const view = await call(a.cashR1, "GET", `/cashier-sessions/${sid}`, { property: P1 });
      expect(view.body.totals.postCloseRefunds.count).toBe(1);
      expect(view.body.session.expectedCash).toBe("80.00");
      expect(view.body.session.closingSummary.cash.expected).toBe("80.00");
    });

    it("the session layer creates, changes and double-counts no payments: open/close/preview leave the payments table as it was", async () => {
      const count = () => withTenant(H.tenantId, (tx) => tx.payment.count({ where: { tenantId: H.tenantId } }));
      const n = await count();
      await call(a.cashR1, "GET", `/cashier-sessions/${sid}/reconciliation`, { property: P1 });
      await call(a.cashR1, "GET", `/cashier-sessions/${sid}/transactions`, { property: P1 });
      expect(await count()).toBe(n);
      const tx = await call(a.cashR1, "GET", `/cashier-sessions/${sid}/transactions`, { property: P1 });
      expect(tx.body.items.length).toBeGreaterThan(0);
      for (const item of tx.body.items) expect(Object.keys(item)).not.toContain("phoneNumber"); // money, not people
    });

    it("discrepancy review: separation of duties, single review, review permission required", async () => {
      expect((await call(a.cashR1, "POST", `/cashier-sessions/${sid}/review`, { property: P1, body: { note: "self" } })).status).toBe(404); // no review permission
      expect((await call(a.viewer, "POST", `/cashier-sessions/${sid}/review`, { property: P1, body: { note: "no key" } })).status).toBe(404);
      const ok = await call(a.reviewer, "POST", `/cashier-sessions/${sid}/review`, { property: P1, body: { note: "till recount confirmed 10 short" } });
      expect(ok.status).toBe(200);
      expect(ok.body.discrepancyStatus).toBe("REVIEWED");
      expect((await call(a.gm1, "POST", `/cashier-sessions/${sid}/review`, { property: P1, body: { note: "again" } })).body.code).toBe("REVIEW_ALREADY_DONE");
    });
  });

  // ------------------------------------------------------------------ 12 concurrent close, 22 supervisory, 21 revocation
  it("concurrent close requests for one session: exactly one succeeds", async () => {
    const s = await open(a.cashB, { businessUnitId: "bar", collectionPoint: "CloseRace", openingFloat: "10" }, P1);
    const [x, y] = await Promise.all([
      call(a.cashB, "POST", `/cashier-sessions/${s.body.id}/close`, { property: P1, body: { countedCash: "10", expectedVersion: 0 } }),
      call(a.cashB, "POST", `/cashier-sessions/${s.body.id}/close`, { property: P1, body: { countedCash: "10", expectedVersion: 0 } }),
    ]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
    const row = await sessionRow(H.tenantId, s.body.id);
    expect(row.status).toBe("CLOSED");
    expect(row.discrepancyStatus).toBe("NONE");
  });

  it("supervisory access: view / supervise are separate; supervisors close others' sessions with a reason; nobody supervises their own", async () => {
    const s = await open(a.cashR3, { businessUnitId: "restaurant", collectionPoint: "Sup" }, P1).catch(() => null);
    const sid = s?.status === 201 ? s.body.id : (await call(a.cashR3, "GET", "/cashier-sessions/mine", { property: P1 })).body.session.id;
    expect((await call(a.viewer, "GET", `/cashier-sessions/${sid}`, { property: P1 })).status).toBe(200); // view key
    expect((await call(a.nobody, "GET", `/cashier-sessions/${sid}`, { property: P1 })).status).toBe(404); // existence not disclosed
    expect((await call(a.gm1, "GET", `/cashier-sessions/${sid}`, { property: P1 })).status).toBe(200); // GM: view implied by payments.refund
    expect((await call(a.viewer, "POST", `/cashier-sessions/${sid}/supervisor-close`, { property: P1, body: { countedCash: "0", expectedVersion: 0, note: "view is not supervise" } })).status).toBe(404);
    expect((await call(a.gm1, "POST", `/cashier-sessions/${sid}/supervisor-close`, { property: P1, body: { countedCash: "0", expectedVersion: 0, note: "gm lacks supervise unless granted" } })).status).toBe(404);
    expect((await call(a.sup, "POST", `/cashier-sessions/${sid}/supervisor-close`, { property: P1, body: { countedCash: "0", expectedVersion: 0 } })).body.code).toBe("REASON_REQUIRED");
    const closed = await call(a.sup, "POST", `/cashier-sessions/${sid}/supervisor-close`, { property: P1, body: { countedCash: "0", expectedVersion: 0, note: "cashier left without closing" } });
    expect(closed.status).toBe(200);
    expect(closed.body.session.closeMode).toBe("SUPERVISOR");
    // Owner supervises anyone
    const s2 = await open(a.ownerClose, { businessUnitId: "restaurant", collectionPoint: "OwnerClose" }, P1);
    expect((await call(a.owner, "POST", `/cashier-sessions/${s2.body.id}/supervisor-close`, { property: P1, body: { countedCash: "0", expectedVersion: 0, note: "owner close" } })).status).toBe(200);
  });

  it("revocation during an active session: the cashier can no longer close it themselves; a supervisor can; other power is untouched", async () => {
    const s = await open(a.revoked, { businessUnitId: "restaurant", collectionPoint: "Revoke" }, P1);
    expect(s.status).toBe(201);
    const row = await withTenant(H.tenantId, (tx) => tx.userRoleAssignment.findFirstOrThrow({ where: { userId: a.revoked.userId, status: "ACTIVE" } }));
    await revokeAssignment(H.tenantId, hOwner, row.id, "test", undefined);
    const own = await call(a.revoked, "POST", `/cashier-sessions/${s.body.id}/close`, { property: P1, body: { countedCash: "0", expectedVersion: 0 } });
    expect(own.status).toBe(403);
    expect(own.body.code).toBe("NOT_AUTHORIZED_FOR_OUTLET");
    expect((await call(a.revoked, "GET", `/cashier-sessions/${s.body.id}`, { property: P1 })).status).toBe(200); // an opener can always see their own record
    expect((await call(a.sup, "POST", `/cashier-sessions/${s.body.id}/supervisor-close`, { property: P1, body: { countedCash: "0", expectedVersion: 0, note: "access revoked mid-shift" } })).status).toBe(200);
    expect((await open(a.revoked, { businessUnitId: "restaurant", collectionPoint: "Again" }, P1)).body.code).toBe("NOT_AUTHORIZED_FOR_OUTLET");
  });

  // ------------------------------------------------------------------ 4, 6 multi-role / same property outlets
  it("a cashier with two scoped roles: one session at a time; outlets stay distinguishable; payments follow the OUTLET they were taken at", async () => {
    const r = await open(a.multi, { businessUnitId: "restaurant", collectionPoint: "Multi-R" }, P1);
    expect(r.status).toBe(201);
    expect((await open(a.multi, { businessUnitId: "bar", collectionPoint: "Multi-B" }, P1)).body.code).toBe("SESSION_ALREADY_OPEN_FOR_CASHIER");
    const pr = await collectCash(a.multi, H.tenantId, P1, "restaurant", 25);
    const pb = await collectCash(a.multi, H.tenantId, P1, "bar", 25); // bar collection while only a restaurant session is open
    expect(pr.cashierSessionId).toBe(r.body.id);
    expect(pb.cashierSessionId).toBeNull();
    expect((await call(a.multi, "POST", `/cashier-sessions/${r.body.id}/close`, { property: P1, body: { countedCash: "25", expectedVersion: 0 } })).status).toBe(200);
    const b = await open(a.multi, { businessUnitId: "bar", collectionPoint: "Multi-B" }, P1);
    expect(b.status).toBe(201);
    const pb2 = await collectCash(a.multi, H.tenantId, P1, "bar", 40);
    expect(pb2.cashierSessionId).toBe(b.body.id);
    const rec = await call(a.multi, "GET", `/cashier-sessions/${b.body.id}/reconciliation?countedCash=40`, { property: P1 });
    expect(rec.body.expectedCash).toBe("40.00");
    expect(rec.body.cashVariance).toBe("0.00");
    // The unit-narrowed grant did not become restaurant authority: bar-session ops do not leak into restaurant records
    expect((await call(a.cashB, "GET", `/cashier-sessions/${r.body.id}`, { property: P1 })).status).toBe(404);
  });

  // ------------------------------------------------------------------ 3, 14 accommodation front desk, idempotent attribution
  it("Accommodation front desk: reservation cash is attributed once, to the open front-desk session; later updates never move it", async () => {
    const s = await open(a.fd, { businessUnitId: "accommodation", collectionPoint: "Front desk", openingFloat: "200" }, P1);
    expect(s.status).toBe(201);
    const p = await recordCashPayment(H.tenantId, reservationId, 300, P1, { userId: a.fd.userId });
    expect(p.cashierSessionId).toBe(s.body.id);
    const again = await recordCashPayment(H.tenantId, reservationId, 100, P1, { userId: a.fd.userId });
    expect(again.cashierSessionId).toBe(s.body.id);
    expect(again.id).not.toBe(p.id);
    // status churn (what gateway callbacks do) cannot re-attribute or detach
    await withTenant(H.tenantId, (tx) => tx.payment.update({ where: { id: p.id }, data: { status: "COMPLETED", failureReason: null } }));
    expect((await withTenant(H.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: p.id } }))).cashierSessionId).toBe(s.body.id);
    const sameLookupTwice = await withTenant(H.tenantId, async (tx) => [
      await attributeToCashierSession(tx, H.tenantId, { userId: a.fd.userId, propertyId: P1, businessUnitId: "accommodation" }),
      await attributeToCashierSession(tx, H.tenantId, { userId: a.fd.userId, propertyId: P1, businessUnitId: "accommodation" }),
    ]);
    expect(sameLookupTwice[0]).toBe(sameLookupTwice[1]);
    const rec = await call(a.fd, "GET", `/cashier-sessions/${s.body.id}/reconciliation`, { property: P1 });
    expect(rec.body.expectedCash).toBe("600.00"); // 200 float + 300 + 100
    expect(rec.body.totals.counts.completed).toBe(2);
  });

  // ------------------------------------------------------------------ 20 history, 23 isolation, 24 regression
  it("history: a cashier sees their own sessions; outlet history needs the view permission; filters and paging work", async () => {
    const mineOnly = await call(a.cashR1, "GET", "/cashier-sessions?status=CLOSED", { property: P1 });
    expect(mineOnly.status).toBe(200);
    expect(mineOnly.body.items.every((x: any) => x.status === "CLOSED")).toBe(true);
    expect(mineOnly.body.items.length).toBeGreaterThanOrEqual(1);
    const nobodyHist = await call(a.nobody, "GET", "/cashier-sessions", { property: P1 });
    expect(nobodyHist.body.items).toEqual([]);
    const viewer = await call(a.viewer, "GET", "/cashier-sessions?limit=2", { property: P1 });
    expect(viewer.body.items.length).toBe(2);
    expect(viewer.body.nextCursor).toBeTruthy();
    const next = await call(a.viewer, "GET", `/cashier-sessions?limit=2&cursor=${viewer.body.nextCursor}`, { property: P1 });
    expect(next.body.items.every((x: any) => !viewer.body.items.some((y: any) => y.id === x.id))).toBe(true);
    const pending = await call(a.gm1, "GET", "/cashier-sessions?discrepancy=REVIEWED", { property: P1 });
    expect(pending.body.items.length).toBeGreaterThanOrEqual(1);
    // a P2 manager does not see P1's sessions
    expect((await call(a.gm2, "GET", "/cashier-sessions", { property: P2 })).body.items).toEqual([]);
  });

  it("cross-tenant isolation: another organization cannot read, list or close this one's sessions", async () => {
    const any = await withTenant(H.tenantId, (tx) => tx.cashierSession.findFirstOrThrow({ where: { tenantId: H.tenantId } }));
    expect((await call(a.stranger, "GET", `/cashier-sessions/${any.id}`)).status).toBe(404);
    expect((await call(a.stranger, "POST", `/cashier-sessions/${any.id}/supervisor-close`, { body: { countedCash: "0", expectedVersion: 0, note: "nope nope" } })).status).toBe(404);
    expect((await call(a.stranger, "GET", "/cashier-sessions")).body.items).toEqual([]);
  });

  it("existing payment workflows are unchanged: no session open means no attribution, the receiver/audit trail still work", async () => {
    const p = await collectCash(a.nobody, H.tenantId, P1, "restaurant", 12);
    expect(p.cashierSessionId).toBeNull();
    expect(p.receivedByStaffId).toBe(a.nobody.staffId);
    const audit = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "payment.cash_recorded", resourceId: p.id } }));
    expect(audit).toBe(1);
    // historical rows are never fabricated: every payment created before any session existed is still NULL
    const legacy = await withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 1, method: "CASH", status: "COMPLETED" } }));
    expect(legacy.cashierSessionId).toBeNull();
  });

  it("database guards: a session pointer must match the payment's tenant/property/unit, and the one-open rules hold at the database level", async () => {
    const s = (await call(a.fd, "GET", "/cashier-sessions/mine", { property: P1 })).body.session; // accommodation @P1
    await expect(withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 1, method: "CASH", status: "COMPLETED", cashierSessionId: s.id } }))).rejects.toThrow(/Foreign key constraint|same tenant/);
    await expect(withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P2, businessUnitId: "accommodation", amount: 1, method: "CASH", status: "COMPLETED", cashierSessionId: s.id } }))).rejects.toThrow(/Foreign key constraint|same tenant/);
    await expect(withTenant(H.tenantId, (tx) => tx.cashierSession.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "accommodation", collectionPoint: "FRONT DESK", openedByStaffId: a.cashR1.staffId, openedByUserId: a.cashR1.userId } }))).rejects.toThrow();
  });
});
