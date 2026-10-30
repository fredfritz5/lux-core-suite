import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import { Prisma, PrismaClient } from "@prisma/client";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { errorHandler } from "../../shared/http/errorHandler.js";
import { classifyTransientDbError, transientDbErrorStats } from "../../shared/db/transientErrors.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { processOperationalEvent } from "../../modules/notifications/operationalNotificationService.js";
import barOrderRoutes from "../../modules/bar/barOrderRoutes.js";
import barOpsRoutes from "../../modules/barOps/barOpsRoutes.js";
import kitchenRoutes from "../../modules/kitchen/kitchenRoutes.js";
import cashierSessionRoutes from "../../modules/cashierSessions/cashierSessionRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// Phase 5 - Bar role workspaces and POS reliability, on real PostgreSQL: server-side idempotency for adding items (Restaurant AND Bar),
// own-order scoping for the Bar Waiter, the PII-free bartender queue, serialized + idempotent Bar collection, compare-and-set transitions,
// the served-drink notification, manager figures, and bounded database failure.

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

describe("Phase 5 Bar workspaces and POS reliability (real Postgres)", { timeout: 300_000 }, () => {
  let H: TestTenant; // P1: Bar + Restaurant ; P2: Bar (a second branch)
  let S: TestTenant; // a standalone Bar organization
  let P1: string;
  let P2: string;
  let SP: string;
  const a: Record<string, Actor> = {};
  let beer: string;
  let wine: string;
  let tableB1: string;
  let sBeer: string;
  let kitchenItem: string;
  let seq = 0;
  const key = () => `p5-test-${Date.now().toString(36)}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
  const line = (drinkId: string, quantity = 1) => ({ drinkId, quantity });
  const bar = (who: Actor, items: object[], extra: object = {}, property = P1) => call(who, "POST", "/bar/orders", { property, body: { items, ...extra } });
  const prep = (id: string, who = a.prep, property = P1) => call(who, "PATCH", `/bar/orders/${id}/preparing`, { property });
  const serve = (id: string, who = a.prep, property = P1) => call(who, "PATCH", `/bar/orders/${id}/served`, { property });

  beforeAll(async () => {
    H = await createTestTenant(2);
    S = await createTestTenant(1);
    [P1, P2] = H.propertyIds;
    SP = S.propertyIds[0];
    for (const p of [P1, P2]) await installUnit(H.tenantId, "bar", "ACTIVE", undefined, p);
    await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, P1);
    await installUnit(S.tenantId, "bar", "ACTIVE", undefined, SP);
    for (const t of [H, S]) {
      await defineRole(t.tenantId, "BAR_WAITER", ["bar.orders.takeOwn", "bar.drinks.view", "bar.seating.view"]);
      await defineRole(t.tenantId, "BAR_PREP", ["bar.orders.progress"]);
      await defineRole(t.tenantId, "BAR_CASHIER", ["bar.orders.view", "bar.orders.settle"]);
      await defineRole(t.tenantId, "BAR_MGR", ["bar.dashboard.view", "bar.drinks.view"]);
      await defineRole(t.tenantId, "BAR_LEGACY", ["bar.orders.view", "bar.orders.take", "bar.orders.settle"]); // the historical BARTENDER template
    }
    await defineRole(H.tenantId, "WAITER_R", ["restaurant.orders.take", "restaurant.tables.view"]);
    a.w1 = await login(H.tenantId, "BAR_WAITER", P1);
    a.w2 = await login(H.tenantId, "BAR_WAITER", P1);
    a.prep = await login(H.tenantId, "BAR_PREP", P1);
    a.cash = await login(H.tenantId, "BAR_CASHIER", P1);
    a.mgr = await login(H.tenantId, "BAR_MGR", P1);
    a.legacy = await login(H.tenantId, "BAR_LEGACY", P1);
    a.mgr2 = await login(H.tenantId, "BAR_MGR", P2);
    a.rw = await login(H.tenantId, "WAITER_R", P1);
    a.sw = await login(S.tenantId, "BAR_WAITER", SP);
    a.sprep = await login(S.tenantId, "BAR_PREP", SP);
    a.scash = await login(S.tenantId, "BAR_CASHIER", SP);

    await withTenant(H.tenantId, async (tx) => {
      const cat = await tx.barDrinkCategory.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Drinks" } });
      beer = (await tx.barDrink.create({ data: { tenantId: H.tenantId, propertyId: P1, categoryId: cat.id, name: "Tusker", price: 300 } })).id;
      wine = (await tx.barDrink.create({ data: { tenantId: H.tenantId, propertyId: P1, categoryId: cat.id, name: "House red", price: 700 } })).id;
      const area = await tx.barArea.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Lounge" } });
      tableB1 = (await tx.barTable.create({ data: { tenantId: H.tenantId, propertyId: P1, areaId: area.id, name: "B1", capacity: 4 } })).id;
      const mcat = await tx.menuCategory.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Mains" } });
      kitchenItem = (await tx.menuItem.create({ data: { tenantId: H.tenantId, propertyId: P1, categoryId: mcat.id, name: "Pilau", price: 600 } })).id;
    });
    await withTenant(S.tenantId, async (tx) => {
      const cat = await tx.barDrinkCategory.create({ data: { tenantId: S.tenantId, propertyId: SP, name: "Drinks" } });
      sBeer = (await tx.barDrink.create({ data: { tenantId: S.tenantId, propertyId: SP, categoryId: cat.id, name: "Tusker", price: 300 } })).id;
    });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    for (const r of [barOrderRoutes, barOpsRoutes, kitchenRoutes, cashierSessionRoutes]) app.use(r);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 250_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, S]) {
      await withTenant(t.tenantId, async (tx) => {
        const w = { where: { tenantId: t.tenantId } };
        await tx.barOrderItemModifier.deleteMany(w);
        await tx.barOrderItemComboSelection.deleteMany(w);
        await tx.barOrderItemConsumption.deleteMany(w);
        await tx.barOrderItem.deleteMany(w);
        await tx.barOrder.deleteMany(w);
        await tx.kitchenOrderItemOption.deleteMany(w);
        await tx.kitchenOrderItemComboSelection.deleteMany(w);
        await tx.kitchenOrderItemConsumption.deleteMany(w);
        await tx.kitchenOrderItem.deleteMany(w);
        await tx.kitchenOrder.deleteMany(w);
        await tx.payment.deleteMany(w);
        await tx.cashierSession.deleteMany(w);
        await tx.barTable.deleteMany(w);
        await tx.barArea.deleteMany(w);
        await tx.barDrink.deleteMany(w);
        await tx.barDrinkCategory.deleteMany(w);
        await tx.menuItem.deleteMany(w);
        await tx.menuCategory.deleteMany(w);
      });
      await destroyTestTenant(t.tenantId);
    }
  }, 150_000);

  // ------------------------------------------------------------------ 3.1 open-order item idempotency
  it("adding items to an open BAR order is idempotent: retries, double taps and races append once; distinct additions still work", async () => {
    const o = await bar(a.w1, [line(beer)], { clientRequestId: key() });
    expect(o.status).toBe(201);
    const k = key();
    const first = await call(a.w1, "POST", `/bar/orders/${o.body.id}/items`, { property: P1, body: { items: [line(wine)], clientRequestId: k } });
    expect(first.status).toBe(200);
    const again = await call(a.w1, "POST", `/bar/orders/${o.body.id}/items`, { property: P1, body: { items: [line(wine)], clientRequestId: k } });
    expect(again.status).toBe(200);
    const racing = await Promise.all([1, 2, 3, 4, 5, 6].map(() => call(a.w1, "POST", `/bar/orders/${o.body.id}/items`, { property: P1, body: { items: [line(beer, 2)], clientRequestId: "race-" + k } })));
    expect(racing.every((r) => r.status === 200)).toBe(true);
    // a deliberately different addition (new key) is still applied
    expect((await call(a.w1, "POST", `/bar/orders/${o.body.id}/items`, { property: P1, body: { items: [line(wine)], clientRequestId: key() } })).status).toBe(200);
    const items = await withTenant(H.tenantId, (tx) => tx.barOrderItem.findMany({ where: { barOrderId: o.body.id }, select: { drinkId: true, quantity: true } }));
    // beer x1 (creation) + wine x1 (first key, once) + beer x2 (race key, once) + wine x1 (distinct key) = 4 lines, 5 drinks
    expect(items).toHaveLength(4);
    expect(items.reduce((s, i) => s + i.quantity, 0)).toBe(5);
    // the same key with a DIFFERENT payload, or on a different order, is a client bug and is refused, never silently replayed
    expect((await call(a.w1, "POST", `/bar/orders/${o.body.id}/items`, { property: P1, body: { items: [line(beer, 9)], clientRequestId: k } })).body.code).toBe("REQUEST_KEY_REUSED");
    const other = await bar(a.w1, [line(beer)], { clientRequestId: key() });
    expect((await call(a.w1, "POST", `/bar/orders/${other.body.id}/items`, { property: P1, body: { items: [line(wine)], clientRequestId: k } })).status).toBe(409);
  });

  it("a failed add leaves no key behind: the corrected retry with the same key is applied", async () => {
    const o = await bar(a.w1, [line(beer)], { clientRequestId: key() });
    await prep(o.body.id);
    await serve(o.body.id);
    await call(a.cash, "PATCH", `/bar/orders/${o.body.id}/pay`, { property: P1, body: { method: "CASH" } }); // paid in full -> closed
    const k = key();
    const closed = await call(a.w1, "POST", `/bar/orders/${o.body.id}/items`, { property: P1, body: { items: [line(wine)], clientRequestId: k } });
    expect(closed.status).toBe(409); // a paid order cannot take items
    const keys = await withTenant(H.tenantId, (tx) => tx.orderRequestKey.count({ where: { clientRequestId: k } }));
    expect(keys).toBe(0); // the rejected request rolled its key back with it
  });

  it("adding items to an open RESTAURANT order is idempotent too", async () => {
    await defineRole(H.tenantId, "KITCHEN_SUP", ["kitchen_orders", "kitchen.orders.progress"]);
    const waiter = a.rw;
    const o = await call(waiter, "POST", "/kitchen-orders", { property: P1, body: { propertyId: P1, guestName: "Counter", orderType: "COUNTER", clientRequestId: key(), items: [{ menuItemId: kitchenItem, quantity: 1 }] } });
    expect(o.status).toBe(201);
    const k = key();
    const sends = await Promise.all([1, 2, 3, 4, 5].map(() => call(waiter, "POST", `/kitchen-orders/${o.body.id}/items`, { property: P1, body: { items: [{ menuItemId: kitchenItem, quantity: 2 }], clientRequestId: k } })));
    expect(sends.every((r) => r.status === 200)).toBe(true);
    const lines = await withTenant(H.tenantId, (tx) => tx.kitchenOrderItem.findMany({ where: { kitchenOrderId: o.body.id }, select: { quantity: true } }));
    expect(lines.reduce((s, i) => s + i.quantity, 0)).toBe(3); // 1 + 2 once
    expect((await call(waiter, "POST", `/kitchen-orders/${o.body.id}/items`, { property: P1, body: { items: [{ menuItemId: kitchenItem, quantity: 7 }], clientRequestId: k } })).body.code).toBe("REQUEST_KEY_REUSED");
  });

  // ------------------------------------------------------------------ P5-02 waiter scope
  it("taking a Bar order is idempotent; a Bar waiter sees and changes only their own orders", async () => {
    const k = key();
    const racing = await Promise.all([1, 2, 3, 4, 5].map(() => bar(a.w1, [line(beer)], { clientRequestId: k })));
    expect(new Set(racing.map((r) => r.body.id)).size).toBe(1);
    const mine = await bar(a.w1, [line(beer)], { tableId: tableB1, clientRequestId: key() });
    const theirs = await bar(a.w2, [line(wine)], { clientRequestId: key() });
    const list = (await call(a.w1, "GET", "/bar/orders?open=1", { property: P1 })).body as { id: string }[];
    expect(list.some((o) => o.id === mine.body.id)).toBe(true);
    expect(list.some((o) => o.id === theirs.body.id)).toBe(false);
    expect((await call(a.w1, "POST", `/bar/orders/${theirs.body.id}/items`, { property: P1, body: { items: [line(beer)] } })).status).toBe(404);
    expect((await call(a.w1, "PATCH", `/bar/orders/${theirs.body.id}/served`, { property: P1 })).status).toBe(404);
    expect((await call(a.w1, "PATCH", `/bar/orders/${theirs.body.id}/hold`, { property: P1, body: {} })).status).toBe(404);
    // a waiter cannot prepare, collect, void or discount
    expect((await prep(mine.body.id, a.w1)).status).toBe(403);
    expect((await call(a.w1, "PATCH", `/bar/orders/${mine.body.id}/pay`, { property: P1, body: { method: "CASH" } })).status).toBe(403);
    expect((await call(a.w1, "PATCH", `/bar/orders/${mine.body.id}/void`, { property: P1, body: {} })).status).toBe(403);
    expect((await call(a.w1, "PATCH", `/bar/orders/${mine.body.id}/discount`, { property: P1, body: { discountAmount: 10 } })).status).toBe(403);
    // another branch is not reachable
    expect((await bar(a.w1, [line(beer)], {}, P2)).status).toBeGreaterThanOrEqual(400);
  });

  // ------------------------------------------------------------------ P5-01 bartender
  it("the bartender queue carries no guest or money information; transitions are compare-and-set; the bartender holds no cashier or ordering authority", async () => {
    const o = await bar(a.w1, [line(beer, 2), line(wine)], { tableId: tableB1, guestName: "Jane Mwangi", guestPhone: "+254711000001", notes: "no ice", clientRequestId: key() });
    const q = await call(a.prep, "GET", "/bar/display", { property: P1 });
    expect(q.status).toBe(200);
    const text = JSON.stringify(q.body);
    for (const leak of ["Jane", "Mwangi", "+2547", "guestName", "guestPhone", "unitPrice", "totalDue", "balance", "price", "roomId"]) expect(text).not.toContain(leak);
    const ticket = q.body.tickets.find((t: any) => t.id === o.body.id);
    expect(ticket.place).toBe("Table B1");
    expect(ticket.notes).toBe("no ice");
    expect(ticket.lines).toHaveLength(2);
    const presses = await Promise.all([1, 2, 3, 4].map(() => prep(o.body.id)));
    expect(presses.filter((r) => r.status === 200)).toHaveLength(1);
    expect(presses.filter((r) => r.status === 409)).toHaveLength(3);
    expect((await call(a.prep, "PATCH", `/bar/orders/${o.body.id}/preparing`, { property: P1 })).status).toBe(409); // cannot go back
    // the bartender can neither take orders nor collect money nor read the cashier list
    expect((await bar(a.prep, [line(beer)])).status).toBe(403);
    expect((await call(a.prep, "PATCH", `/bar/orders/${o.body.id}/pay`, { property: P1, body: { method: "CASH" } })).status).toBe(403);
    expect((await call(a.prep, "GET", "/bar/bills", { property: P1 })).status).toBe(403);
    // a waiter / cashier / manager has no bartender queue
    for (const who of [a.w1, a.cash, a.mgr]) expect((await call(who, "GET", "/bar/display", { property: P1 })).status).toBe(403);
    // the queue is per branch and per organization
    expect((await call(a.prep, "GET", "/bar/display", { property: P2 })).body?.tickets?.length ?? 0).toBe(0);
    expect((await call(a.sprep, "GET", "/bar/display", { property: SP })).body.tickets.some((t: any) => t.id === o.body.id)).toBe(false);
  });

  // ------------------------------------------------------------------ P5-03 tab lifecycle and P5-04 cashier
  it("a tab: open -> add -> prepare -> serve -> add more (reopens) -> serve -> pay; unpaid is never PAID; collection is serialized, idempotent and attributed", async () => {
    const sess = await call(a.cash, "POST", "/cashier-sessions", { property: P1, body: { businessUnitId: "bar", openingFloat: "0" } });
    expect(sess.status).toBeLessThan(300);
    const tab = await bar(a.w1, [line(beer, 2)], { tableId: tableB1, clientRequestId: key() }); // 600
    expect(tab.body.status).toBe("OPEN");
    await call(a.w1, "POST", `/bar/orders/${tab.body.id}/items`, { property: P1, body: { items: [line(wine)], clientRequestId: key() } }); // +700
    await prep(tab.body.id);
    expect((await serve(tab.body.id)).status).toBe(200);
    // a second round on the served tab reopens it for the bartender, and the balance grows
    await call(a.w1, "POST", `/bar/orders/${tab.body.id}/items`, { property: P1, body: { items: [line(beer)], clientRequestId: key() } }); // +300
    expect((await withTenant(H.tenantId, (tx) => tx.barOrder.findUniqueOrThrow({ where: { id: tab.body.id } }))).status).toBe("PREPARING");
    expect((await call(a.cash, "PATCH", `/bar/orders/${tab.body.id}/pay`, { property: P1, body: { method: "CASH" } })).status).toBe(409); // not served yet: nothing is collected
    await serve(tab.body.id);
    const bills = await call(a.cash, "GET", "/bar/bills", { property: P1 });
    const bill = bills.body.bills.find((b: any) => b.id === tab.body.id);
    expect(bill.readyToSettle).toBe(true);
    expect(bill.totalDue).toBe(1600);
    expect((await call(a.w1, "GET", "/bar/bills", { property: P1 })).status).toBe(403);
    // part payment with a key, repeated: one payment
    const pk = key();
    const p1 = await call(a.cash, "PATCH", `/bar/orders/${tab.body.id}/pay`, { property: P1, body: { method: "CASH", amount: 600, clientRequestId: pk } });
    const p2 = await call(a.cash, "PATCH", `/bar/orders/${tab.body.id}/pay`, { property: P1, body: { method: "CASH", amount: 600, clientRequestId: pk } });
    expect(p1.status).toBe(200);
    expect(p2.body.idempotentReplay).toBe(true);
    expect((await withTenant(H.tenantId, (tx) => tx.payment.count({ where: { referenceId: tab.body.id, status: "COMPLETED" } })))).toBe(1);
    expect((await withTenant(H.tenantId, (tx) => tx.barOrder.findUniqueOrThrow({ where: { id: tab.body.id } }))).status).toBe("SERVED"); // part-paid is still an open tab
    // the rest, five simultaneous full payments: collected exactly once
    const burst = await Promise.all([1, 2, 3, 4, 5].map(() => call(a.cash, "PATCH", `/bar/orders/${tab.body.id}/pay`, { property: P1, body: { method: "CASH" } })));
    expect(burst.filter((r) => r.status === 200)).toHaveLength(1);
    const pays = await withTenant(H.tenantId, (tx) => tx.payment.findMany({ where: { referenceId: tab.body.id, status: "COMPLETED" } }));
    expect(pays.reduce((s, p) => s + Number(p.amount), 0)).toBe(1600);
    expect(pays.every((p) => p.cashierSessionId === sess.body.id && p.businessUnitId === "bar")).toBe(true);
    expect((await withTenant(H.tenantId, (tx) => tx.barOrder.findUniqueOrThrow({ where: { id: tab.body.id } }))).status).toBe("PAID");
    // the bar cashier cannot reach another branch or another organization
    expect((await call(a.cash, "PATCH", `/bar/orders/${tab.body.id}/pay`, { property: P2, body: { method: "CASH" } })).status).toBeGreaterThanOrEqual(400);
    expect((await call(a.scash, "PATCH", `/bar/orders/${tab.body.id}/pay`, { property: SP, body: { method: "CASH" } })).status).toBeGreaterThanOrEqual(400);
    // the historical Bartender template keeps its broad abilities (no historical grant was changed)
    const legacy = await bar(a.legacy, [line(beer)], { clientRequestId: key() });
    expect(legacy.status).toBe(201);
    expect((await prep(legacy.body.id, a.legacy)).status).toBe(200);
  });

  // ------------------------------------------------------------------ notification
  it("a served drink notifies the waiter who took the order - and only them", async () => {
    const o = await bar(a.w1, [line(beer)], { clientRequestId: key() });
    await prep(o.body.id);
    await serve(o.body.id);
    const events = await withTenant(H.tenantId, (tx) => tx.eventLog.findMany({ where: { type: "bar_order.served", processedAt: null } }));
    const mine = events.filter((e) => (e.payload as any).barOrderId === o.body.id);
    expect(mine).toHaveLength(1);
    for (const e of events) await processOperationalEvent(e.type, H.tenantId, e.payload as Record<string, unknown>);
    const rows = await withTenant(H.tenantId, (tx) => tx.operationalNotification.findMany({ where: { resourceType: "bar_order", resourceId: o.body.id } }));
    expect(rows.map((r) => r.recipientUserId)).toEqual([a.w1.userId]);
    // replaying the same event does not notify twice
    await processOperationalEvent("bar_order.served", H.tenantId, mine[0].payload as Record<string, unknown>);
    expect(await withTenant(H.tenantId, (tx) => tx.operationalNotification.count({ where: { resourceType: "bar_order", resourceId: o.body.id } }))).toBe(1);
  });

  // ------------------------------------------------------------------ P5-05 manager
  it("the Bar manager sees real branch figures; blocks outside their keys are absent; other branches and roles are refused", async () => {
    const ops = await call(a.mgr, "GET", "/bar/operations", { property: P1 });
    expect(ops.status).toBe(200);
    expect(ops.body.service.openTabs).toBeGreaterThan(0);
    expect(typeof ops.body.today_sales.collected).toBe("number");
    expect(ops.body.cashiers).toBeUndefined(); // this manager holds no cashier key
    for (const who of [a.w1, a.prep, a.cash]) expect((await call(who, "GET", "/bar/operations", { property: P1 })).status).toBe(403);
    const annex = await call(a.mgr, "GET", "/bar/operations", { property: P2 });
    expect([200, 403, 404]).toContain(annex.status);
    if (annex.status === 200) expect(annex.body.service.openTabs).toBe(0); // the other branch's own (empty) figures, never this branch's
    expect((await call(a.mgr2, "GET", "/bar/operations", { property: P1 })).status).toBeGreaterThanOrEqual(400);
  });

  it("a standalone Bar organization runs the whole flow with no Accommodation or Restaurant", async () => {
    const o = await call(a.sw, "POST", "/bar/orders", { property: SP, body: { clientRequestId: key(), items: [line(sBeer, 2)] } });
    expect(o.status).toBe(201);
    expect((await call(a.scash, "POST", "/cashier-sessions", { property: SP, body: { businessUnitId: "bar", openingFloat: "0" } })).status).toBeLessThan(300);
    expect((await call(a.sprep, "PATCH", `/bar/orders/${o.body.id}/preparing`, { property: SP })).status).toBe(200);
    expect((await call(a.sprep, "PATCH", `/bar/orders/${o.body.id}/served`, { property: SP })).status).toBe(200);
    expect((await call(a.scash, "PATCH", `/bar/orders/${o.body.id}/pay`, { property: SP, body: { method: "CASH" } })).status).toBe(200);
    // the hotel organization's staff cannot see it
    expect((await call(a.prep, "GET", "/bar/display", { property: SP })).body?.tickets?.length ?? 0).toBe(0);
  });

  // ------------------------------------------------------------------ 3.2 bounded database failure
  it("database capacity failures are classified, answered with a controlled 503 and never end the process", async () => {
    // 1. classification and the HTTP mapping
    const pool = new Prisma.PrismaClientKnownRequestError("Timed out fetching a new connection from the connection pool", { code: "P2024", clientVersion: "x" });
    const tx = new Prisma.PrismaClientKnownRequestError("Transaction already closed", { code: "P2028", clientVersion: "x" });
    expect(classifyTransientDbError(pool)?.code).toBe("P2024");
    expect(classifyTransientDbError(tx)?.code).toBe("P2028");
    expect(classifyTransientDbError(new Error("boom"))).toBeNull();
    expect(classifyTransientDbError(new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "x" }))).toBeNull();
    const app = express();
    app.get("/pool", () => { throw pool; });
    app.get("/sync-bug", () => { throw new Error("a real bug"); });
    app.use(errorHandler);
    const s = await new Promise<Server>((resolve) => { const srv = app.listen(0, "127.0.0.1", () => resolve(srv)); });
    const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    const before = transientDbErrorStats().total;
    const r = await fetch(`${url}/pool`);
    expect(r.status).toBe(503);
    expect(r.headers.get("retry-after")).toBe("2");
    expect((await r.json()).code).toBe("DATABASE_BUSY");
    expect(transientDbErrorStats().total).toBe(before + 1);
    expect((await fetch(`${url}/sync-bug`)).status).toBe(500); // a genuine bug is still a 500, not disguised as "busy"
    await new Promise<void>((resolve) => s.close(() => resolve()));

    // 2. a REAL exhausted pool: one connection held, a second request times out with P2024, and the pool recovers afterwards
    const base = process.env.DATABASE_URL!;
    const tiny = new PrismaClient({ datasources: { db: { url: base + (base.includes("?") ? "&" : "?") + "connection_limit=1&pool_timeout=1" } } });
    try {
      let release!: () => void;
      const held = tiny.$transaction(async (t) => { await t.$queryRaw`SELECT 1`; await new Promise<void>((r2) => { release = r2; }); }, { timeout: 20000 });
      await new Promise((r2) => setTimeout(r2, 300));
      const err = await tiny.$queryRaw`SELECT 2`.then(() => null, (e: unknown) => e);
      expect(classifyTransientDbError(err)?.code).toBe("P2024");
      release();
      await held;
      expect(await tiny.$queryRaw`SELECT 3 AS n`).toBeTruthy(); // recovered
    } finally {
      await tiny.$disconnect();
    }
  });
});
