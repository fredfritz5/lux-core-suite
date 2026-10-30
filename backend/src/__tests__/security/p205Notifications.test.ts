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
import { assignRole, revokeAssignment } from "../../modules/staff/roleAssignmentService.js";
import { syncWorkAssignmentForEntity } from "../../modules/workAssignments/workAssignmentService.js";
import { submitForInspection } from "../../modules/housekeeping/roomStatusService.js";
import { markReady } from "../../modules/kitchen/kitchenService.js";
import { notifyUser, processOperationalEvent } from "../../modules/notifications/operationalNotificationService.js";
import operationalNotificationRoutes from "../../modules/notifications/operationalNotificationRoutes.js";
import approvalRoutes from "../../modules/approvals/approvalRoutes.js";
import cashierSessionRoutes from "../../modules/cashierSessions/cashierSessionRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P2-05 operational notifications on real PostgreSQL: correct recipients from LIVE authority, atomicity with the business
// change, deduplication, per-person inbox, and loss of access to a target after a revocation.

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

describe("P2-05 operational notifications (real Postgres)", { timeout: 240_000 }, () => {
  let H: TestTenant; // 2 branches: accommodation + restaurant @P1, restaurant @P2
  let R: TestTenant; // restaurant only
  let U: TestTenant;
  let P1: string;
  let P2: string;
  const a: Record<string, Actor> = {};
  const owner = { userId: "", role: "OWNER", unrestricted: true as const };

  // Plays the part of the domain-event consumer for this tenant: hands every not-yet-processed outbox event to the same
  // function the production subscriber calls.
  async function drain(tenantId: string) {
    const events = await withTenant(tenantId, (tx) => tx.eventLog.findMany({ where: { processedAt: null }, orderBy: { createdAt: "asc" } }));
    let created = 0;
    for (const e of events) created += await processOperationalEvent(e.type, tenantId, e.payload as Record<string, unknown>);
    await withTenant(tenantId, (tx) => tx.eventLog.updateMany({ where: { id: { in: events.map((e) => e.id) } }, data: { processedAt: new Date() } }));
    return { events, created };
  }
  const inbox = async (who: Actor, extra = "") => (await call(who, "GET", `/my-notifications?limit=100${extra}`)).body;
  const countOf = async (who: Actor, type: string) => (await inbox(who)).items.filter((n: any) => n.type === type).length;

  beforeAll(async () => {
    H = await createTestTenant(2);
    R = await createTestTenant(1);
    U = await createTestTenant(1);
    [P1, P2] = H.propertyIds;
    await installUnit(H.tenantId, "accommodation", "ACTIVE", undefined, P1);
    for (const p of [P1, P2]) await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, p);
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);
    for (const t of [H, R]) {
      await defineRole(t.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
      await defineRole(t.tenantId, "MGR_R", ["restaurant.pos.refund", "restaurant.orders.settle"]);
      await defineRole(t.tenantId, "CASH_REVIEWER", ["cashier.session.review", "cashier.session.view"]);
    }
    await defineRole(H.tenantId, "INSPECTOR", ["housekeeping.rooms.inspect"]);
    await defineRole(H.tenantId, "CLEANER", ["housekeeping.rooms.work"]);
    await defineRole(H.tenantId, "WAITER", ["restaurant.orders.take"]);
    await defineRole(H.tenantId, "NOBODY", ["maintenance_report"]);
    owner.userId = await createTestUser(H.tenantId, "OWNER");
    a.cashier = await login(H.tenantId, "CASHIER_R", P1);
    a.mgr = await login(H.tenantId, "MGR_R", P1);
    a.mgr2 = await login(H.tenantId, "MGR_R", P1);
    a.mgrP2 = await login(H.tenantId, "MGR_R", P2);
    a.gm1 = await login(H.tenantId, "GM", P1);
    a.gm2 = await login(H.tenantId, "GM", P2);
    a.reviewer = await login(H.tenantId, "CASH_REVIEWER", P1);
    a.reviewerP2 = await login(H.tenantId, "CASH_REVIEWER", P2);
    a.inspector = await login(H.tenantId, "INSPECTOR", P1);
    a.inspectorP2 = await login(H.tenantId, "INSPECTOR", P2);
    a.cleaner = await login(H.tenantId, "CLEANER", P1);
    a.cleaner2 = await login(H.tenantId, "CLEANER", P1);
    a.waiter = await login(H.tenantId, "WAITER", P1);
    a.waiter2 = await login(H.tenantId, "WAITER", P1);
    a.assigned = await login(H.tenantId, "NOBODY", P1); // authority only through an assignment (revocable)
    await assignRole(H.tenantId, owner, a.assigned.staffId, { roleKey: "MGR_R", propertyId: P1 }, undefined);
    a.rCashier = await login(R.tenantId, "CASHIER_R", R.propertyIds[0]);
    a.rMgr = await login(R.tenantId, "MGR_R", R.propertyIds[0]);
    a.rReviewer = await login(R.tenantId, "CASH_REVIEWER", R.propertyIds[0]);
    a.stranger = await login(U.tenantId, "OWNER", null);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(operationalNotificationRoutes);
    app.use(approvalRoutes);
    app.use(cashierSessionRoutes);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 200_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, R, U]) {
      await withTenant(t.tenantId, async (tx) => {
        await tx.kitchenOrder.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.workAssignment.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.payment.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.cashierSession.deleteMany({ where: { tenantId: t.tenantId } });
      }).catch(() => undefined);
      await destroyTestTenant(t.tenantId);
    }
  }, 120_000);

  // ------------------------------------------------------------------ approvals
  it("a new approval request notifies exactly the people who can decide it at that branch and unit - not the requester, not other units, not other branches", async () => {
    const p = await withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 250, method: "CASH", status: "COMPLETED" } }));
    const req = await call(a.cashier, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: p.id, reason: "customer returned the dish" } });
    expect(req.status).toBe(201);
    const first = await drain(H.tenantId);
    expect(first.events.map((e) => e.type)).toContain("approval.requested");
    for (const who of [a.mgr, a.mgr2, a.gm1, a.assigned]) expect(await countOf(who, "approval.requested"), who.userId).toBe(1);
    for (const who of [a.cashier, a.mgrP2, a.gm2, a.reviewer, a.waiter, a.stranger]) expect(await countOf(who, "approval.requested"), who.userId).toBe(0);
    const n = (await inbox(a.mgr)).items.find((x: any) => x.type === "approval.requested");
    expect(n.target).toEqual({ type: "approval_request", id: req.body.id });
    expect(n.canOpen).toBe(true);
    expect(n.body).not.toMatch(/250|customer|returned/); // no amounts or free text copied into the message
    // the very same event delivered again (consumer retry / duplicate) creates nothing new
    for (const e of first.events) expect(await processOperationalEvent(e.type, H.tenantId, e.payload as any)).toBe(0);
    expect(await countOf(a.mgr, "approval.requested")).toBe(1);

    // the decision goes straight back to the requester, in the decision's own transaction
    expect((await call(a.mgr, "POST", `/approvals/${req.body.id}/approve`, { body: {} })).status).toBe(200);
    expect(await countOf(a.cashier, "approval.approved")).toBe(1);
    expect(await countOf(a.mgr2, "approval.approved")).toBe(0);

    // revocation: the assignment-only approver loses authority; the notification no longer opens the target
    const row = await withTenant(H.tenantId, (tx) => tx.userRoleAssignment.findFirstOrThrow({ where: { userId: a.assigned.userId, status: "ACTIVE" } }));
    await revokeAssignment(H.tenantId, owner, row.id, "left the team", undefined);
    const after = (await inbox(a.assigned)).items.find((x: any) => x.type === "approval.requested");
    expect(after.canOpen).toBe(false);
    expect(after.target).toBeNull();
    expect(after.body).toBe("You no longer have access to this item.");
    expect((await inbox(a.mgr)).items.find((x: any) => x.type === "approval.requested").canOpen).toBe(true);
  });

  // ------------------------------------------------------------------ atomicity
  it("a notification never outlives a rolled-back transaction, and a rolled-back business event never reaches the consumer", async () => {
    await expect(
      withTenant(H.tenantId, async (tx) => {
        await notifyUser(tx, { tenantId: H.tenantId, propertyId: P1, recipientUserId: a.mgr.userId, type: "test.rollback", title: "x", body: "y", dedupeKey: "rollback-1" });
        throw new Error("business operation failed");
      }),
    ).rejects.toThrow("business operation failed");
    expect(await countOf(a.mgr, "test.rollback")).toBe(0);
    // an approval request that fails (duplicate) leaves no second event behind
    const p = await withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 99, method: "CASH", status: "COMPLETED" } }));
    await drain(H.tenantId);
    expect((await call(a.cashier, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: p.id, reason: "first request" } })).status).toBe(201);
    expect((await call(a.cashier, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: p.id, reason: "second request" } })).status).toBe(409);
    const evs = await drain(H.tenantId);
    expect(evs.events.filter((e) => e.type === "approval.requested").length).toBe(1);
  });

  // ------------------------------------------------------------------ assigned work
  it("assigned work reaches the assignee (only), a reassignment tells the previous assignee, an update for the same person is not news", async () => {
    const sync = (staffId: string | null) =>
      withTenant(H.tenantId, (tx) => syncWorkAssignmentForEntity(tx, { tenantId: H.tenantId, propertyId: P1, businessUnitId: "accommodation", assignedEntityType: "room", assignedEntityId: "room-fixture-1", staffId, priority: "HIGH" }));
    const a1 = await sync(a.cleaner.staffId);
    expect(await countOf(a.cleaner, "work.assigned")).toBe(1);
    expect(await countOf(a.cleaner2, "work.assigned")).toBe(0);
    expect(await countOf(a.inspector, "work.assigned")).toBe(0);
    const n = (await inbox(a.cleaner)).items.find((x: any) => x.type === "work.assigned");
    expect(n.body).toContain("high priority");
    // Phase 3 adds entityType so the web can open the right screen (My Rooms / My Jobs).
    expect(n.target).toEqual({ type: "work_assignment", id: a1!.id, entityType: "room" });
    await sync(a.cleaner.staffId); // same person again: no new notification
    expect(await countOf(a.cleaner, "work.assigned")).toBe(1);
    await sync(a.cleaner2.staffId); // handed to someone else
    expect(await countOf(a.cleaner2, "work.assigned")).toBe(1);
    expect(await countOf(a.cleaner, "work.reassigned")).toBe(1);
    // the old assignee can no longer open the task; the new one can
    expect((await inbox(a.cleaner)).items.find((x: any) => x.type === "work.assigned").canOpen).toBe(false);
    expect((await inbox(a.cleaner2)).items.find((x: any) => x.type === "work.assigned").canOpen).toBe(true);
  });

  // ------------------------------------------------------------------ rooms
  it("a room submitted for inspection notifies inspectors at THAT branch only", async () => {
    const rt = await withTenant(H.tenantId, (tx) => tx.roomType.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Std", basePrice: 1000 } }));
    const room = await withTenant(H.tenantId, (tx) => tx.room.create({ data: { tenantId: H.tenantId, propertyId: P1, roomTypeId: rt.id, label: "R7", status: "CLEANING" } }));
    await drain(H.tenantId);
    await submitForInspection(H.tenantId, room.id, P1);
    await drain(H.tenantId);
    expect(await countOf(a.inspector, "room.awaiting_inspection")).toBe(1);
    expect(await countOf(a.gm1, "room.awaiting_inspection")).toBeLessThanOrEqual(1); // GM may hold the inspect key by default
    for (const who of [a.inspectorP2, a.cleaner, a.waiter, a.mgr, a.stranger]) expect(await countOf(who, "room.awaiting_inspection"), who.userId).toBe(0);
    const n = (await inbox(a.inspector)).items.find((x: any) => x.type === "room.awaiting_inspection");
    expect(n.body).toContain("R7");
    expect(n.target).toEqual({ type: "room", id: room.id });
  });

  // ------------------------------------------------------------------ restaurant order ready
  it("a ready kitchen order notifies the waiter who took it - not the other waiters", async () => {
    const order = await withTenant(H.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, guestName: "Table 4", status: "PREPARING", takenByStaffId: a.waiter.staffId } }));
    await drain(H.tenantId);
    await markReady(H.tenantId, order.id, P1);
    await drain(H.tenantId);
    expect(await countOf(a.waiter, "kitchen_order.ready")).toBe(1);
    for (const who of [a.waiter2, a.cashier, a.mgr, a.gm1]) expect(await countOf(who, "kitchen_order.ready"), who.userId).toBe(0);
    const n = (await inbox(a.waiter)).items.find((x: any) => x.type === "kitchen_order.ready");
    expect(n.body).not.toContain("Table 4"); // the guest label is not copied into the message
    expect(n.canOpen).toBe(true);
    // an order nobody "took" produces no notification (nothing is guessed)
    const orphan = await withTenant(H.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: H.tenantId, propertyId: P1, guestName: "Walk-in", status: "PREPARING" } }));
    await markReady(H.tenantId, orphan.id, P1);
    const d = await drain(H.tenantId);
    expect(d.created).toBe(0);
  });

  // ------------------------------------------------------------------ cashier discrepancy; standalone unit
  it("a cash variance notifies reviewers of that branch and unit, never the cashier; works for a Restaurant-only organization", async () => {
    for (const [t, cashier, reviewerIn, reviewerOut, prop] of [
      [H, a.cashier, [a.reviewer, a.gm1], [a.reviewerP2, a.gm2, a.mgr], P1],
      [R, a.rCashier, [a.rReviewer], [], R.propertyIds[0]],
    ] as [TestTenant, Actor, Actor[], Actor[], string][]) {
      const open = await call(cashier, "POST", "/cashier-sessions", { property: prop, body: { businessUnitId: "restaurant", collectionPoint: `Till ${t.tenantId.slice(-4)}`, openingFloat: "100" } });
      expect(open.status).toBe(201);
      await drain(t.tenantId);
      const closed = await call(cashier, "POST", `/cashier-sessions/${open.body.id}/close`, { property: prop, body: { countedCash: "90", expectedVersion: 0 } });
      expect(closed.status).toBe(200);
      await drain(t.tenantId);
      for (const who of reviewerIn) expect(await countOf(who, "cashier.discrepancy_pending"), who.userId).toBe(1);
      for (const who of [cashier, ...reviewerOut]) expect(await countOf(who, "cashier.discrepancy_pending"), who.userId).toBe(0);
      const n = (await inbox(reviewerIn[0])).items.find((x: any) => x.type === "cashier.discrepancy_pending");
      expect(n.target).toEqual({ type: "cashier_session", id: open.body.id });
      expect(n.body).not.toMatch(/90|100|10\.00/); // no amounts in the message
    }
    // a session that balances produces no notification at all
    const ok = await call(a.cashier, "POST", "/cashier-sessions", { property: P1, body: { businessUnitId: "restaurant", collectionPoint: "Balanced till" } });
    await drain(H.tenantId);
    await call(a.cashier, "POST", `/cashier-sessions/${ok.body.id}/close`, { property: P1, body: { countedCash: "0", expectedVersion: 0 } });
    expect((await drain(H.tenantId)).events.filter((e) => e.type === "cashier.discrepancy_pending").length).toBe(0);
  });

  // ------------------------------------------------------------------ the inbox API
  it("the inbox is strictly personal: unread count, read, read-all, acknowledge, paging, and no way to touch anyone else's", async () => {
    const mine = await inbox(a.mgr);
    expect(mine.items.length).toBeGreaterThanOrEqual(2);
    expect(mine.unreadCount).toBeGreaterThan(0);
    const count = (await call(a.mgr, "GET", "/my-notifications/unread-count")).body.unreadCount;
    expect(count).toBe(mine.unreadCount);
    const first = mine.items[0];
    const read = await call(a.mgr, "POST", `/my-notifications/${first.id}/read`);
    expect(read.body.readAt).toBeTruthy();
    expect((await call(a.mgr, "GET", "/my-notifications/unread-count")).body.unreadCount).toBe(count - 1);
    const ack = await call(a.mgr, "POST", `/my-notifications/${mine.items[1].id}/acknowledge`);
    expect(ack.body.acknowledgedAt).toBeTruthy();
    expect(ack.body.readAt).toBeTruthy();
    // paging
    const page1 = await call(a.mgr, "GET", "/my-notifications?limit=1");
    expect(page1.body.items.length).toBe(1);
    if (page1.body.nextCursor) {
      const page2 = await call(a.mgr, "GET", `/my-notifications?limit=1&cursor=${page1.body.nextCursor}`);
      expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);
    }
    // someone else's notification id, a colleague, and another organization: all simply not found
    const theirs = (await inbox(a.mgr2)).items[0];
    expect((await call(a.mgr, "POST", `/my-notifications/${theirs.id}/read`)).status).toBe(404);
    expect((await call(a.mgr, "POST", `/my-notifications/${theirs.id}/acknowledge`)).status).toBe(404);
    expect((await call(a.stranger, "POST", `/my-notifications/${theirs.id}/read`)).status).toBe(404);
    expect((await inbox(a.stranger)).items).toEqual([]);
    // unread filter and read-all
    expect((await inbox(a.mgr, "&unread=true")).items.every((n: any) => !n.readAt)).toBe(true);
    const all = await call(a.mgr, "POST", "/my-notifications/read-all");
    expect(all.body.marked).toBeGreaterThanOrEqual(0);
    expect((await call(a.mgr, "GET", "/my-notifications/unread-count")).body.unreadCount).toBe(0);
    expect((await call(a.mgr2, "GET", "/my-notifications/unread-count")).body.unreadCount).toBeGreaterThan(0); // a colleague's inbox is untouched
  });

  it("database guards: content is immutable, read marks are write-once, no direct delete", async () => {
    const n = (await inbox(a.mgr2)).items[0];
    await expect(withTenant(H.tenantId, (tx) => tx.operationalNotification.update({ where: { id: n.id }, data: { body: "tampered" } }))).rejects.toThrow(/immutable/);
    await expect(withTenant(H.tenantId, (tx) => tx.operationalNotification.update({ where: { id: n.id }, data: { recipientUserId: a.mgr.userId } }))).rejects.toThrow();
    await call(a.mgr2, "POST", `/my-notifications/${n.id}/read`);
    await expect(withTenant(H.tenantId, (tx) => tx.operationalNotification.update({ where: { id: n.id }, data: { readAt: null } }))).rejects.toThrow();
    await expect(withTenant(H.tenantId, (tx) => tx.operationalNotification.deleteMany({ where: { id: n.id } }))).rejects.toThrow();
  });
});
