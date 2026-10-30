import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { authenticate } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { gateRouter } from "../../modules/businessUnits/businessUnitMiddleware.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import { DEFAULT_ROLE_RESOURCES, expandEffectiveResources, type Resource } from "../../modules/permissions/permissionCatalog.js";
import { assignRole, revokeAssignment } from "../../modules/staff/roleAssignmentService.js";
import { assertRefundAuthorized, RefundNotAuthorizedError } from "../../modules/payments/paymentService.js";
import kitchenRoutes from "../../modules/kitchen/kitchenRoutes.js";
import barOrderRoutes from "../../modules/bar/barOrderRoutes.js";
import roomStatusRoutes from "../../modules/housekeeping/roomStatusRoutes.js";
import myRoomsRoutes from "../../modules/housekeeping/myRoomsRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// Phase 1(b) — granular authorization, branch-aware operations, own-work. Real PostgreSQL, real RLS, the real
// middleware chain; nothing mocked. Kitchen/bar routers are mounted the way server.ts mounts them (kitchen behind its
// Restaurant gate, bar behind its own unit gate); the housekeeping router is ALSO mounted bare, to prove it no longer
// depends on the Accommodation wrapper for its branch isolation.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string;
  role: string;
}

async function login(tenantId: string, role: string, propertyId: string | null, withStaff = true): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = withStaff ? await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId }) : "";
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }), userId, staffId, role };
}

async function call(actor: Actor, method: string, path: string, opts: { property?: string; body?: object } = {}) {
  const h: Record<string, string> = { Authorization: `Bearer ${actor.token}` };
  if (opts.property) h["x-property-id"] = opts.property;
  if (opts.body) h["Content-Type"] = "application/json";
  const r = await fetch(`${baseUrl}${path}`, { method, headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return r.status;
}

async function defineRole(tenantId: string, key: string, resources: Resource[]) {
  await createCustomRole(tenantId, { key, name: key, scope: "ORGANIZATION" });
  await setRoleResources(tenantId, key, resources);
}

describe("Phase 1(b) — granular authorization (real Postgres, real middleware chain)", { timeout: 120_000 }, () => {
  let T: TestTenant;
  let P1: string;
  let P2: string;
  const A: Record<string, Actor> = {};
  let ownerUser: { userId: string; role: string; unrestricted: true };
  let S1: string;
  let S2: string;
  let counter = 0;

  async function order(propertyId: string, takenBy: string | null, opts: { status?: "PENDING" | "READY" | "PREPARING"; stationId?: string } = {}) {
    counter += 1;
    return withTenant(T.tenantId, (tx) =>
      tx.kitchenOrder.create({
        data: {
          tenantId: T.tenantId,
          propertyId,
          guestName: `Guest ${counter}`,
          status: opts.status ?? "PENDING",
          takenByStaffId: takenBy,
          items: { create: [{ tenantId: T.tenantId, quantity: 1, unitPrice: 100, stationId: opts.stationId ?? null }] },
        },
      }),
    ).then((o) => o.id);
  }

  async function room(propertyId: string, assignedTo: string | null, status: "DIRTY" | "CLEANING" | "INSPECTION" = "DIRTY") {
    counter += 1;
    const rt = await withTenant(T.tenantId, (tx) => tx.roomType.findFirst({ where: { propertyId } }));
    return withTenant(T.tenantId, (tx) =>
      tx.room.create({ data: { tenantId: T.tenantId, propertyId, roomTypeId: rt!.id, label: `R${counter}`, status, assignedToStaffId: assignedTo } }),
    ).then((r) => r.id);
  }

  beforeAll(async () => {
    T = await createTestTenant(2);
    [P1, P2] = T.propertyIds;
    for (const p of [P1, P2]) {
      await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, p);
      await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, p);
    }
    await installUnit(T.tenantId, "bar", "ACTIVE", undefined, P1);
    for (const p of [P1, P2]) await withTenant(T.tenantId, (tx) => tx.roomType.create({ data: { tenantId: T.tenantId, propertyId: p, name: "Std", basePrice: 1000 } }));

    const roles: [string, Resource[]][] = [
      ["NARROW_WAITER", ["restaurant.orders.take", "restaurant.tables.view"]],
      ["COOK", ["kitchen.orders.progress"]],
      ["LEGACY_WAITER", ["kitchen_orders"]],
      ["KMGR", ["kitchen_manage"]],
      ["SETTLER", ["restaurant.orders.settle"]],
      ["DISCOUNTER", ["restaurant.pos.discount"]],
      ["VOIDER", ["restaurant.pos.void"]],
      ["BAR_STAFF", ["bar.orders.view", "bar.orders.take", "bar.orders.settle"]],
      ["BAR_VIEWER", ["bar.orders.view"]],
      ["BAR_MGR", ["bar.orders.manage"]],
      ["HK_ATT", ["housekeeping.rooms.work"]],
      ["HK_SUP", ["housekeeping_assign", "housekeeping.rooms.inspect"]],
    ];
    for (const [k, r] of roles) await defineRole(T.tenantId, k, r);

    const ou = await createTestUser(T.tenantId, "OWNER");
    ownerUser = { userId: ou, role: "OWNER", unrestricted: true };
    A.owner = await login(T.tenantId, "OWNER", null, false);
    for (const [name, role, p] of [
      ["w1", "NARROW_WAITER", P1], ["w2", "NARROW_WAITER", P1], ["w3", "NARROW_WAITER", P2],
      ["cook1", "COOK", P1], ["cook2", "COOK", P1], ["cookFree", "COOK", P1],
      ["legacyW", "LEGACY_WAITER", P1], ["kmgr", "KMGR", P1], ["settler", "SETTLER", P1], ["discounter", "DISCOUNTER", P1], ["voider", "VOIDER", P1],
      ["barStaff", "BAR_STAFF", P1], ["barViewer", "BAR_VIEWER", P1], ["barMgr", "BAR_MGR", P1],
      ["hkAtt", "HK_ATT", P1], ["hkAtt2", "HK_ATT", P1], ["hkDefault", "HOUSEKEEPING", P1], ["hkSup", "HK_SUP", P1],
      ["gm1", "GM", P1], ["gm2", "GM", P2], ["laundry", "LAUNDRY", P1], ["multi", "NARROW_WAITER", P1],
    ] as [string, string, string][]) A[name] = await login(T.tenantId, role, p);
    // multi-branch login: narrow waiter at P1 + kitchen manager assignment at P2
    await assignRole(T.tenantId, ownerUser, A.multi.staffId, { roleKey: "KMGR", propertyId: P2 }, undefined);

    S1 = (await withTenant(T.tenantId, (tx) => tx.kitchenStation.create({ data: { tenantId: T.tenantId, propertyId: P1, name: "Grill", assignedStaffId: A.cook1.staffId } }))).id;
    S2 = (await withTenant(T.tenantId, (tx) => tx.kitchenStation.create({ data: { tenantId: T.tenantId, propertyId: P1, name: "Cold", assignedStaffId: A.cook2.staffId } }))).id;

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(gateRouter("restaurant", kitchenRoutes));
    app.use(gateRouter("bar", barOrderRoutes));
    app.use(gateRouter("accommodation", myRoomsRoutes));
    app.use(gateRouter("accommodation", roomStatusRoutes));
    // The same housekeeping router mounted WITHOUT the Accommodation wrapper, under /bare.
    const bare = express.Router();
    bare.use(roomStatusRoutes);
    app.use("/bare", bare);
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(500).json({ error: String(err) });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await destroyTestTenant(T.tenantId);
  });

  // ============================================================ 1. kitchen reads (SEC-05)
  it("kitchen READS need a kitchen/restaurant key: housekeeping and laundry are refused, order takers and managers are not", async () => {
    for (const path of ["/kitchen-orders", "/kitchen-stations", "/menu-items"]) {
      expect(await call(A.hkDefault, "GET", path, { property: P1 }), `hk ${path}`).toBe(403);
      expect(await call(A.laundry, "GET", path, { property: P1 }), `laundry ${path}`).toBe(403);
      // the waiter reads orders and the menu, but the kitchen's stations are not theirs
      expect(await call(A.w1, "GET", path, { property: P1 }), `waiter ${path}`).toBe(path === "/kitchen-stations" ? 403 : 200);
      expect(await call(A.gm1, "GET", path, { property: P1 }), `gm ${path}`).toBe(200);
    }
    const o = await order(P1, A.w1.staffId);
    expect(await call(A.hkDefault, "GET", `/kitchen-orders/${o}/balance`, { property: P1 })).toBe(403);
    expect(await call(A.w1, "GET", `/kitchen-orders/${o}/balance`, { property: P1 })).toBe(200);
  });

  it("a waiter SEES only their own orders (no other employee's guests, rooms or totals); the kitchen and cashiers see the branch", async () => {
    const mine = await order(P1, A.w1.staffId);
    const theirs = await order(P1, A.w2.staffId);
    const list = async (a: Actor) => {
      const r = await fetch(`${baseUrl}/kitchen-orders`, { headers: { Authorization: `Bearer ${a.token}`, "x-property-id": P1 } });
      return ((await r.json()) as { id: string }[]).map((o) => o.id);
    };
    const seenByW1 = await list(A.w1);
    expect(seenByW1).toContain(mine);
    expect(seenByW1).not.toContain(theirs);
    for (const a of [A.cook1, A.settler, A.kmgr, A.legacyW]) expect(await list(a), a.role).toEqual(expect.arrayContaining([mine, theirs]));
    expect(await call(A.w1, "GET", `/kitchen-orders/${theirs}/balance`, { property: P1 })).toBe(404);
    expect(await call(A.w1, "GET", `/kitchen-orders/${mine}/balance`, { property: P1 })).toBe(200);
    expect(await call(A.settler, "GET", `/kitchen-orders/${theirs}/balance`, { property: P1 })).toBe(200);
  });

  // ============================================================ 2. cross-property (kitchen)
  it("a P1 employee cannot modify P2 kitchen records through ANY mutation route (even with kitchen_manage)", async () => {
    const o3 = await order(P2, A.w3.staffId);
    const attempts: [string, string, object?][] = [
      ["PATCH", `/kitchen-orders/${o3}/hold`], ["PATCH", `/kitchen-orders/${o3}/resume`], ["PATCH", `/kitchen-orders/${o3}/start-preparing`],
      ["PATCH", `/kitchen-orders/${o3}/mark-ready`], ["PATCH", `/kitchen-orders/${o3}/mark-delivered`], ["PATCH", `/kitchen-orders/${o3}/cancel`],
      ["PATCH", `/kitchen-orders/${o3}/pay`, { method: "CASH" }], ["PATCH", `/kitchen-orders/${o3}/void`, { reason: "x" }],
      ["PATCH", `/kitchen-orders/${o3}/discount`, { discountPercent: 10 }], ["PATCH", `/kitchen-orders/${o3}/assign`, { staffId: A.kmgr.staffId }],
      ["PATCH", `/kitchen-orders/${o3}/transfer-table`, {}], ["PATCH", `/kitchen-orders/${o3}/merge`, { targetOrderId: o3 }],
      ["PATCH", `/kitchen-orders/${o3}/split`, { itemIds: ["x"] }], ["PATCH", `/kitchen-orders/${o3}/apply-promo`, {}],
      ["POST", `/kitchen-orders/${o3}/items`, { items: [] }], ["GET", `/kitchen-orders/${o3}/balance`],
    ];
    for (const who of ["kmgr", "gm1"]) {
      for (const [method, path, body] of attempts) {
        const s = await call(A[who], method, path, { property: P1, body });
        expect([404, 400], `${who} ${method} ${path} -> ${s}`).toContain(s); // 400 = refused as a malformed body BEFORE touching data; never 200
        if (method === "GET" || body === undefined || s === 404) expect(s, `${who} ${method} ${path}`).not.toBe(200);
      }
    }
    // Nothing changed.
    const after = await withTenant(T.tenantId, (tx) => tx.kitchenOrder.findUniqueOrThrow({ where: { id: o3 } }));
    expect(after.status).toBe("PENDING");
    // A P2 manager can act on it.
    expect(await call(A.gm2, "PATCH", `/kitchen-orders/${o3}/hold`, { property: P2 })).toBe(200);
  });

  it("naming another branch in the header is refused for a branch-restricted login; an unrestricted Owner is still bound to the header it names", async () => {
    const o3 = await order(P2, A.w3.staffId);
    expect(await call(A.kmgr, "PATCH", `/kitchen-orders/${o3}/hold`, { property: P2 })).toBe(403);
    expect(await call(A.owner, "PATCH", `/kitchen-orders/${o3}/hold`, { property: P1 })).toBe(404);
    expect(await call(A.owner, "PATCH", `/kitchen-orders/${o3}/hold`, { property: P2 })).toBe(200); // compatible Owner workflow
  });

  it("option creation (a route that had no branch context) is bound to the branch and the menu item's own branch", async () => {
    const cat2 = await withTenant(T.tenantId, (tx) => tx.menuCategory.create({ data: { tenantId: T.tenantId, propertyId: P2, name: "Mains" } }));
    const cat1 = await withTenant(T.tenantId, (tx) => tx.menuCategory.create({ data: { tenantId: T.tenantId, propertyId: P1, name: "Mains" } }));
    const item2 = await withTenant(T.tenantId, (tx) => tx.menuItem.create({ data: { tenantId: T.tenantId, propertyId: P2, categoryId: cat2.id, name: "Stew", price: 10 } }));
    const item1 = await withTenant(T.tenantId, (tx) => tx.menuItem.create({ data: { tenantId: T.tenantId, propertyId: P1, categoryId: cat1.id, name: "Stew", price: 10 } }));
    expect(await call(A.gm1, "POST", "/menu-items/option-groups", { property: P1, body: { menuItemId: item2.id, name: "Size", minSelect: 0, maxSelect: 1 } })).toBe(404);
    expect(await call(A.gm1, "POST", "/menu-items/option-groups", { property: P1, body: { menuItemId: item1.id, name: "Size", minSelect: 0, maxSelect: 1 } })).toBe(201);
    const group2 = await withTenant(T.tenantId, (tx) => tx.menuItemOptionGroup.create({ data: { tenantId: T.tenantId, menuItemId: item2.id, name: "G", minSelect: 0, maxSelect: 1 } }));
    expect(await call(A.gm1, "POST", "/menu-items/options", { property: P1, body: { groupId: group2.id, name: "Large", priceDelta: 1 } })).toBe(404);
  });

  // ============================================================ 3. own order vs another's
  it("a narrow waiter acts only on orders they took; the legacy order-taker keeps any-order hold/resume; a manager acts on any", async () => {
    const mine = await order(P1, A.w1.staffId);
    const theirs = await order(P1, A.w2.staffId);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${mine}/hold`, { property: P1 })).toBe(200);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${mine}/resume`, { property: P1 })).toBe(200);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${theirs}/hold`, { property: P1 })).toBe(404);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${theirs}/cancel`, { property: P1 })).toBe(404);
    expect(await call(A.legacyW, "PATCH", `/kitchen-orders/${theirs}/hold`, { property: P1 })).toBe(200); // compat: unchanged
    expect(await call(A.kmgr, "PATCH", `/kitchen-orders/${theirs}/resume`, { property: P1 })).toBe(200);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${mine}/cancel`, { property: P1 })).toBe(200);
  });

  it("the waiter can mark their OWN order delivered, not another waiter's", async () => {
    const mine = await order(P1, A.w1.staffId, { status: "READY" });
    const theirs = await order(P1, A.w2.staffId, { status: "READY" });
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${theirs}/mark-delivered`, { property: P1 })).toBe(404);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${mine}/mark-delivered`, { property: P1 })).toBe(200);
  });

  // ============================================================ 4. money boundaries
  it("taking orders grants no settlement, discount, void or refund; each financial key is separate", async () => {
    const o = await order(P1, A.w1.staffId);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${o}/pay`, { property: P1, body: { method: "CASH" } })).toBe(403);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${o}/split`, { property: P1, body: { itemIds: ["x"] } })).toBe(403);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${o}/discount`, { property: P1, body: { discountPercent: 10 } })).toBe(403);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${o}/apply-promo`, { property: P1, body: {} })).toBe(403);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${o}/void`, { property: P1, body: { reason: "x" } })).toBe(403);
    expect(await call(A.w1, "PATCH", `/kitchen-orders/${o}/assign`, { property: P1, body: { staffId: A.w1.staffId } })).toBe(403);
    // Each narrow financial key passes ITS gate only (a 4xx other than 403 means the gate admitted the request).
    const gate = async (a: Actor, path: string, body: object) => (await call(a, "PATCH", `/kitchen-orders/${o}/${path}`, { property: P1, body })) !== 403;
    expect(await gate(A.settler, "pay", { method: "CASH" })).toBe(true);
    expect(await gate(A.settler, "void", { reason: "x" })).toBe(false);
    expect(await gate(A.settler, "discount", { discountPercent: 5 })).toBe(false);
    expect(await gate(A.discounter, "discount", { discountPercent: 5 })).toBe(true);
    expect(await gate(A.discounter, "pay", { method: "CASH" })).toBe(false);
    expect(await gate(A.voider, "void", { reason: "x" })).toBe(true);
    expect(await gate(A.voider, "pay", { method: "CASH" })).toBe(false);
    expect(await gate(A.kmgr, "pay", { method: "CASH" })).toBe(true); // compat: the legacy broad key keeps every power it had
    expect(await gate(A.kmgr, "void", { reason: "x" })).toBe(true);
  });

  it("refund authority is separate from order work and from settlement (record-unit and branch aware)", async () => {
    for (const a of [A.w1, A.settler, A.discounter, A.voider, A.kmgr]) {
      await expect(assertRefundAuthorized(T.tenantId, a.role, "restaurant", { userId: a.userId, propertyId: P1 }), a.role).rejects.toBeInstanceOf(RefundNotAuthorizedError);
    }
    await expect(assertRefundAuthorized(T.tenantId, A.gm1.role, "restaurant", { userId: A.gm1.userId, propertyId: P1 })).resolves.toBeUndefined();
  });

  // ============================================================ 5. kitchen stations
  it("kitchen workers progress only the orders of their own station; an unassigned worker and a supervisor are not limited", async () => {
    const grill = await order(P1, A.w1.staffId, { stationId: S1 });
    const cold = await order(P1, A.w1.staffId, { stationId: S2 });
    expect(await call(A.cook1, "PATCH", `/kitchen-orders/${cold}/start-preparing`, { property: P1 })).toBe(404);
    expect(await call(A.cook1, "PATCH", `/kitchen-orders/${grill}/start-preparing`, { property: P1 })).toBe(200);
    expect(await call(A.cook2, "PATCH", `/kitchen-orders/${grill}/mark-ready`, { property: P1 })).toBe(404);
    expect(await call(A.cookFree, "PATCH", `/kitchen-orders/${cold}/start-preparing`, { property: P1 })).toBe(200);
    const sup = await order(P1, A.w1.staffId, { stationId: S2 });
    expect(await call(A.kmgr, "PATCH", `/kitchen-orders/${sup}/start-preparing`, { property: P1 })).toBe(200);
    // A cook cannot take orders, settle or void just because they can cook.
    expect(await call(A.cook1, "PATCH", `/kitchen-orders/${grill}/pay`, { property: P1, body: { method: "CASH" } })).toBe(403);
    expect(await call(A.cook1, "PATCH", `/kitchen-orders/${grill}/hold`, { property: P1 })).toBe(403);
  });

  // ============================================================ 6. bar
  it("bar: taking and settling are separate from void/discount/supervision; a view-only login can no longer change orders", async () => {
    const b = await withTenant(T.tenantId, (tx) => tx.barOrder.create({ data: { tenantId: T.tenantId, propertyId: P1, staffId: A.barStaff.staffId } }));
    const gate = async (a: Actor, path: string, body: object = {}) => (await call(a, "PATCH", `/bar/orders/${b.id}/${path}`, { property: P1, body })) !== 403;
    expect(await gate(A.barStaff, "pay", { method: "CASH" })).toBe(true);
    expect(await gate(A.barStaff, "hold")).toBe(true);
    expect(await gate(A.barStaff, "void", { reason: "x" })).toBe(false);
    expect(await gate(A.barStaff, "discount", { discountPercent: 5 })).toBe(false);
    expect(await gate(A.barStaff, "merge", { targetOrderId: b.id })).toBe(false);
    expect(await gate(A.barViewer, "hold")).toBe(false); // was gated by the READ key
    expect(await gate(A.barViewer, "pay", { method: "CASH" })).toBe(false);
    expect(await gate(A.barMgr, "pay", { method: "CASH" })).toBe(true); // compat: manage implies take+settle
    expect(await gate(A.barMgr, "void", { reason: "x" })).toBe(true);
    // A restaurant-only permission grants no Bar administration.
    expect(await call(A.kmgr, "GET", "/bar/orders", { property: P1 })).toBe(403);
    expect(await call(A.kmgr, "PATCH", `/bar/orders/${b.id}/pay`, { property: P1, body: { method: "CASH" } })).toBe(403);
  });

  // ============================================================ 7. housekeeping + own rooms
  it("housekeeper at P1 cannot change a P2 room, through the gated router AND through the router mounted bare", async () => {
    const r2 = await room(P2, A.hkDefault.staffId);
    expect(await call(A.hkDefault, "PATCH", `/rooms/${r2}/start-cleaning`, { property: P1 })).toBe(404);
    expect(await call(A.hkDefault, "PATCH", `/bare/rooms/${r2}/start-cleaning`, { property: P1 })).toBe(404);
    expect(await call(A.hkDefault, "PATCH", `/bare/rooms/${r2}/flag-out-of-order`, { property: P1, body: { reason: "x" } })).toBe(404);
    expect(await call(A.hkSup, "PATCH", `/bare/rooms/${r2}/assign`, { property: P1, body: { staffId: A.hkDefault.staffId } })).toBe(404);
    const unchanged = await withTenant(T.tenantId, (tx) => tx.room.findUniqueOrThrow({ where: { id: r2 } }));
    expect(unchanged.status).toBe("DIRTY");
  });

  it("room attendants: default role unchanged; strict attendant works only on own rooms; nobody inspects their own work", async () => {
    const own = await room(P1, A.hkAtt.staffId);
    const other = await room(P1, A.hkAtt2.staffId);
    // strict attendant (housekeeping.rooms.work only)
    expect(await call(A.hkAtt, "PATCH", `/rooms/${other}/my/start-cleaning`, { property: P1 })).toBe(404);
    expect(await call(A.hkAtt, "PATCH", `/rooms/${own}/my/start-cleaning`, { property: P1 })).toBe(200);
    expect(await call(A.hkAtt, "PATCH", `/rooms/${own}/my/submit-for-inspection`, { property: P1 })).toBe(200);
    expect(await call(A.hkAtt, "PATCH", `/rooms/${other}/start-cleaning`, { property: P1 })).toBe(403); // no broad key
    expect(await call(A.hkAtt, "PATCH", `/rooms/${own}/pass-inspection`, { property: P1 })).toBe(403); // no inspect key
    // default HOUSEKEEPING: broad routes still work (compat) but self-inspection is refused
    const mine = await room(P1, A.hkDefault.staffId, "INSPECTION");
    const someoneElses = await room(P1, A.hkAtt2.staffId, "INSPECTION");
    const unassigned = await room(P1, null, "INSPECTION");
    expect(await call(A.hkDefault, "PATCH", `/rooms/${mine}/pass-inspection`, { property: P1 })).toBe(403);
    expect(await call(A.hkDefault, "PATCH", `/rooms/${mine}/fail-inspection`, { property: P1 })).toBe(403);
    expect(await call(A.hkDefault, "PATCH", `/rooms/${someoneElses}/pass-inspection`, { property: P1 })).toBe(200);
    expect(await call(A.hkDefault, "PATCH", `/rooms/${unassigned}/pass-inspection`, { property: P1 })).toBe(200);
    // supervisor (housekeeping_assign) is exempt: explicit supervisor-level policy, the small-hotel case
    const supOwn = await room(P1, A.hkSup.staffId, "INSPECTION");
    expect(await call(A.hkSup, "PATCH", `/rooms/${supOwn}/pass-inspection`, { property: P1 })).toBe(200);
  });

  // ============================================================ 8. branch required + compat
  it("a login with several branches must name the branch for WRITES; reads default to the primary branch; single-branch logins are unaffected", async () => {
    const o3 = await order(P2, A.w3.staffId);
    expect(await call(A.multi, "PATCH", `/kitchen-orders/${o3}/hold`)).toBe(400); // ambiguous: refused, nothing changed
    expect(await call(A.multi, "PATCH", `/kitchen-orders/${o3}/hold`, { property: P2 })).toBe(200); // KMGR assignment at P2
    expect(await call(A.multi, "GET", "/kitchen-orders")).toBe(200); // read defaults to the primary branch
    const o1 = await order(P1, A.w1.staffId);
    expect(await call(A.kmgr, "PATCH", `/kitchen-orders/${o1}/hold`)).toBe(200); // single-branch legacy client, no header
    // the narrow waiter role of 'multi' does NOT travel to P2's orders it did not take, nor the manager role to P1
    const o1b = await order(P1, A.w1.staffId);
    expect(await call(A.multi, "PATCH", `/kitchen-orders/${o1b}/hold`, { property: P1 })).toBe(404); // own-only at P1 (waiter), not manager
  });

  it("revoking an assignment mid-session removes the power on the next request, keeping the primary role", async () => {
    const x = A.w1;
    await assignRole(T.tenantId, ownerUser, x.staffId, { roleKey: "SETTLER", propertyId: P1 }, undefined);
    const o = await order(P1, x.staffId);
    expect(await call(x, "PATCH", `/kitchen-orders/${o}/pay`, { property: P1, body: { method: "CASH" } })).not.toBe(403);
    const row = await withTenant(T.tenantId, (tx) => tx.userRoleAssignment.findFirstOrThrow({ where: { userId: x.userId, roleKey: "SETTLER", status: "ACTIVE" } }));
    await revokeAssignment(T.tenantId, ownerUser, row.id, "test", undefined);
    expect(await call(x, "PATCH", `/kitchen-orders/${o}/pay`, { property: P1, body: { method: "CASH" } })).toBe(403);
    expect(await call(x, "PATCH", `/kitchen-orders/${o}/hold`, { property: P1 })).toBe(200); // primary narrow role intact
  });

  // ============================================================ 9. tenant isolation
  it("another organization cannot reach this one's kitchen records", async () => {
    const U = await createTestTenant(1);
    try {
      await installUnit(U.tenantId, "restaurant", "ACTIVE", undefined, U.propertyIds[0]);
      const stranger = await login(U.tenantId, "OWNER", null, false);
      const o = await order(P1, A.w1.staffId);
      expect(await call(stranger, "PATCH", `/kitchen-orders/${o}/hold`, { property: U.propertyIds[0] })).toBe(404);
      expect(await call(stranger, "GET", `/kitchen-orders/${o}/balance`, { property: U.propertyIds[0] })).toBe(404);
    } finally {
      await destroyTestTenant(U.tenantId);
    }
  });

  // ============================================================ 10. compatibility of implications
  it("legacy implications give existing roles exactly their old powers and no new financial authority", () => {
    const NEW = ["restaurant.orders.take", "restaurant.orders.settle", "kitchen.orders.progress", "bar.orders.take", "bar.orders.settle", "coffeeShop.orders.take", "coffeeShop.orders.settle", "housekeeping.rooms.work", "housekeeping.rooms.inspect", "maintenance.tasks.work"];
    const gained = (role: string) => NEW.filter((k) => expandEffectiveResources(DEFAULT_ROLE_RESOURCES[role] ?? []).has(k as Resource)).sort();
    expect(gained("FRONT_DESK")).toEqual(["maintenance.tasks.work", "restaurant.orders.take"]); // kitchen_orders + maintenance_report only: no settle / progress
    expect(gained("KITCHEN")).toEqual(["kitchen.orders.progress", "restaurant.orders.settle", "restaurant.orders.take"]);
    expect(gained("HOUSEKEEPING")).toEqual(["housekeeping.rooms.inspect", "housekeeping.rooms.work", "maintenance.tasks.work"]);
    expect(gained("LAUNDRY")).toEqual([]);
    expect(gained("SECURITY")).toEqual(["maintenance.tasks.work"]); // maintenance_report holders: the own-task key already existed in WP-8C as maintenance_report
    expect(gained("ACCOUNTING")).toEqual([]);
    // Narrow keys imply nothing (no accidental broadening through a chain of implications).
    // (P2-01: a unit's settle key additionally implies opening/closing that unit's own cashier session — nothing else.)
    const SETTLE = ["restaurant.orders.settle", "bar.orders.settle", "coffeeShop.orders.settle"];
    // Phase 5: bar.orders.take now also names the two sub-abilities it always had - preparing/serving (bar.orders.progress) and acting on an
    // order you took (bar.orders.takeOwn). Both are implied by take so no existing role gains or loses anything, and neither is financial.
    const IMPLIED = (k: string): string[] => (k === "bar.orders.take" ? ["bar.orders.progress", "bar.orders.takeOwn"] : []);
    for (const k of NEW) expect([...expandEffectiveResources([k])].sort(), k).toEqual((SETTLE.includes(k) ? ["cashier.session.close", "cashier.session.open", "operatingDay.view", k] : [k, ...IMPLIED(k)]).sort());
    // The new narrow Bar keys imply nothing at all, and holding them never yields a financial or supervisory key.
    for (const k of ["bar.orders.takeOwn", "bar.orders.progress"]) {
      expect([...expandEffectiveResources([k])], k).toEqual([k]);
      const held = expandEffectiveResources([k]);
      for (const f of ["bar.orders.settle", "bar.orders.take", "bar.orders.manage", "bar.pos.void", "bar.pos.discount", "bar.pos.refund", "payments", "payments.refund", "cashier.session.open"]) expect(held.has(f as Resource), `${k} must not give ${f}`).toBe(false);
    }
    // Order-taking never implies a financial key.
    const takers = expandEffectiveResources(["kitchen_orders", "bar.orders.view"]);
    for (const k of ["restaurant.orders.settle", "restaurant.pos.void", "restaurant.pos.discount", "restaurant.pos.refund", "payments", "payments.refund", "bar.orders.settle"]) expect(takers.has(k as Resource), k).toBe(false);
  });
});

describe("Phase 1(b) — standalone Business Units stay independent (real Postgres)", { timeout: 120_000 }, () => {
  const tenants: TestTenant[] = [];
  let srv: Server;
  let base = "";
  const cases: { name: string; units: string[]; kitchen: boolean; bar: boolean; rooms: boolean }[] = [
    { name: "accommodation-only", units: ["accommodation"], kitchen: false, bar: false, rooms: true },
    { name: "restaurant-only", units: ["restaurant"], kitchen: true, bar: false, rooms: false },
    { name: "bar-only", units: ["bar"], kitchen: false, bar: true, rooms: false },
    { name: "restaurant+bar", units: ["restaurant", "bar"], kitchen: true, bar: true, rooms: false },
    { name: "accommodation+restaurant+bar", units: ["accommodation", "restaurant", "bar"], kitchen: true, bar: true, rooms: true },
  ];
  const actors: Record<string, Actor> = {};
  let split: { tenant: TestTenant; restaurantBranch: Actor; hotelBranch: Actor; P1: string; P2: string };

  beforeAll(async () => {
    for (const c of cases) {
      const t = await createTestTenant(1);
      tenants.push(t);
      for (const u of c.units) await installUnit(t.tenantId, u, "ACTIVE", undefined, t.propertyIds[0]);
      actors[c.name] = await login(t.tenantId, "GM", t.propertyIds[0]);
    }
    const t = await createTestTenant(2);
    tenants.push(t);
    await installUnit(t.tenantId, "restaurant", "ACTIVE", undefined, t.propertyIds[0]);
    await installUnit(t.tenantId, "accommodation", "ACTIVE", undefined, t.propertyIds[1]);
    split = { tenant: t, P1: t.propertyIds[0], P2: t.propertyIds[1], restaurantBranch: await login(t.tenantId, "GM", t.propertyIds[0]), hotelBranch: await login(t.tenantId, "GM", t.propertyIds[1]) };
    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(gateRouter("restaurant", kitchenRoutes));
    app.use(gateRouter("bar", barOrderRoutes));
    app.use(gateRouter("accommodation", myRoomsRoutes));
    await new Promise<void>((resolve) => {
      srv = app.listen(0, "127.0.0.1", () => resolve());
    });
    base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  });
  afterAll(async () => {
    await new Promise<void>((resolve) => srv.close(() => resolve()));
    for (const t of tenants) await destroyTestTenant(t.tenantId);
  });
  const hit = async (a: Actor, path: string, property?: string) => {
    const r = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${a.token}`, ...(property ? { "x-property-id": property } : {}) } });
    return r.status;
  };

  for (const c of cases) {
    it(`${c.name}: each unit's operations are reachable exactly when that unit is installed`, async () => {
      const a = actors[c.name];
      expect((await hit(a, "/kitchen-orders")) === 200).toBe(c.kitchen);
      expect((await hit(a, "/bar/orders")) === 200).toBe(c.bar);
      expect((await hit(a, "/rooms/mine")) !== 403 && (await hit(a, "/rooms/mine")) !== 404).toBe(c.rooms);
    });
  }

  it("multiple properties with different units: the restaurant branch has no hotel operations and vice versa", async () => {
    expect(await hit(split.restaurantBranch, "/kitchen-orders", split.P1)).toBe(200);
    expect(await hit(split.restaurantBranch, "/rooms/mine", split.P1)).toBe(403);
    expect(await hit(split.hotelBranch, "/kitchen-orders", split.P2)).toBe(403);
    expect(await hit(split.hotelBranch, "/rooms/mine", split.P2)).not.toBe(403);
  });
});
