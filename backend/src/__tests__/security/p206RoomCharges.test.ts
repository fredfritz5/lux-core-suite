import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { errorHandler } from "../../shared/http/errorHandler.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { createKitchenOrder, voidKitchenOrder } from "../../modules/kitchen/kitchenService.js";
import { checkOutReservation } from "../../modules/reservations/reservationService.js";
import { getReservationFolio } from "../../modules/reservations/folioService.js";
import { recordGenericPayment } from "../../modules/payments/paymentService.js";
import { runWithRequestContext } from "../../shared/audit/requestContext.js";
import roomChargeRoutes from "../../modules/roomCharges/roomChargeRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P2-06 shared charge-to-room on real PostgreSQL: eligibility (property, stay, status), authorization per source unit,
// idempotency/concurrency, the checkout race, reversal, and "a room charge is a folio receivable - never a collection".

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
async function call(a: Actor, method: string, path: string, opts: { property?: string; body?: object } = {}) {
  const h: Record<string, string> = { Authorization: `Bearer ${a.token}` };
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
let keySeq = 0;
const key = () => `idem-${Date.now()}-${++keySeq}-${Math.random().toString(36).slice(2, 8)}`;

describe("P2-06 shared charge-to-room (real Postgres)", { timeout: 300_000 }, () => {
  let H: TestTenant; // hotel: P1 (accommodation, restaurant, bar, coffee shop) + P2 (accommodation, restaurant)
  let R: TestTenant; // restaurant only
  let U: TestTenant;
  let P1: string;
  let P2: string;
  const a: Record<string, Actor> = {};
  const owner = { userId: "", role: "OWNER", unrestricted: true as const };
  let guestId: string;

  const room = async (t: TestTenant, propertyId: string, label: string) => {
    const rt = await withTenant(t.tenantId, (tx) => tx.roomType.create({ data: { tenantId: t.tenantId, propertyId, name: `RT ${label}`, basePrice: 1000 } }));
    return withTenant(t.tenantId, (tx) => tx.room.create({ data: { tenantId: t.tenantId, propertyId, roomTypeId: rt.id, label, status: "OCCUPIED" } }));
  };
  const stay = async (propertyId: string, label: string, status: "CHECKED_IN" | "CONFIRMED" | "CHECKED_OUT" = "CHECKED_IN") => {
    const r = await room(H, propertyId, label);
    const res = await withTenant(H.tenantId, (tx) => tx.reservation.create({ data: { tenantId: H.tenantId, propertyId, roomId: r.id, guestId, checkIn: new Date("2030-03-01"), checkOut: new Date("2030-03-03"), status, bookedRoomRate: 1000 } }));
    return { room: r, res };
  };
  const kitchen = (propertyId: string, lines: [number, number][] = [[2, 450]], status = "DELIVERED") =>
    withTenant(H.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: H.tenantId, propertyId, guestName: "Table", status: status as any, items: { create: lines.map(([quantity, unitPrice]) => ({ tenantId: H.tenantId, quantity, unitPrice, comboName: "Item" })) } } }));
  const bar = (propertyId: string, lines: [number, number][] = [[3, 300]], status = "SERVED") =>
    withTenant(H.tenantId, (tx) => tx.barOrder.create({ data: { tenantId: H.tenantId, propertyId, status: status as any, items: { create: lines.map(([quantity, unitPrice]) => ({ tenantId: H.tenantId, quantity, unitPrice, comboName: "Drink" })) } } }));
  const charge = (who: Actor, sourceType: string, sourceId: string, target: { reservationId?: string; roomId?: string }, extra: { idempotencyKey?: string; property?: string } = {}) =>
    call(who, "POST", "/room-charges", { property: extra.property ?? P1, body: { sourceType, sourceId, ...target, idempotencyKey: extra.idempotencyKey ?? key() } });
  const folioTotal = async (reservationId: string) => (await getReservationFolio(H.tenantId, reservationId)).totalCharges;

  beforeAll(async () => {
    H = await createTestTenant(2);
    R = await createTestTenant(1);
    U = await createTestTenant(1);
    [P1, P2] = H.propertyIds;
    for (const p of [P1, P2]) {
      await installUnit(H.tenantId, "accommodation", "ACTIVE", undefined, p);
      await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, p);
    }
    await installUnit(H.tenantId, "bar", "ACTIVE", undefined, P1);
    await installUnit(H.tenantId, "coffee_shop", "ACTIVE", undefined, P1);
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);
    for (const t of [H, R]) await defineRole(t.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
    await defineRole(H.tenantId, "CASHIER_B", ["bar.orders.settle"]);
    await defineRole(H.tenantId, "TAKER", ["restaurant.orders.take"]);
    await defineRole(H.tenantId, "SUPERVISOR_R", ["restaurant.orders.settle", "restaurant.pos.void"]);
    await defineRole(H.tenantId, "GRANTED", ["roomCharge.post"]);
    owner.userId = await createTestUser(H.tenantId, "OWNER");
    a.cashR = await login(H.tenantId, "CASHIER_R", P1);
    a.cashB = await login(H.tenantId, "CASHIER_B", P1);
    a.cashP2 = await login(H.tenantId, "CASHIER_R", P2);
    a.taker = await login(H.tenantId, "TAKER", P1);
    a.sup = await login(H.tenantId, "SUPERVISOR_R", P1);
    a.granted = await login(H.tenantId, "GRANTED", P1);
    a.fd = await login(H.tenantId, "FRONT_DESK", P1);
    a.rCash = await login(R.tenantId, "CASHIER_R", R.propertyIds[0]);
    a.stranger = await login(U.tenantId, "OWNER", null);
    guestId = (await withTenant(H.tenantId, (tx) => tx.guest.create({ data: { tenantId: H.tenantId, name: "Jane Mwangi", phone: "+254711000001", email: "jane@example.test" } }))).id;

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(roomChargeRoutes);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 250_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, R, U]) {
      await withTenant(t.tenantId, async (tx) => {
        await tx.payment.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.kitchenOrderItem.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.barOrderItem.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.coffeeShopOrderItem.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.kitchenOrder.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.barOrder.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.coffeeShopOrder.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.reservation.deleteMany({ where: { tenantId: t.tenantId } });
      }).catch(() => undefined);
      await destroyTestTenant(t.tenantId);
    }
  }, 150_000);

  // ------------------------------------------------------------------ the core scenario
  it("Restaurant and Bar sales are charged to a checked-in guest's folio; each stays attributed to its own unit; nothing is collected", async () => {
    const s = await stay(P1, "R12");
    const before = await folioTotal(s.res.id);
    const k = await kitchen(P1); // 2 x 450 = 900
    const b = await bar(P1); // 3 x 300 = 900
    const lookup = await call(a.cashR, "GET", `/room-charges/lookup?roomId=${s.room.id}&sourceType=kitchen_order`, { property: P1 });
    expect(lookup.body).toMatchObject({ eligible: true, reservationId: s.res.id, roomLabel: "R12", guestName: "Jane Mwangi" }); // the waiter confirms WHO before posting
    const r1 = await charge(a.cashR, "kitchen_order", k.id, { roomId: s.room.id });
    expect(r1.status).toBe(201);
    expect(r1.body).toMatchObject({ businessUnitId: "restaurant", amount: "900.00", status: "POSTED", origin: "POSTED", reservationId: s.res.id, folioLineMatches: true, paymentCollected: false });
    const r2 = await charge(a.cashB, "bar_order", b.id, { reservationId: s.res.id });
    expect(r2.status).toBe(201);
    expect(r2.body.businessUnitId).toBe("bar");
    // the folio now carries both, to the cent; the source sales keep their own unit identity
    expect(await folioTotal(s.res.id)).toBeCloseTo(before + 1800, 2);
    const folio = await getReservationFolio(H.tenantId, s.res.id);
    expect(folio.charges.kitchen.find((l: any) => l.id === k.id)?.amount).toBe(900);
    expect(folio.charges.bar.find((l: any) => l.id === b.id)?.amount).toBe(900);
    expect((await withTenant(H.tenantId, (tx) => tx.kitchenOrder.findUniqueOrThrow({ where: { id: k.id } }))).reservationId).toBe(s.res.id);
    // no double counting, no cash: no payment exists for either sale; no receipt-able payment was created
    expect(await withTenant(H.tenantId, (tx) => tx.payment.count({ where: { referenceId: { in: [k.id, b.id] } } }))).toBe(0);
    // revenue by source unit stays separable
    const list = await call(a.sup, "GET", `/room-charges?reservationId=${s.res.id}`, { property: P1 });
    expect(list.body.items.map((i: any) => i.businessUnitId).sort()).toEqual(["restaurant"]); // the supervisor sees only the unit they run
    expect(new Set((await withTenant(H.tenantId, (tx) => tx.roomChargePosting.findMany({ where: { reservationId: s.res.id } }))).map((x) => x.businessUnitId))).toEqual(new Set(["restaurant", "bar"]));
  });

  // ------------------------------------------------------------------ standalone
  it("a Restaurant-only organization is unaffected: orders and direct collection work, and asking for a room charge is a clear 'not available'", async () => {
    const o = await withTenant(R.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: R.tenantId, propertyId: R.propertyIds[0], guestName: "Walk-in", status: "DELIVERED", items: { create: [{ tenantId: R.tenantId, quantity: 1, unitPrice: 500, comboName: "Plate" }] } } }));
    const p = await runWithRequestContext({ requestId: "t", staff: { userId: a.rCash.userId, tenantId: R.tenantId, role: a.rCash.role, sessionId: a.rCash.sessionId } }, () =>
      recordGenericPayment(R.tenantId, { propertyId: R.propertyIds[0], businessUnitId: "restaurant", amount: 500, method: "CASH", referenceType: "kitchen_order", referenceId: o.id }),
    );
    expect(p.status).toBe("COMPLETED");
    const o2 = await withTenant(R.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: R.tenantId, propertyId: R.propertyIds[0], guestName: "Walk-in", status: "DELIVERED", items: { create: [{ tenantId: R.tenantId, quantity: 1, unitPrice: 500, comboName: "Plate" }] } } }));
    const attempt = await call(a.rCash, "POST", "/room-charges", { property: R.propertyIds[0], body: { sourceType: "kitchen_order", sourceId: o2.id, roomId: "whatever", idempotencyKey: key() } });
    expect(attempt.status).toBe(409);
    expect(attempt.body.code).toBe("ROOM_CHARGE_NOT_AVAILABLE");
    expect((await withTenant(R.tenantId, (tx) => tx.kitchenOrder.findUniqueOrThrow({ where: { id: o2.id } }))).reservationId).toBeNull();
    // a normal restaurant order with no room still creates fine through the real service
    const created = await createKitchenOrder(R.tenantId, { propertyId: R.propertyIds[0], guestName: "Counter", items: [] } as any);
    expect(created.reservationId).toBeNull();
  });

  // ------------------------------------------------------------------ eligibility and boundaries
  it("wrong property, wrong stay and wrong room are refused; another outlet's sale is invisible", async () => {
    const mine = await stay(P1, "R20");
    const other = await stay(P2, "R21");
    const k = await kitchen(P1);
    expect((await charge(a.cashR, "kitchen_order", k.id, { reservationId: other.res.id })).body.code).toBe("STAY_NOT_FOUND"); // a stay at another property
    expect((await charge(a.cashR, "kitchen_order", k.id, { roomId: other.room.id })).body.code).toBe("NO_ACTIVE_STAY"); // room of another property: no stay found at THIS property
    expect((await charge(a.cashR, "kitchen_order", k.id, { reservationId: mine.res.id, roomId: other.room.id })).body.code).toBe("ROOM_STAY_MISMATCH");
    const confirmed = await stay(P1, "R22", "CONFIRMED");
    const gone = await stay(P1, "R23", "CHECKED_OUT");
    expect((await charge(a.cashR, "kitchen_order", k.id, { reservationId: confirmed.res.id })).body.code).toBe("STAY_NOT_ACTIVE");
    expect((await charge(a.cashR, "kitchen_order", k.id, { reservationId: gone.res.id })).body.code).toBe("STAY_NOT_ACTIVE");
    expect((await charge(a.cashR, "kitchen_order", k.id, { reservationId: "does-not-exist" })).status).toBe(404);
    const empty = await room(H, P1, "R24");
    expect((await charge(a.cashR, "kitchen_order", k.id, { roomId: empty.id })).body.code).toBe("NO_ACTIVE_STAY");
    // property boundary on the sale itself: a P2 cashier cannot post a P1 sale (existence not disclosed); neither can a stranger
    expect((await charge(a.cashP2, "kitchen_order", k.id, { reservationId: mine.res.id }, { property: P2 })).status).toBe(404);
    expect((await call(a.stranger, "POST", "/room-charges", { body: { sourceType: "kitchen_order", sourceId: k.id, reservationId: mine.res.id, idempotencyKey: key() } })).status).toBe(404);
    expect((await call(a.cashP2, "GET", `/room-charges/lookup?roomId=${mine.room.id}&sourceType=kitchen_order`, { property: P2 })).status).toBe(404);
    // nothing was ever linked
    expect((await withTenant(H.tenantId, (tx) => tx.kitchenOrder.findUniqueOrThrow({ where: { id: k.id } }))).reservationId).toBeNull();
    expect(await withTenant(H.tenantId, (tx) => tx.roomChargePosting.count({ where: { sourceId: k.id } }))).toBe(0);
  });

  it("not chargeable: settled, voided, empty or unsupported sales", async () => {
    const s = await stay(P1, "R30");
    const paid = await kitchen(P1);
    await withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 900, method: "CASH", status: "COMPLETED", referenceType: "kitchen_order", referenceId: paid.id } }));
    expect((await charge(a.cashR, "kitchen_order", paid.id, { reservationId: s.res.id })).body.code).toBe("SOURCE_ALREADY_SETTLED");
    const voided = await kitchen(P1, [[1, 100]], "VOIDED");
    expect((await charge(a.cashR, "kitchen_order", voided.id, { reservationId: s.res.id })).body.code).toBe("SOURCE_NOT_CHARGEABLE");
    const empty = await kitchen(P1, []);
    expect((await charge(a.cashR, "kitchen_order", empty.id, { reservationId: s.res.id })).body.code).toBe("NOTHING_TO_CHARGE");
    expect((await charge(a.cashR, "spa_appointment", "x", { reservationId: s.res.id })).body.code).toBe("SOURCE_NOT_SUPPORTED");
    expect((await call(a.cashR, "POST", "/room-charges", { property: P1, body: { sourceType: "kitchen_order", sourceId: paid.id, reservationId: s.res.id } })).body.code).toBe("INVALID_REQUEST");
    expect((await call(a.cashR, "POST", "/room-charges", { property: P1, body: { sourceType: "kitchen_order", sourceId: paid.id, reservationId: s.res.id, idempotencyKey: "short" } })).body.code).toBe("IDEMPOTENCY_KEY_REQUIRED");
  });

  // ------------------------------------------------------------------ authorization
  it("only people who run that outlet (or are explicitly granted) can post; correcting needs void authority; all refusals are audited", async () => {
    const s = await stay(P1, "R40");
    const k = await kitchen(P1);
    const b = await bar(P1);
    expect((await charge(a.taker, "kitchen_order", k.id, { reservationId: s.res.id })).status).toBe(404); // takes orders, cannot charge them
    expect((await charge(a.cashB, "kitchen_order", k.id, { reservationId: s.res.id })).status).toBe(404); // bar cashier, restaurant sale
    expect((await charge(a.cashR, "bar_order", b.id, { reservationId: s.res.id })).status).toBe(404); // restaurant cashier, bar sale
    expect((await charge(a.fd, "kitchen_order", k.id, { reservationId: s.res.id })).status).toBe(404); // a receptionist sees the folio, not other units' sales
    const posted = await charge(a.granted, "kitchen_order", k.id, { reservationId: s.res.id }); // explicit grant works
    expect(posted.status).toBe(201);
    expect((await call(a.cashR, "POST", `/room-charges/${posted.body.id}/reverse`, { property: P1, body: { reason: "wrong table" } })).status).toBe(404); // cashier cannot correct
    expect((await call(a.sup, "POST", `/room-charges/${posted.body.id}/reverse`, { property: P1, body: {} })).body.code).toBe("INVALID_REQUEST");
    expect((await call(a.sup, "POST", `/room-charges/${posted.body.id}/reverse`, { property: P1, body: { reason: "x" } })).body.code).toBe("REASON_REQUIRED");
    const denied = await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "room_charge.denied" } }));
    expect(denied).toBeGreaterThanOrEqual(5);
  });

  // ------------------------------------------------------------------ idempotency
  it("duplicate submissions, retries and concurrent clicks charge exactly once", async () => {
    const s = await stay(P1, "R50");
    const k = await kitchen(P1);
    const idem = key();
    const first = await charge(a.cashR, "kitchen_order", k.id, { reservationId: s.res.id }, { idempotencyKey: idem });
    expect(first.status).toBe(201);
    const retry = await charge(a.cashR, "kitchen_order", k.id, { reservationId: s.res.id }, { idempotencyKey: idem });
    expect(retry.status).toBe(200);
    expect(retry.body.id).toBe(first.body.id);
    const newKey = await charge(a.cashR, "kitchen_order", k.id, { reservationId: s.res.id }); // button pressed again with a fresh key
    expect(newKey.status).toBe(200);
    expect(newKey.body.id).toBe(first.body.id);
    const k2 = await kitchen(P1);
    expect((await charge(a.cashR, "kitchen_order", k2.id, { reservationId: s.res.id }, { idempotencyKey: idem })).body.code).toBe("IDEMPOTENCY_KEY_REUSED");
    // concurrent
    const k3 = await kitchen(P1, [[1, 250]]);
    const results = await Promise.all([1, 2, 3, 4, 5, 6].map(() => charge(a.cashR, "kitchen_order", k3.id, { reservationId: s.res.id })));
    expect(results.every((r) => r.status === 201 || r.status === 200)).toBe(true);
    expect(results.filter((r) => r.status === 201).length).toBeLessThanOrEqual(1);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await withTenant(H.tenantId, (tx) => tx.roomChargePosting.count({ where: { sourceId: k3.id, status: "POSTED" } }))).toBe(1);
    // the folio counts the sale once
    const folio = await getReservationFolio(H.tenantId, s.res.id);
    expect(folio.charges.kitchen.filter((l: any) => l.id === k3.id).length).toBe(1);
  });

  // ------------------------------------------------------------------ correction by reversal
  it("a wrong-room charge is corrected by reversing and re-posting; a sale is never silently moved; a closed stay cannot be edited", async () => {
    const wrong = await stay(P1, "R60");
    const right = await stay(P1, "R61");
    const k = await kitchen(P1);
    const p = await charge(a.cashR, "kitchen_order", k.id, { reservationId: wrong.res.id });
    expect((await charge(a.cashR, "kitchen_order", k.id, { reservationId: right.res.id })).body.code).toBe("ALREADY_CHARGED_TO_OTHER_STAY");
    const wrongBefore = await folioTotal(wrong.res.id);
    const rev = await call(a.sup, "POST", `/room-charges/${p.body.id}/reverse`, { property: P1, body: { reason: "charged to the wrong room" } });
    expect(rev.status).toBe(200);
    expect(rev.body.status).toBe("REVERSED");
    expect(await folioTotal(wrong.res.id)).toBeCloseTo(wrongBefore - 900, 2);
    expect((await call(a.sup, "POST", `/room-charges/${p.body.id}/reverse`, { property: P1, body: { reason: "again please" } })).body.code).toBe("ALREADY_REVERSED");
    expect((await charge(a.cashR, "kitchen_order", k.id, { reservationId: right.res.id })).status).toBe(201); // correct target now
    expect(await folioTotal(right.res.id)).toBeGreaterThanOrEqual(900);
    // DB truth: history kept, only one live posting
    const rows = await withTenant(H.tenantId, (tx) => tx.roomChargePosting.findMany({ where: { sourceId: k.id }, orderBy: { postedAt: "asc" } }));
    expect(rows.map((r) => r.status)).toEqual(["REVERSED", "POSTED"]);
    // a closed stay cannot have its charges undone here
    const closing = await stay(P1, "R62");
    const k2 = await kitchen(P1, [[1, 100]]);
    const p2 = await charge(a.cashR, "kitchen_order", k2.id, { reservationId: closing.res.id });
    await withTenant(H.tenantId, (tx) => tx.reservation.update({ where: { id: closing.res.id }, data: { status: "CHECKED_OUT" } }));
    expect((await call(a.sup, "POST", `/room-charges/${p2.body.id}/reverse`, { property: P1, body: { reason: "too late for this" } })).body.code).toBe("STAY_CLOSED");
  });

  it("a voided sale drops off the folio on its own and the posting says so; no refund or payment is implied", async () => {
    const s = await stay(P1, "R70");
    const k = await kitchen(P1, [[1, 700]]);
    const p = await charge(a.cashR, "kitchen_order", k.id, { reservationId: s.res.id });
    const before = await folioTotal(s.res.id);
    await voidKitchenOrder(H.tenantId, k.id, { reason: "guest changed mind", voidedByStaffId: a.sup.staffId }, P1);
    expect(await folioTotal(s.res.id)).toBeCloseTo(before - 700, 2);
    const list = await call(a.sup, "GET", `/room-charges?reservationId=${s.res.id}`, { property: P1 });
    const item = list.body.items.find((i: any) => i.id === p.body.id);
    expect(item.effectiveStatus).toBe("VOIDED_WITH_SOURCE");
    expect(item.sourceStatus).toBe("VOIDED");
    expect(await withTenant(H.tenantId, (tx) => tx.payment.count({ where: { referenceId: k.id } }))).toBe(0);
  });

  // ------------------------------------------------------------------ the checkout race
  it("a charge racing a checkout can never leave a checked-out stay with an unsettled charge", async () => {
    const outcomes = { chargedThenBlocked: 0, checkedOutThenRefused: 0 };
    for (let i = 0; i < 6; i++) {
      const s = await stay(P1, `RACE${i}`);
      // settle the room so only the new charge can make the folio unbalanced
      const folio = await getReservationFolio(H.tenantId, s.res.id);
      await withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "accommodation", reservationId: s.res.id, amount: folio.totalCharges, method: "CASH", status: "COMPLETED" } }));
      const k = await kitchen(P1, [[1, 400]]);
      const [c, out] = await Promise.allSettled([charge(a.cashR, "kitchen_order", k.id, { reservationId: s.res.id }), checkOutReservation(H.tenantId, s.res.id, P1)]);
      const chargeRes = c.status === "fulfilled" ? c.value : null;
      const stayRow = await withTenant(H.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: s.res.id } }));
      const posted = (await withTenant(H.tenantId, (tx) => tx.roomChargePosting.count({ where: { sourceId: k.id, status: "POSTED" } }))) === 1;
      if (stayRow.status === "CHECKED_OUT") {
        // checkout won: the charge must have been refused (and nothing left behind)
        expect(chargeRes?.status, `iteration ${i}`).toBe(409);
        expect(posted).toBe(false);
        outcomes.checkedOutThenRefused++;
      } else {
        // charge won: the checkout must have been blocked by the outstanding balance it created
        expect(out.status, `iteration ${i}`).toBe("rejected");
        expect(posted).toBe(true);
        outcomes.chargedThenBlocked++;
      }
    }
    expect(outcomes.chargedThenBlocked + outcomes.checkedOutThenRefused).toBe(6);
  });

  // ------------------------------------------------------------------ creation path
  it("creating an order with a stay validates it (property, status) and records the link; the room-only path is recorded too", async () => {
    const active = await stay(P1, "R80");
    const otherProp = await stay(P2, "R81");
    const closed = await stay(P1, "R82", "CHECKED_OUT");
    await expect(createKitchenOrder(H.tenantId, { propertyId: P1, guestName: "G", reservationId: otherProp.res.id, items: [] } as any)).rejects.toMatchObject({ code: "STAY_NOT_FOUND" });
    await expect(createKitchenOrder(H.tenantId, { propertyId: P1, guestName: "G", reservationId: closed.res.id, items: [] } as any)).rejects.toMatchObject({ code: "STAY_NOT_ACTIVE" });
    const viaId = await createKitchenOrder(H.tenantId, { propertyId: P1, guestName: "G", reservationId: active.res.id, roomId: active.room.id, items: [] } as any);
    expect(viaId.reservationId).toBe(active.res.id);
    const viaRoom = await createKitchenOrder(H.tenantId, { propertyId: P1, guestName: "G", roomId: active.room.id, items: [] } as any);
    expect(viaRoom.reservationId).toBe(active.res.id);
    const postings = await withTenant(H.tenantId, (tx) => tx.roomChargePosting.findMany({ where: { sourceId: { in: [viaId.id, viaRoom.id] } } }));
    expect(postings.length).toBe(2);
    expect(postings.every((p) => p.origin === "CREATED_WITH_ORDER" && p.businessUnitId === "restaurant")).toBe(true);
    // an empty room just creates an unlinked order, as before
    const empty = await room(H, P1, "R83");
    expect((await createKitchenOrder(H.tenantId, { propertyId: P1, guestName: "G", roomId: empty.id, items: [] } as any)).reservationId).toBeNull();
  });

  // ------------------------------------------------------------------ database guards
  it("database guards: identity is immutable, a reversal is final, a sale has one live posting, no direct delete", async () => {
    const s = await stay(P1, "R90");
    const k = await kitchen(P1, [[1, 120]]);
    const p = await charge(a.cashR, "kitchen_order", k.id, { reservationId: s.res.id });
    await expect(withTenant(H.tenantId, (tx) => tx.roomChargePosting.update({ where: { id: p.body.id }, data: { amount: 1 } }))).rejects.toThrow(/immutable/);
    await expect(withTenant(H.tenantId, (tx) => tx.roomChargePosting.deleteMany({ where: { id: p.body.id } }))).rejects.toThrow();
    await expect(withTenant(H.tenantId, (tx) => tx.roomChargePosting.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", sourceType: "kitchen_order", sourceId: k.id, reservationId: s.res.id, amount: 120, idempotencyKey: key(), postedByUserId: a.cashR.userId } }))).rejects.toThrow();
    await call(a.sup, "POST", `/room-charges/${p.body.id}/reverse`, { property: P1, body: { reason: "database guard check" } });
    await expect(withTenant(H.tenantId, (tx) => tx.roomChargePosting.update({ where: { id: p.body.id }, data: { reversalReason: "rewritten" } }))).rejects.toThrow();
  });
});
