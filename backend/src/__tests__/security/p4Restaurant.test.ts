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
import kitchenRoutes from "../../modules/kitchen/kitchenRoutes.js";
import restaurantOpsRoutes from "../../modules/restaurantOps/restaurantOpsRoutes.js";
import cashierSessionRoutes from "../../modules/cashierSessions/cashierSessionRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// Phase 4 - Restaurant role workspaces, on real PostgreSQL: duplicate-submit protection for orders and collections,
// compare-and-set kitchen transitions, the PII-free kitchen display, service floor, cashier bills and manager operations -
// each with its privilege boundaries (own orders, own stations, branch, Business Unit, revocation).

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor { token: string; userId: string; staffId: string; role: string; tenantId: string }
async function login(tenantId: string, role: string, propertyId: string | null): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }), userId, staffId, role, tenantId };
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

describe("Phase 4 Restaurant workspaces backend (real Postgres)", { timeout: 300_000 }, () => {
  let H: TestTenant; // P1 + P2 both run a Restaurant
  let R: TestTenant; // Restaurant-only organization (no Accommodation anywhere)
  let P1: string;
  let P2: string;
  let RP: string;
  const a: Record<string, Actor> = {};
  let itemGrill: string; // station A
  let itemSoup: string; // station B
  let stationA: string;
  let stationB: string;
  let tableT1: string;
  let tableT2: string;
  let tableT3: string;
  let rItem: string;
  let seq = 0;
  const key = () => `p4-test-${Date.now().toString(36)}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;

  const order = (who: Actor, items: object[], extra: object = {}, property = P1) =>
    call(who, "POST", "/kitchen-orders", { property, body: { propertyId: property, guestName: "Jane Mwangi", guestPhone: "+254711000001", items, ...extra } });

  beforeAll(async () => {
    H = await createTestTenant(2);
    R = await createTestTenant(1);
    [P1, P2] = H.propertyIds;
    RP = R.propertyIds[0];
    for (const p of [P1, P2]) await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, p);
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, RP);
    for (const t of [H, R]) {
      await defineRole(t.tenantId, "WAITER", ["restaurant.orders.take", "restaurant.tables.view"]);
      await defineRole(t.tenantId, "KITCHEN_STAFF", ["kitchen.orders.progress"]);
      await defineRole(t.tenantId, "KITCHEN_SUP", ["kitchen_orders", "kitchen.orders.progress", "kitchen_menu"]);
      await defineRole(t.tenantId, "CASHIER", ["restaurant.orders.settle"]);
      await defineRole(t.tenantId, "HOST", ["restaurant.tables.view", "restaurant.reservations.view", "restaurant.reservations.manage"]);
      await defineRole(t.tenantId, "MGR", ["restaurant.dashboard.view", "restaurant.tables.view"]);
    }
    a.w1 = await login(H.tenantId, "WAITER", P1);
    a.w2 = await login(H.tenantId, "WAITER", P1);
    a.k1 = await login(H.tenantId, "KITCHEN_STAFF", P1); // assigned to station A
    a.k2 = await login(H.tenantId, "KITCHEN_STAFF", P1); // assigned to station B
    a.ksup = await login(H.tenantId, "KITCHEN_SUP", P1);
    a.cash = await login(H.tenantId, "CASHIER", P1);
    a.host = await login(H.tenantId, "HOST", P1);
    a.mgr = await login(H.tenantId, "MGR", P1);
    a.rw = await login(R.tenantId, "WAITER", RP);
    a.rk = await login(R.tenantId, "KITCHEN_STAFF", RP);
    a.rc = await login(R.tenantId, "CASHIER", RP);
    a.rm = await login(R.tenantId, "MGR", RP);

    await withTenant(H.tenantId, async (tx) => {
      const cat = await tx.menuCategory.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Mains" } });
      const sA = await tx.kitchenStation.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Grill", assignedStaffId: a.k1.staffId } });
      const sB = await tx.kitchenStation.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Soups", assignedStaffId: a.k2.staffId } });
      stationA = sA.id; stationB = sB.id;
      itemGrill = (await tx.menuItem.create({ data: { tenantId: H.tenantId, propertyId: P1, categoryId: cat.id, stationId: sA.id, name: "Grilled tilapia", price: 1000 } })).id;
      itemSoup = (await tx.menuItem.create({ data: { tenantId: H.tenantId, propertyId: P1, categoryId: cat.id, stationId: sB.id, name: "Tomato soup", price: 400 } })).id;
      const area = await tx.restaurantDiningArea.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Terrace" } });
      tableT1 = (await tx.restaurantTable.create({ data: { tenantId: H.tenantId, propertyId: P1, diningAreaId: area.id, name: "T1", capacity: 4 } })).id;
      tableT2 = (await tx.restaurantTable.create({ data: { tenantId: H.tenantId, propertyId: P1, diningAreaId: area.id, name: "T2", capacity: 2 } })).id;
      tableT3 = (await tx.restaurantTable.create({ data: { tenantId: H.tenantId, propertyId: P1, diningAreaId: area.id, name: "T3", capacity: 2 } })).id;
    });
    await withTenant(R.tenantId, async (tx) => {
      const cat = await tx.menuCategory.create({ data: { tenantId: R.tenantId, propertyId: RP, name: "Mains" } });
      rItem = (await tx.menuItem.create({ data: { tenantId: R.tenantId, propertyId: RP, categoryId: cat.id, name: "Pilau", price: 500 } })).id;
    });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    for (const r of [kitchenRoutes, restaurantOpsRoutes, cashierSessionRoutes]) app.use(r);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 250_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, R]) {
      await withTenant(t.tenantId, async (tx) => {
        const w = { where: { tenantId: t.tenantId } };
        await tx.kitchenOrderItemOption.deleteMany(w);
        await tx.kitchenOrderItemComboSelection.deleteMany(w);
        await tx.kitchenOrderItemConsumption.deleteMany(w);
        await tx.kitchenOrderItem.deleteMany(w);
        await tx.kitchenOrder.deleteMany(w);
        await tx.payment.deleteMany(w);
        await tx.cashierSession.deleteMany(w);
        await tx.restaurantTable.deleteMany(w);
        await tx.restaurantDiningArea.deleteMany(w);
        await tx.menuItem.deleteMany(w);
        await tx.kitchenStation.deleteMany(w);
        await tx.menuCategory.deleteMany(w);
      });
      await destroyTestTenant(t.tenantId);
    }
  }, 150_000);

  // ------------------------------------------------------------------ P4-01 waiter
  it("taking an order is idempotent: the same key yields the same order, even when requests race", async () => {
    const k = key();
    const first = await order(a.w1, [{ menuItemId: itemGrill, quantity: 1 }], { clientRequestId: k });
    expect(first.status).toBe(201);
    const again = await order(a.w1, [{ menuItemId: itemGrill, quantity: 1 }], { clientRequestId: k });
    expect(again.body.id).toBe(first.body.id);
    const k2 = key();
    const racing = await Promise.all([1, 2, 3, 4, 5].map(() => order(a.w1, [{ menuItemId: itemGrill, quantity: 1 }], { clientRequestId: k2 })));
    expect(new Set(racing.map((r) => r.body.id)).size).toBe(1);
    const stored = await withTenant(H.tenantId, (tx) => tx.kitchenOrder.count({ where: { clientRequestId: { in: [k, k2] } } }));
    expect(stored).toBe(2);
    // no key = exactly the old behaviour: two separate orders
    const n1 = await order(a.w1, [{ menuItemId: itemSoup, quantity: 1 }]);
    const n2 = await order(a.w1, [{ menuItemId: itemSoup, quantity: 1 }]);
    expect(n1.body.id).not.toBe(n2.body.id);
  });

  it("a waiter sees and changes only their own orders and cannot settle, discount, void or run the kitchen", async () => {
    const mine = await order(a.w1, [{ menuItemId: itemGrill, quantity: 2 }], { restaurantTableId: tableT1, clientRequestId: key() });
    const theirs = await order(a.w2, [{ menuItemId: itemSoup, quantity: 1 }], { clientRequestId: key() });
    const list = (await call(a.w1, "GET", "/kitchen-orders", { property: P1 })).body as { id: string }[];
    expect(list.some((o) => o.id === mine.body.id)).toBe(true);
    expect(list.some((o) => o.id === theirs.body.id)).toBe(false);
    expect((await call(a.w1, "POST", `/kitchen-orders/${theirs.body.id}/items`, { property: P1, body: { items: [{ menuItemId: itemSoup, quantity: 1 }] } })).status).toBe(404);
    expect((await call(a.w1, "POST", `/kitchen-orders/${mine.body.id}/items`, { property: P1, body: { items: [{ menuItemId: itemSoup, quantity: 1 }] } })).status).toBe(200);
    expect((await call(a.w1, "PATCH", `/kitchen-orders/${mine.body.id}/pay`, { property: P1, body: { method: "CASH" } })).status).toBe(403);
    expect((await call(a.w1, "PATCH", `/kitchen-orders/${mine.body.id}/discount`, { property: P1, body: { discountAmount: 10 } })).status).toBe(403);
    expect((await call(a.w1, "PATCH", `/kitchen-orders/${mine.body.id}/void`, { property: P1, body: {} })).status).toBe(403);
    expect((await call(a.w1, "PATCH", `/kitchen-orders/${mine.body.id}/start-preparing`, { property: P1 })).status).toBe(403);
    // another branch is not reachable with the same login
    expect((await order(a.w1, [{ menuItemId: itemGrill, quantity: 1 }], {}, P2)).status).toBeGreaterThanOrEqual(400);
  });

  // ------------------------------------------------------------------ P4-02 kitchen
  it("kitchen status changes are compare-and-set: of several simultaneous presses exactly one wins", async () => {
    const o = await order(a.w1, [{ menuItemId: itemGrill, quantity: 1 }], { clientRequestId: key() });
    const presses = await Promise.all([1, 2, 3, 4].map(() => call(a.ksup, "PATCH", `/kitchen-orders/${o.body.id}/start-preparing`, { property: P1 })));
    expect(presses.filter((r) => r.status === 200)).toHaveLength(1);
    expect(presses.filter((r) => r.status === 409)).toHaveLength(3);
    expect((await call(a.ksup, "PATCH", `/kitchen-orders/${o.body.id}/mark-delivered`, { property: P1 })).status).toBe(409); // out of order
    expect((await call(a.ksup, "PATCH", `/kitchen-orders/${o.body.id}/mark-ready`, { property: P1 })).status).toBe(200);
    expect((await call(a.ksup, "PATCH", `/kitchen-orders/${o.body.id}/start-preparing`, { property: P1 })).status).toBe(409); // cannot go back
  });

  it("the kitchen display carries no guest, room or money information and respects stations", async () => {
    const mixed = await order(a.w1, [{ menuItemId: itemGrill, quantity: 1 }, { menuItemId: itemSoup, quantity: 2 }], { restaurantTableId: tableT2, notes: "no onions", clientRequestId: key() });
    const sup = await call(a.ksup, "GET", "/restaurant/kitchen-display", { property: P1 });
    expect(sup.status).toBe(200);
    const text = JSON.stringify(sup.body);
    for (const leak of ["Jane", "Mwangi", "+2547", "guestName", "guestPhone", "unitPrice", "totalDue", "balance", "roomId", "discount"]) expect(text).not.toContain(leak);
    const ticket = sup.body.tickets.find((t: any) => t.id === mixed.body.id);
    expect(ticket.table).toBe("T2");
    expect(ticket.notes).toBe("no onions");
    expect(ticket.lines).toHaveLength(2);
    // station A worker: only the grill line; station B worker: only the soup line
    const k1 = (await call(a.k1, "GET", "/restaurant/kitchen-display", { property: P1 })).body.tickets.find((t: any) => t.id === mixed.body.id);
    const k2 = (await call(a.k2, "GET", "/restaurant/kitchen-display", { property: P1 })).body.tickets.find((t: any) => t.id === mixed.body.id);
    expect(k1.lines.map((l: any) => l.name)).toEqual(["Grilled tilapia"]);
    expect(k2.lines.map((l: any) => l.name)).toEqual(["Tomato soup"]);
    // a waiter (order key only) and a cashier have no business on the kitchen display
    expect((await call(a.w1, "GET", "/restaurant/kitchen-display", { property: P1 })).status).toBe(403);
    expect((await call(a.cash, "GET", "/restaurant/kitchen-display", { property: P1 })).status).toBe(403);
    // another branch sees none of this branch's tickets
    expect((await call(a.ksup, "GET", "/restaurant/kitchen-display", { property: P2 })).body?.tickets?.length ?? 0).toBe(0);
  });

  // ------------------------------------------------------------------ P4-03 floor
  it("the service floor shows seating and pacing without guests or money; table status changes are guarded", async () => {
    const o = await order(a.w1, [{ menuItemId: itemGrill, quantity: 1 }], { restaurantTableId: tableT1, clientRequestId: key() });
    const floor = await call(a.host, "GET", "/restaurant/service-floor", { property: P1 });
    expect(floor.status).toBe(200);
    const text = JSON.stringify(floor.body);
    for (const leak of ["Jane", "+2547", "guestName", "totalDue", "balance", "amount"]) expect(text).not.toContain(leak);
    const t1 = floor.body.tables.find((t: any) => t.id === tableT1);
    expect(t1.status).toBe("OCCUPIED");
    expect(t1.openOrders.map((x: any) => x.id)).toContain(o.body.id);
    // a table with an unsettled order cannot be freed (available must never imply the bill was paid)
    const free = await call(a.host, "PATCH", `/restaurant/tables/${tableT1}/service-status`, { property: P1, body: { status: "AVAILABLE", expectedStatus: "OCCUPIED" } });
    expect(free.status).toBe(409);
    // seating authority comes from the reservation/table keys, not from "can see the floor"
    const seat = await call(a.host, "PATCH", `/restaurant/tables/${tableT3}/service-status`, { property: P1, body: { status: "RESERVED", expectedStatus: "AVAILABLE" } });
    expect(seat.status).toBe(200);
    expect((await call(a.mgr, "PATCH", `/restaurant/tables/${tableT3}/service-status`, { property: P1, body: { status: "OCCUPIED", expectedStatus: "RESERVED" } })).status).toBe(403);
    // stale view loses: the same snapshot (AVAILABLE) used again after the table already changed
    const stale = await call(a.host, "PATCH", `/restaurant/tables/${tableT3}/service-status`, { property: P1, body: { status: "OCCUPIED", expectedStatus: "AVAILABLE" } });
    expect(stale.status).toBe(409);
    // a waiter cannot change table status; the manager view (no manage keys) cannot either
    expect((await call(a.w1, "PATCH", `/restaurant/tables/${tableT3}/service-status`, { property: P1, body: { status: "AVAILABLE", expectedStatus: "RESERVED" } })).status).toBe(403);
    // the floor needs the tables key
    expect((await call(a.k1, "GET", "/restaurant/service-floor", { property: P1 })).status).toBe(403);
  });

  // ------------------------------------------------------------------ P4-04 cashier
  it("settlement: the bill list is the cashier's, collection is attributed to the open session, and a double submit never double-collects", async () => {
    const sess = await call(a.cash, "POST", "/cashier-sessions", { property: P1, body: { businessUnitId: "restaurant", openingFloat: "0" } });
    expect(sess.status).toBeLessThan(300);
    const o = await order(a.w1, [{ menuItemId: itemGrill, quantity: 2 }], { restaurantTableId: tableT1, clientRequestId: key() });
    for (const step of ["start-preparing", "mark-ready", "mark-delivered"]) expect((await call(a.ksup, "PATCH", `/kitchen-orders/${o.body.id}/${step}`, { property: P1 })).status).toBe(200);
    const bills = await call(a.cash, "GET", "/restaurant/bills", { property: P1 });
    expect(bills.status).toBe(200);
    const bill = bills.body.bills.find((b: any) => b.id === o.body.id);
    expect(bill.readyToSettle).toBe(true);
    expect(bill.balance).toBeGreaterThan(0);
    expect((await call(a.w1, "GET", "/restaurant/bills", { property: P1 })).status).toBe(403);
    // partial payment with a key, repeated: one payment
    const partialKey = key();
    const p1 = await call(a.cash, "PATCH", `/kitchen-orders/${o.body.id}/pay`, { property: P1, body: { method: "CASH", amount: 500, clientRequestId: partialKey } });
    const p2 = await call(a.cash, "PATCH", `/kitchen-orders/${o.body.id}/pay`, { property: P1, body: { method: "CASH", amount: 500, clientRequestId: partialKey } });
    expect(p1.status).toBe(200);
    expect(p2.status).toBe(200);
    expect(p2.body.idempotentReplay).toBe(true);
    expect(await withTenant(H.tenantId, (tx) => tx.payment.count({ where: { referenceId: o.body.id, status: "COMPLETED" } }))).toBe(1);
    // the rest, submitted five times at once with no key: the balance is collected exactly once
    const burst = await Promise.all([1, 2, 3, 4, 5].map(() => call(a.cash, "PATCH", `/kitchen-orders/${o.body.id}/pay`, { property: P1, body: { method: "CASH" } })));
    expect(burst.filter((r) => r.status === 200)).toHaveLength(1);
    const payments = await withTenant(H.tenantId, (tx) => tx.payment.findMany({ where: { referenceId: o.body.id, status: "COMPLETED" } }));
    expect(payments.reduce((s, p) => s + Number(p.amount), 0)).toBe(2000);
    expect(payments.every((p) => p.cashierSessionId === sess.body.id)).toBe(true);
    const done = await withTenant(H.tenantId, (tx) => tx.kitchenOrder.findUniqueOrThrow({ where: { id: o.body.id } }));
    expect(done.status).toBe("PAID");
    // a settled bill leaves the list; the table becomes "cleaning", not free
    expect((await call(a.cash, "GET", "/restaurant/bills", { property: P1 })).body.bills.some((b: any) => b.id === o.body.id)).toBe(false);
    expect((await withTenant(H.tenantId, (tx) => tx.restaurantTable.findUniqueOrThrow({ where: { id: tableT1 } }))).status).toBe("CLEANING");
    // another branch's cashier view cannot settle this order
    expect((await call(a.cash, "PATCH", `/kitchen-orders/${o.body.id}/pay`, { property: P2, body: { method: "CASH" } })).status).toBeGreaterThanOrEqual(400);
  });

  // ------------------------------------------------------------------ P4-05 manager + independence
  it("the manager sees real operating figures; blocks outside their keys are absent", async () => {
    const ops = await call(a.mgr, "GET", "/restaurant/operations", { property: P1 });
    expect(ops.status).toBe(200);
    expect(ops.body.service.openOrders).toBeGreaterThan(0);
    expect(typeof ops.body.today_sales.collected).toBe("number");
    expect(ops.body.cashiers).toBeUndefined(); // this manager holds no cashier key
    expect((await call(a.cash, "GET", "/restaurant/operations", { property: P1 })).status).toBe(403);
    expect((await call(a.w1, "GET", "/restaurant/operations", { property: P1 })).status).toBe(403);
  });

  it("a Restaurant-only organization runs the whole flow with no Accommodation", async () => {
    const o = await call(a.rw, "POST", "/kitchen-orders", { property: RP, body: { propertyId: RP, guestName: "Counter", orderType: "COUNTER", clientRequestId: key(), items: [{ menuItemId: rItem, quantity: 1 }] } });
    expect(o.status).toBe(201);
    expect((await call(a.rc, "POST", "/cashier-sessions", { property: RP, body: { businessUnitId: "restaurant", openingFloat: "0" } })).status).toBeLessThan(300);
    for (const step of ["start-preparing", "mark-ready", "mark-delivered"]) expect((await call(a.rk, "PATCH", `/kitchen-orders/${o.body.id}/${step}`, { property: RP })).status).toBe(200);
    expect((await call(a.rc, "PATCH", `/kitchen-orders/${o.body.id}/pay`, { property: RP, body: { method: "CASH" } })).status).toBe(200);
    expect((await call(a.rm, "GET", "/restaurant/operations", { property: RP })).status).toBe(200);
    // the other organization cannot see this one
    expect((await call(a.ksup, "GET", "/restaurant/kitchen-display", { property: RP })).body?.tickets?.length ?? 0).toBe(0);
  });

  it("revoking a key removes access on the next request", async () => {
    expect((await call(a.host, "GET", "/restaurant/service-floor", { property: P1 })).status).toBe(200);
    await setRoleResources(H.tenantId, "HOST", ["restaurant.reservations.view"]);
    expect((await call(a.host, "GET", "/restaurant/service-floor", { property: P1 })).status).toBe(403);
  });
});
