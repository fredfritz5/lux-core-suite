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
import { DEFAULT_ROLE_RESOURCES, type Resource } from "../../modules/permissions/permissionCatalog.js";
import { assignRole, revokeAssignment } from "../../modules/staff/roleAssignmentService.js";
import { assertRefundAuthorized, RefundNotAuthorizedError } from "../../modules/payments/paymentService.js";
import { checkWorkbookAccess } from "../../modules/imports/importAuthorization.js";
import { findWorkbook } from "../../modules/imports/importRegistry.js";
import myRoomsRoutes from "../../modules/housekeeping/myRoomsRoutes.js";
import roomStatusRoutes from "../../modules/housekeeping/roomStatusRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-8C final integration: refund and import authorization accept scoped role
// assignments (never a union of keys across assignments), and the own-room
// compatibility strategy (additive routes; production grants untouched).

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string;
  role: string;
}

async function login(tenantId: string, role: string, propertyId: string): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }), userId, staffId, role };
}

async function call(actor: Actor, method: string, path: string, property?: string) {
  const h: Record<string, string> = { Authorization: `Bearer ${actor.token}` };
  if (property) h["x-property-id"] = property;
  return fetch(`${baseUrl}${path}`, { method, headers: h });
}

describe("WP-8C final integration (real Postgres)", { timeout: 60_000 }, () => {
  let T: TestTenant;
  let P1: string;
  let P2: string;
  let ownerActor: { userId: string; role: string; unrestricted: true };
  let ana: Actor; // BASIC primary @P1 + REFUNDER assignment @P2
  let bo: Actor; // BASIC primary @P1 + REFUNDER assignment @P1 narrowed to restaurant
  let cy: Actor; // BASIC primary @P1 + MENU_MGR assignment @P2
  let hk1: Actor; // default HOUSEKEEPING @P1
  let hk2: Actor;
  const room: Record<string, string> = {};

  const refund = (a: Actor, unit: string, propertyId: string) => assertRefundAuthorized(T.tenantId, a.role, unit, { userId: a.userId, propertyId });

  beforeAll(async () => {
    T = await createTestTenant(2);
    [P1, P2] = T.propertyIds;
    for (const p of [P1, P2]) {
      await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, p);
      await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, p);
    }
    await installUnit(T.tenantId, "bar", "ACTIVE", undefined, P1);
    for (const [key, keys] of [
      ["BASIC", ["kitchen_orders"]],
      ["REFUNDER", ["payments.refund"]],
      ["MENU_MGR", ["restaurant.menu.manage"]],
    ] as [string, Resource[]][]) {
      await createCustomRole(T.tenantId, { key, name: key, scope: "ORGANIZATION" });
      await setRoleResources(T.tenantId, key, keys);
    }
    const ownerUser = await createTestUser(T.tenantId, "OWNER");
    ownerActor = { userId: ownerUser, role: "OWNER", unrestricted: true };
    ana = await login(T.tenantId, "BASIC", P1);
    bo = await login(T.tenantId, "BASIC", P1);
    cy = await login(T.tenantId, "BASIC", P1);
    hk1 = await login(T.tenantId, "HOUSEKEEPING", P1);
    hk2 = await login(T.tenantId, "HOUSEKEEPING", P1);
    await assignRole(T.tenantId, ownerActor, ana.staffId, { roleKey: "REFUNDER", propertyId: P2 }, undefined);
    await assignRole(T.tenantId, ownerActor, bo.staffId, { roleKey: "REFUNDER", propertyId: P1, businessUnitId: "restaurant" }, undefined);
    await assignRole(T.tenantId, ownerActor, cy.staffId, { roleKey: "MENU_MGR", propertyId: P2 }, undefined);

    const rt = await withTenant(T.tenantId, (tx) => tx.roomType.create({ data: { tenantId: T.tenantId, propertyId: P1, name: "Std", basePrice: 1000 } }));
    const mk = async (label: string, staffId: string | null) =>
      withTenant(T.tenantId, (tx) =>
        tx.room.create({ data: { tenantId: T.tenantId, propertyId: P1, roomTypeId: rt.id, label, status: "DIRTY", assignedToStaffId: staffId } }),
      ).then((r) => r.id);
    room.mine = await mk("H1", hk1.staffId);
    room.mine2 = await mk("H2", hk1.staffId);
    room.theirs = await mk("H3", hk2.staffId);
    room.unassigned = await mk("H4", null);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(gateRouter("accommodation", myRoomsRoutes));
    app.use(gateRouter("accommodation", roomStatusRoutes));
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
    await withTenant(T.tenantId, (tx) => tx.payment.deleteMany({ where: { tenantId: T.tenantId } }));
    await destroyTestTenant(T.tenantId);
  });

  // ------------------------------------------------------------------ refunds
  it("refund: an assignment authorizes refunds only at ITS branch", async () => {
    await expect(refund(ana, "restaurant", P2)).resolves.toBeUndefined();
    await expect(refund(ana, "restaurant", P1)).rejects.toBeInstanceOf(RefundNotAuthorizedError); // assignment is a P2 grant
    // Legacy primary-only path is unchanged for a login with no scope supplied.
    await expect(assertRefundAuthorized(T.tenantId, ana.role, "restaurant")).rejects.toBeInstanceOf(RefundNotAuthorizedError);
  });

  it("refund: a unit-limited assignment cannot refund another unit's payment, even via the shared payments.refund key", async () => {
    await expect(refund(bo, "restaurant", P1)).resolves.toBeUndefined();
    await expect(refund(bo, "bar", P1)).rejects.toBeInstanceOf(RefundNotAuthorizedError);
  });

  it("refund: roles without refund authority stay refused; the GM's primary authority is unchanged", async () => {
    await expect(refund(cy, "restaurant", P2)).rejects.toBeInstanceOf(RefundNotAuthorizedError); // menu manager, not refunder
    const gm = await login(T.tenantId, "GM", P1);
    await expect(refund(gm, "restaurant", P1)).resolves.toBeUndefined();
    await expect(refund(gm, "restaurant", P2)).rejects.toBeInstanceOf(RefundNotAuthorizedError); // GM is a P1 role
  });

  it("refund: revoking the assignment removes the authority immediately", async () => {
    const row = await withTenant(T.tenantId, (tx) => tx.userRoleAssignment.findFirstOrThrow({ where: { userId: ana.userId, status: "ACTIVE" } }));
    await revokeAssignment(T.tenantId, ownerActor, row.id, "test", undefined);
    await expect(refund(ana, "restaurant", P2)).rejects.toBeInstanceOf(RefundNotAuthorizedError);
  });

  // ------------------------------------------------------------------ imports
  it("import: workbook permission is judged at the target branch through an assignment, never from another branch's grant", async () => {
    const wb = findWorkbook("RESTAURANT")!;
    const actor = (a: Actor, contextPropertyId: string) => ({ tenantId: T.tenantId, userId: a.userId, role: a.role, contextPropertyId });
    const atP2 = await checkWorkbookAccess(actor(cy, P2), wb, { requireAvailable: false });
    expect(atP2.allowed).toBe(true);
    const atP1 = await checkWorkbookAccess(actor(cy, P1), wb, { requireAvailable: false });
    expect(atP1.allowed).toBe(false);
    // A re-check of an existing job bound to P1 uses the job's branch, not the caller's current one.
    const jobAtP1 = await checkWorkbookAccess(actor(cy, P2), wb, { requireAvailable: false, forPropertyId: P1 });
    expect(jobAtP1.allowed).toBe(false);
    // Primary-only login without any grant is still refused.
    expect((await checkWorkbookAccess(actor(hk1, P1), wb, { requireAvailable: false })).allowed).toBe(false);
  });

  it("import: a unit-limited assignment does not open another unit's workbook", async () => {
    const wb = findWorkbook("RESTAURANT")!;
    await createCustomRole(T.tenantId, { key: "BAR_ONLY_MGR", name: "bar", scope: "ORGANIZATION" });
    await setRoleResources(T.tenantId, "BAR_ONLY_MGR", ["restaurant.menu.manage"]);
    const dee = await login(T.tenantId, "BASIC", P1);
    await assignRole(T.tenantId, ownerActor, dee.staffId, { roleKey: "BAR_ONLY_MGR", propertyId: P2, businessUnitId: "bar" }, undefined);
    const r = await checkWorkbookAccess({ tenantId: T.tenantId, userId: dee.userId, role: dee.role, contextPropertyId: P2 }, wb, { requireAvailable: false });
    expect(r.allowed).toBe(false); // restaurant key narrowed away by the bar-limited assignment
  });

  // ------------------------------------------------------------------ housekeeping compatibility
  it("compatibility: the default HOUSEKEEPING grants are exactly what they were (no silent change)", () => {
    expect([...DEFAULT_ROLE_RESOURCES.HOUSEKEEPING].sort()).toEqual(["guest_services", "housekeeping", "inventory_report", "laundry_request", "lost_found_report", "maintenance_report"]);
  });

  it("compatibility: the existing broad housekeeping route still works on any room (production behaviour kept)", async () => {
    expect((await call(hk1, "PATCH", `/rooms/${room.unassigned}/start-cleaning`, P1)).status).toBe(200);
  });

  it("own rooms: an attendant lists only rooms assigned to them, with room facts only", async () => {
    const r = await call(hk1, "GET", "/rooms/mine", P1);
    expect(r.status).toBe(200);
    const rooms = (await r.json()) as Record<string, unknown>[];
    expect(rooms.map((x) => x.label).sort()).toEqual(["H1", "H2"]);
    // Phase 3 added work facts (due time, priority, supervisor note, open issue count) - still no guest, folio or payment data.
    for (const x of rooms) expect(Object.keys(x).sort()).toEqual(["dueAt", "floor", "id", "label", "openIssues", "priority", "propertyId", "status", "supervisorNote"]);
    const other = (await (await call(hk2, "GET", "/rooms/mine", P1)).json()) as { label: string }[];
    expect(other.map((x) => x.label)).toEqual(["H3"]);
  });

  it("own rooms: updates verify ownership on the server; another attendant's or an unassigned room is 'not found'", async () => {
    expect((await call(hk1, "PATCH", `/rooms/${room.theirs}/my/start-cleaning`, P1)).status).toBe(404);
    expect((await call(hk1, "PATCH", `/rooms/${room.unassigned}/my/start-cleaning`, P1)).status).toBe(404);
    expect((await call(hk1, "PATCH", `/rooms/${room.mine}/my/start-cleaning`, P1)).status).toBe(200);
    expect((await call(hk1, "PATCH", `/rooms/${room.mine}/my/submit-for-inspection`, P1)).status).toBe(200);
    // Inspection is not an own-work action: there is no my/pass-inspection route.
    expect((await call(hk1, "PATCH", `/rooms/${room.mine}/my/pass-inspection`, P1)).status).toBe(404);
    const untouched = await withTenant(T.tenantId, (tx) => tx.room.findUniqueOrThrow({ where: { id: room.theirs } }));
    expect(untouched.status).toBe("DIRTY");
  });
});
