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
import { syncWorkAssignmentForEntity } from "../../modules/workAssignments/workAssignmentService.js";
import cashierSessionRoutes from "../../modules/cashierSessions/cashierSessionRoutes.js";
import receiptRoutes from "../../modules/receipts/receiptRoutes.js";
import approvalRoutes from "../../modules/approvals/approvalRoutes.js";
import notificationRoutes from "../../modules/notifications/operationalNotificationRoutes.js";
import myRoomsRoutes from "../../modules/housekeeping/myRoomsRoutes.js";
import roomStatusRoutes from "../../modules/housekeeping/roomStatusRoutes.js";
import maintenanceRoutes from "../../modules/maintenance/maintenanceRoutes.js";
import reservationRoutes from "../../modules/reservations/reservationRoutes.js";
import operationsRoutes from "../../modules/operations/operationsRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// Phase 3 backend support for the role workspaces, on real PostgreSQL: the outlet picker, receipt preview, approval detail,
// own-rooms / own-jobs, reservation amendment (occupancy ledger), and the manager exceptions view - each with its privilege
// boundaries (property, organization, unit, ownership).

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

describe("Phase 3 workspace backend (real Postgres)", { timeout: 300_000 }, () => {
  let H: TestTenant; // P1 accommodation+restaurant+bar, P2 accommodation
  let R: TestTenant; // restaurant only
  let U: TestTenant;
  let P1: string;
  let P2: string;
  const a: Record<string, Actor> = {};
  let guestId: string;
  let roomTypeId: string;
  const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

  const room = (propertyId: string, label: string, status = "READY") =>
    withTenant(H.tenantId, (tx) => tx.room.create({ data: { tenantId: H.tenantId, propertyId, roomTypeId, label, status: status as never } }));
  const book = (roomId: string, ci: string, co: string, status: "CONFIRMED" | "CHECKED_IN" | "CANCELLED" = "CONFIRMED", propertyId = P1) =>
    withTenant(H.tenantId, (tx) => tx.reservation.create({ data: { tenantId: H.tenantId, propertyId, roomId, guestId, checkIn: d(ci), checkOut: d(co), status, bookedRoomRate: 1000 } }));

  beforeAll(async () => {
    H = await createTestTenant(2);
    R = await createTestTenant(1);
    U = await createTestTenant(1);
    [P1, P2] = H.propertyIds;
    for (const p of [P1, P2]) await installUnit(H.tenantId, "accommodation", "ACTIVE", undefined, p);
    await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, P1);
    await installUnit(H.tenantId, "bar", "ACTIVE", undefined, P1);
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);
    for (const t of [H, R]) {
      await defineRole(t.tenantId, "CASHIER_R", ["restaurant.orders.settle"]);
      await defineRole(t.tenantId, "MGR_R", ["restaurant.pos.refund", "restaurant.orders.settle"]);
    }
    await defineRole(H.tenantId, "CASHIER_B", ["bar.orders.settle"]);
    await defineRole(H.tenantId, "ATTENDANT", ["housekeeping.rooms.work", "maintenance_report"]);
    await defineRole(H.tenantId, "HK_SUP", ["housekeeping", "housekeeping_assign", "housekeeping.rooms.inspect", "maintenance_report"]);
    await defineRole(H.tenantId, "INSPECTOR", ["housekeeping.rooms.inspect"]);
    await defineRole(H.tenantId, "TECH", ["maintenance.tasks.work"]);
    await defineRole(H.tenantId, "TECH_SUP", ["maintenance_manage", "maintenance_report"]);
    await defineRole(H.tenantId, "NOBODY", ["maintenance_report"]);

    a.cashR = await login(H.tenantId, "CASHIER_R", P1);
    a.cashB = await login(H.tenantId, "CASHIER_B", P1);
    a.fd = await login(H.tenantId, "FRONT_DESK", P1);
    a.mgrR = await login(H.tenantId, "MGR_R", P1);
    a.gm1 = await login(H.tenantId, "GM", P1);
    a.gm2 = await login(H.tenantId, "GM", P2);
    a.nobody = await login(H.tenantId, "NOBODY", P1);
    a.att1 = await login(H.tenantId, "ATTENDANT", P1);
    a.att2 = await login(H.tenantId, "ATTENDANT", P1);
    a.hkSup = await login(H.tenantId, "HK_SUP", P1);
    a.inspector = await login(H.tenantId, "INSPECTOR", P1);
    a.tech1 = await login(H.tenantId, "TECH", P1);
    a.tech2 = await login(H.tenantId, "TECH", P1);
    a.techSup = await login(H.tenantId, "TECH_SUP", P1);
    a.rCash = await login(R.tenantId, "CASHIER_R", R.propertyIds[0]);
    a.stranger = await login(U.tenantId, "OWNER", null);
    guestId = (await withTenant(H.tenantId, (tx) => tx.guest.create({ data: { tenantId: H.tenantId, name: "Jane Mwangi", phone: "+254711000001", email: "jane@example.test" } }))).id;
    roomTypeId = (await withTenant(H.tenantId, (tx) => tx.roomType.create({ data: { tenantId: H.tenantId, propertyId: P1, name: "Std", basePrice: 1000 } }))).id;

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    for (const r of [cashierSessionRoutes, receiptRoutes, approvalRoutes, notificationRoutes, myRoomsRoutes, roomStatusRoutes, maintenanceRoutes, reservationRoutes, operationsRoutes]) app.use(r);
    app.use(errorHandler);
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 250_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    for (const t of [H, R, U]) {
      await withTenant(t.tenantId, async (tx) => {
        await tx.payment.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.cashierSession.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.workAssignment.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.maintenanceTask.deleteMany({ where: { tenantId: t.tenantId } });
        await tx.reservation.deleteMany({ where: { tenantId: t.tenantId } });
      });
      await destroyTestTenant(t.tenantId);
    }
  }, 150_000);

  // ------------------------------------------------------------------ P3-01 cashier support
  it("the outlet picker offers exactly the outlets this login may open, and nothing for anyone else", async () => {
    const outlets = async (who: Actor, p?: string) => (await call(who, "GET", "/cashier-sessions/outlets", { property: p ?? P1 })).body?.outlets?.map((o: any) => o.businessUnitId).sort();
    expect(await outlets(a.cashR)).toEqual(["restaurant"]);
    expect(await outlets(a.cashB)).toEqual(["bar"]);
    expect(await outlets(a.fd)).toEqual(["accommodation"]);
    expect(await outlets(a.nobody)).toEqual([]);
    expect(await outlets(a.gm2, P2)).toEqual(["accommodation"]); // the P2 manager collects for the front desk there, and nothing else (no restaurant at P2)
    // a Restaurant-only organization has no Accommodation anywhere and still works
    const r = await call(a.rCash, "GET", "/cashier-sessions/outlets", { property: R.propertyIds[0] });
    expect(r.body.outlets.map((o: any) => o.businessUnitId)).toEqual(["restaurant"]);
    expect(r.body.outlets[0].collectionPoints).toContain("MAIN");
    // everything offered is accepted by the real opener; everything else is refused
    expect((await call(a.cashR, "POST", "/cashier-sessions", { property: P1, body: { businessUnitId: "bar" } })).status).toBeGreaterThanOrEqual(400);
    expect((await call(a.cashR, "POST", "/cashier-sessions", { property: P1, body: { businessUnitId: "restaurant", openingFloat: "50" } })).status).toBe(201);
  });

  it("a receipt can be previewed in-app by the people allowed to see it, and by nobody else", async () => {
    const p = await withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 420, method: "CASH", status: "COMPLETED" } }));
    const issued = await call(a.cashR, "POST", "/receipts", { property: P1, body: { paymentId: p.id } });
    expect(issued.status).toBe(201);
    const preview = await call(a.cashR, "GET", `/receipts/${issued.body.id}/print?format=json`, { property: P1 });
    expect(preview.status).toBe(200);
    expect(preview.body.html).toContain(issued.body.receiptNumber);
    expect(preview.body.html).toContain("Not a KRA eTIMS tax invoice");
    expect((await call(a.cashB, "GET", `/receipts/${issued.body.id}/print?format=json`, { property: P1 })).status).toBe(404);
    expect((await call(a.stranger, "GET", `/receipts/${issued.body.id}/print?format=json`)).status).toBe(404);
  });

  // ------------------------------------------------------------------ P3-02 approvals support
  it("an approval's detail shows names and the payment's live facts to people allowed to see it; not to others", async () => {
    const p = await withTenant(H.tenantId, (tx) => tx.payment.create({ data: { tenantId: H.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 150, method: "MPESA", status: "COMPLETED" } }));
    const req = await call(a.cashR, "POST", "/approvals", { body: { operationType: "PAYMENT_REFUND", subjectId: p.id, reason: "wrong order charged" } });
    expect(req.status).toBe(201);
    const detail = await call(a.mgrR, "GET", `/approvals/${req.body.id}`, { property: P1 });
    expect(detail.status).toBe(200);
    expect(detail.body.requestedByUserId).toBe(a.cashR.userId);
    expect(typeof detail.body.requestedByName).toBe("string");
    expect(detail.body.context.now).toMatchObject({ status: "COMPLETED", method: "MPESA", amount: "150.00" });
    expect(detail.body.context.atRequest).toMatchObject({ status: "COMPLETED" });
    const queue = await call(a.mgrR, "GET", "/approvals/pending", { property: P1 });
    expect(queue.body.items.find((x: any) => x.id === req.body.id).requestedByName).toBeTruthy();
    for (const who of [a.cashB, a.gm2, a.stranger]) expect((await call(who, "GET", `/approvals/${req.body.id}`)).status).toBe(404);
    // after approval the payment is STILL completed: approval is not refund
    expect((await call(a.mgrR, "POST", `/approvals/${req.body.id}/approve`, { body: {} })).status).toBe(200);
    expect((await withTenant(H.tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: p.id } }))).status).toBe("COMPLETED");
  });

  // ------------------------------------------------------------------ P3-04 my rooms
  it("an attendant sees only their own rooms (room facts only), starts and submits them; cannot touch or see others'", async () => {
    const r1 = await room(P1, "H101", "DIRTY");
    const r2 = await room(P1, "H102", "DIRTY");
    const r3 = await room(P1, "H103", "DIRTY");
    await withTenant(H.tenantId, async (tx) => {
      await tx.room.update({ where: { id: r1.id }, data: { assignedToStaffId: a.att1.staffId } });
      await tx.room.update({ where: { id: r2.id }, data: { assignedToStaffId: a.att1.staffId } });
      await tx.room.update({ where: { id: r3.id }, data: { assignedToStaffId: a.att2.staffId } });
      await syncWorkAssignmentForEntity(tx, { tenantId: H.tenantId, propertyId: P1, businessUnitId: "accommodation", assignedEntityType: "room", assignedEntityId: r1.id, staffId: a.att1.staffId, priority: "HIGH", notes: "VIP arriving at 14:00" });
    });
    // a guest sits in H101 - none of it may leak
    await book(r1.id, "2031-01-01", "2031-01-03", "CONFIRMED");
    const mine = await call(a.att1, "GET", "/rooms/mine", { property: P1 });
    expect(mine.body.map((x: any) => x.label).sort()).toEqual(["H101", "H102"]);
    const h101 = mine.body.find((x: any) => x.label === "H101");
    expect(h101).toMatchObject({ priority: "HIGH", supervisorNote: "VIP arriving at 14:00", openIssues: 0 });
    expect(Object.keys(h101).sort()).toEqual(["dueAt", "floor", "id", "label", "openIssues", "priority", "propertyId", "status", "supervisorNote"]); // room facts only
    expect((await call(a.att2, "GET", "/rooms/mine", { property: P1 })).body.map((x: any) => x.label)).toEqual(["H103"]);
    // own transitions work; someone else's room is "not found"
    expect((await call(a.att1, "PATCH", `/rooms/${r1.id}/my/start-cleaning`, { property: P1 })).status).toBe(200);
    expect((await call(a.att1, "PATCH", `/rooms/${r3.id}/my/start-cleaning`, { property: P1 })).status).toBe(404);
    expect((await call(a.att1, "PATCH", `/rooms/${r1.id}/my/submit-for-inspection`, { property: P1 })).status).toBe(200);
    expect((await withTenant(H.tenantId, (tx) => tx.room.findUniqueOrThrow({ where: { id: r1.id } }))).status).toBe("INSPECTION");
    // an attendant can neither pass nor fail an inspection
    expect((await call(a.att1, "PATCH", `/rooms/${r1.id}/pass-inspection`, { property: P1 })).status).toBe(403);
    // a report of a problem is the low-bar action every attendant has
    const rep = await call(a.att1, "POST", "/maintenance-tasks", { property: P1, body: { propertyId: P1, roomId: r2.id, description: "tap leaking", priority: "HIGH" } });
    expect(rep.status).toBe(201);
    expect((await call(a.att1, "GET", "/rooms/mine", { property: P1 })).body.find((x: any) => x.label === "H102").openIssues).toBe(1);
    // the inspection belongs to a different person; the supervisor passes it and the task shows as finished
    expect((await call(a.inspector, "PATCH", `/rooms/${r1.id}/pass-inspection`, { property: P1 })).status).toBe(200);
    const done = await call(a.att1, "GET", "/rooms/mine/completed", { property: P1 });
    expect(done.body.map((x: any) => x.label)).toEqual(["H101"]);
    expect((await call(a.att2, "GET", "/rooms/mine/completed", { property: P1 })).body).toEqual([]);
    expect((await call(a.att1, "GET", "/rooms/mine", { property: P1 })).body.map((x: any) => x.label)).toEqual(["H102"]);
  });

  it("nobody inspects the room they were assigned to clean, unless they hold supervisor authority", async () => {
    const r = await room(P1, "H110", "INSPECTION");
    await withTenant(H.tenantId, (tx) => tx.room.update({ where: { id: r.id }, data: { assignedToStaffId: a.inspector.staffId } }));
    expect((await call(a.inspector, "PATCH", `/rooms/${r.id}/pass-inspection`, { property: P1 })).status).toBe(403); // inspect key alone is not enough for own work
    const own = await room(P1, "H111", "INSPECTION");
    await withTenant(H.tenantId, (tx) => tx.room.update({ where: { id: own.id }, data: { assignedToStaffId: a.hkSup.staffId } }));
    expect((await call(a.hkSup, "PATCH", `/rooms/${own.id}/pass-inspection`, { property: P1 })).status).toBe(200); // explicit supervisor authority
  });

  // ------------------------------------------------------------------ P3-05 my jobs
  it("a technician sees and works only their own jobs; blockers are visible to the supervisor; other technicians are refused", async () => {
    const rm = await room(P1, "H201", "OUT_OF_ORDER");
    const mk = async (staffId: string, description: string) =>
      withTenant(H.tenantId, async (tx) => {
        const t = await tx.maintenanceTask.create({ data: { tenantId: H.tenantId, propertyId: P1, roomId: rm.id, description, status: "ASSIGNED", assignedToStaffId: staffId, priority: "HIGH" } });
        await syncWorkAssignmentForEntity(tx, { tenantId: H.tenantId, propertyId: P1, assignedEntityType: "maintenance_task", assignedEntityId: t.id, staffId });
        return t;
      });
    const j1 = await mk(a.tech1.staffId, "Fix the air conditioner");
    const j2 = await mk(a.tech2.staffId, "Replace the lock");
    const mine = await call(a.tech1, "GET", "/maintenance-tasks/mine", { property: P1 });
    expect(mine.body.map((x: any) => x.id)).toEqual([j1.id]);
    expect(mine.body[0].room.label).toBe("H201");
    expect(JSON.stringify(mine.body)).not.toMatch(/guest|folio|payment|jane/i);
    expect((await call(a.nobody, "GET", "/maintenance-tasks/mine", { property: P1 })).body).toEqual([]); // anyone with the legacy report key may ask, but "mine" is only what is assigned to them
    // start / block / unblock / complete: own only
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j1.id}/my/start`, { property: P1 })).status).toBe(200);
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j2.id}/my/start`, { property: P1 })).status).toBe(404);
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j2.id}/my/block`, { property: P1, body: { reason: "not mine to block" } })).status).toBe(404);
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j1.id}/my/block`, { property: P1, body: {} })).body.code).toBe("REASON_REQUIRED");
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j1.id}/my/block`, { property: P1, body: { reason: "waiting for a compressor part" } })).status).toBe(200);
    const seen = await call(a.techSup, "GET", "/maintenance-tasks?status=IN_PROGRESS", { property: P1 });
    expect(seen.body.find((x: any) => x.id === j1.id).blockedReason).toBe("waiting for a compressor part");
    const exc = await call(a.techSup, "GET", "/operations/exceptions", { property: P1 });
    expect(exc.body.maintenance.blocked).toBe(1);
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j1.id}/my/unblock`, { property: P1, body: {} })).status).toBe(200);
    expect((await call(a.tech1, "GET", "/maintenance-tasks/mine", { property: P1 })).body[0].blockedReason).toBeNull();
    // a technician cannot assign, cancel or approve (supervisor-only)
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j1.id}/cancel`, { property: P1, body: {} })).status).toBe(403);
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j1.id}/assign`, { property: P1, body: {} })).status).toBe(403);
    expect((await call(a.tech1, "PATCH", `/maintenance-tasks/${j1.id}/my/complete`, { property: P1, body: { resolutionNotes: "recharged the gas" } })).status).toBe(200);
    expect((await call(a.tech1, "GET", "/maintenance-tasks/mine", { property: P1 })).body).toEqual([]);
    // the notification for the assignment points at the maintenance screen
    const n = await call(a.tech2, "GET", "/my-notifications", {});
    expect(n.body.items[0].target.entityType).toBe("maintenance_task");
  });

  // ------------------------------------------------------------------ P3-03 reservation amendment
  it("a booking's dates can be changed through the occupancy ledger: extension, shortening, conflicts and locked arrivals", async () => {
    const rm = await room(P1, "H301");
    const next = await room(P1, "H302");
    const res = await book(rm.id, "2031-02-01", "2031-02-03");
    const other = await book(rm.id, "2031-02-05", "2031-02-07");
    const amend = (id: string, body: object, who = a.fd, p = P1) => call(who, "PATCH", `/reservations/${id}/amend`, { property: p, body });
    // extend by one night (free) and the folio re-derives the room charge at the SAME nightly rate
    const ext = await amend(res.id, { checkOut: "2031-02-04" });
    expect(ext.status).toBe(200);
    expect(ext.body.reservation.checkOut).toContain("2031-02-04");
    expect(ext.body.folio.totalCharges).toBe(3000); // 3 nights x 1000: the booked rate was kept
    // extending into the next guest is refused and nothing changes
    const clash = await amend(res.id, { checkOut: "2031-02-06" });
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe("UNIT_NOT_AVAILABLE");
    expect(clash.body.conflicts.length).toBeGreaterThan(0);
    expect((await withTenant(H.tenantId, (tx) => tx.reservation.findUniqueOrThrow({ where: { id: res.id } }))).checkOut.toISOString()).toContain("2031-02-04");
    // overlap prevention is the ledger's: a brand-new booking on the same dates is refused too
    const dup = await call(a.fd, "POST", "/reservations", { property: P1, body: { propertyId: P1, roomId: rm.id, guest: { name: "Dup Guest", email: "dup@example.test" }, checkIn: "2031-02-02", checkOut: "2031-02-03" } });
    expect(dup.status).toBe(409);
    // shorten, move earlier, validation
    expect((await amend(res.id, { checkOut: "2031-02-02" })).body.folio.totalCharges).toBe(1000);
    expect((await amend(res.id, { checkIn: "2031-02-03", checkOut: "2031-02-03" })).body.code).toBe("INVALID_DATE_RANGE");
    expect((await amend(res.id, { checkOut: "2031-02-02" })).body.code).toBe("NOTHING_TO_CHANGE");
    expect((await call(a.fd, "PATCH", `/reservations/${res.id}/amend`, { property: P1, body: {} })).status).toBe(400);
    // a freed night can be booked by someone else (the ledger really moved)
    expect((await call(a.fd, "POST", "/reservations", { property: P1, body: { propertyId: P1, roomId: rm.id, guest: { name: "New Guest", email: "new@example.test" }, checkIn: "2031-02-02", checkOut: "2031-02-03" } })).status).toBe(201);
    // boundaries: another branch's desk, a role without desk rights, another organization
    expect((await amend(res.id, { checkOut: "2031-02-03" }, a.gm2, P2)).status).toBe(404);
    expect((await amend(res.id, { checkOut: "2031-02-03" }, a.att1)).status).toBe(403);
    expect((await amend(res.id, { checkOut: "2031-02-03" }, a.stranger, undefined)).status).toBeGreaterThanOrEqual(400);
    // audit
    expect(await withTenant(H.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: H.tenantId, action: "reservation.amended", resourceId: res.id } }))).toBe(2);
    // a stay under way: the arrival date is locked, the departure can be extended
    const live = await book(next.id, "2031-03-01", "2031-03-03", "CHECKED_IN");
    expect((await amend(live.id, { checkIn: "2031-02-28" })).body.code).toBe("CHECK_IN_LOCKED");
    expect((await amend(live.id, { checkOut: "2031-03-05" })).status).toBe(200);
    // cancelled bookings cannot be amended
    const gone = await book((await room(P1, "H303")).id, "2031-04-01", "2031-04-02", "CANCELLED");
    expect((await amend(gone.id, { checkOut: "2031-04-03" })).body.code).toBe("NOT_AMENDABLE");
    void other;
  });

  it("an agreed-price (flat-rate, longer-stay) booking keeps its price and cannot be silently re-dated", async () => {
    const rm = await room(P1, "H401");
    const created = await call(a.gm1, "POST", "/reservations", { property: P1, body: { propertyId: P1, roomId: rm.id, guest: { name: "Long Stay", email: "long@example.test" }, checkIn: "2031-05-01", checkOut: "2031-05-31", agreedPrice: { kind: "FLAT_TOTAL", amount: "24000", reason: "monthly rate agreed with the guest" } } });
    expect(created.status).toBe(201);
    const folio = await call(a.gm1, "GET", `/reservations/${created.body.id}/folio`, { property: P1 });
    expect(folio.body.charges.room.amount).toBe(24000); // the agreed total, not 30 x the nightly rate
    const amended = await call(a.gm1, "PATCH", `/reservations/${created.body.id}/amend`, { property: P1, body: { checkOut: "2031-06-05" } });
    expect(amended.status).toBe(409);
    expect(amended.body.code).toBe("REPRICE_REQUIRED");
    const after = await call(a.gm1, "GET", `/reservations/${created.body.id}/folio`, { property: P1 });
    expect(after.body.charges.room.amount).toBe(24000);
  });

  // ------------------------------------------------------------------ P3-05 management exceptions
  it("the manager exceptions view shows only what the caller may see, from real records", async () => {
    const gm = await call(a.gm1, "GET", "/operations/exceptions", { property: P1 });
    expect(gm.status).toBe(200);
    expect(gm.body.stays).toBeTruthy();
    expect(gm.body.rooms.awaitingInspection).toBeGreaterThanOrEqual(0);
    expect(gm.body.today.basis).toMatch(/UTC|time zone/);
    expect(typeof gm.body.stays.inHouse).toBe("number");
    // an attendant gets no financial, cashier or stay blocks at all
    const att = await call(a.att1, "GET", "/operations/exceptions", { property: P1 });
    expect(att.body.stays).toBeUndefined();
    expect(att.body.cashiers).toBeUndefined();
    expect(att.body.approvals).toBeUndefined();
    // the restaurant manager sees the pending refund queue (a real count) but no stay data
    const mgr = await call(a.mgrR, "GET", "/operations/exceptions", { property: P1 });
    expect(mgr.body.stays).toBeUndefined();
    // another branch's manager sees nothing of this branch's work
    const other = await call(a.gm2, "GET", "/operations/exceptions", { property: P2 });
    expect(other.body.approvals).toBeUndefined();
    expect((await call(a.gm1, "GET", "/operations/exceptions", { property: P2 })).status).toBe(403);
  });
});
