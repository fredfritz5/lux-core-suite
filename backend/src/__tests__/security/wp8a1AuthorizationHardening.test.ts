import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import jwt from "jsonwebtoken";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { env } from "../../config/env.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { authenticate, revokeSession } from "../../modules/auth/authService.js";
import { installUnit } from "../../modules/businessUnits/businessUnitService.js";
import { gateRouter } from "../../modules/businessUnits/businessUnitMiddleware.js";
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources, hasPermission, lockTenantAuthorization } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { grantSystemAccess, RoleGrantExceedsAuthorityError } from "../../modules/staff/staffService.js";
import { listMyNotifications, notifyStaff, resolveEventPropertyId } from "../../modules/notifications/notificationService.js";
import reservationRoutes from "../../modules/reservations/reservationRoutes.js";
import paymentRoutes from "../../modules/payments/paymentRoutes.js";
import guestRoutes from "../../modules/guests/guestRoutes.js";
import reportingRoutes from "../../modules/reporting/reportingRoutes.js";
import notificationRoutes from "../../modules/notifications/notificationRoutes.js";
import staffRoutes from "../../modules/staff/staffRoutes.js";
import propertyRoutes from "../../modules/properties/propertyRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-8A1 — emergency backend authorization hardening: adversarial
// regression suite. Same discipline as Phase 1.1 / WP-1..7 / Import-I:
// real PostgreSQL (the isolated disposable-test database enforced by
// scripts/db-safety/vitest-global-setup.ts), real RLS through the
// non-superuser app_user connection, real Session rows, and requests sent
// through the REAL production middleware chain (requireAuth ->
// attachPropertyContext -> requireBusinessUnit -> requirePermission ->
// service) on an in-process Express app with the routers mounted in
// server.ts's own order (the Accommodation router behind its production
// gateRouter). Nothing is mocked. No test reaches a payment gateway: every
// M-Pesa/card case is a denial that must happen before the gateway call,
// and the success paths use CASH only (no external side effect).

const PASSWORD = "password123"; // matches testTenant.ts's createTestUser hash

let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string | null;
  sessionId: string;
}

async function login(tenantId: string, role: string, staff: { propertyId: string | null } | "none"): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = staff === "none" ? null : await createTestStaff(tenantId, { userId, primaryPropertyId: staff.propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  const token = jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" });
  return { token, userId, staffId, sessionId: result.sessionId };
}

async function call(actor: Actor | null, method: string, path: string, body?: object, headers: Record<string, string> = {}) {
  const h: Record<string, string> = { ...headers };
  if (actor) h.Authorization = `Bearer ${actor.token}`;
  let payload: string | undefined;
  if (body) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  return fetch(`${baseUrl}${path}`, { method, headers: h, body: payload });
}

function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

async function defineRole(tenantId: string, key: string, resources: Resource[]) {
  await createCustomRole(tenantId, { key, name: key, scope: "ORGANIZATION" });
  await setRoleResources(tenantId, key, resources);
}

describe("WP-8A1 — backend authorization hardening (real Postgres, real middleware chain)", { timeout: 30_000 }, () => {
  let A: TestTenant; // two branches, Accommodation installed per branch
  let B: TestTenant; // separate organization, one branch, Accommodation tenant-wide
  let D: TestTenant; // one branch, Accommodation NOT installed
  let P1: string;
  let P2: string;

  // Tenant A actors
  let ownerA: Actor;
  let gmP1: Actor;
  let fdP1: Actor;
  let fdP2: Actor;
  let hkP1: Actor;
  let kitchenP1: Actor;
  let laundryP1: Actor;
  let accountingP1: Actor;
  let restrictedCustomP1: Actor; // RESTRICTED_CUSTOM: maintenance_report only
  let staffMgrP1: Actor; // STAFF_MGR: staff + reservations + guest_services
  let accomMgrP1: Actor; // ACCOM_MANAGER: reservations + payments + accommodation.payments.refund
  let restaurantRefunderP1: Actor; // RESTAURANT_REFUNDER: restaurant.pos.refund
  let unassignedGmA: Actor; // GM with no Staff row in a 2-branch tenant -> NO_ACCESS
  // Other tenants
  let ownerB: Actor;
  let fdB: Actor;
  let ownerBNoStaff: Actor;
  let ownerD: Actor;

  // Tenant A fixture data
  const roomTypeByProperty: Record<string, string> = {};
  let roomCounter = 0;
  let guestShared: string; // stays at P1 and P2
  let guestP2Only: string;
  let resP1: string; // guestShared @ P1
  let resP2: string; // guestShared @ P2
  let resCancelled: string;
  let resNoShow: string;
  let resCheckedOutSettled: string;
  let resCheckedOutOpen: string;
  let resD: string;
  const notif: Record<string, string> = {};

  async function newRoom(tenantId: string, propertyId: string): Promise<string> {
    roomCounter += 1;
    return withTenant(tenantId, async (tx) => {
      let roomTypeId = roomTypeByProperty[propertyId];
      if (!roomTypeId) {
        const rt = await tx.roomType.create({ data: { tenantId, propertyId, name: `WP8A1 Std ${propertyId.slice(-4)}`, basePrice: 1000 } });
        roomTypeId = rt.id;
        roomTypeByProperty[propertyId] = roomTypeId;
      }
      const room = await tx.room.create({ data: { tenantId, propertyId, roomTypeId, label: `W${roomCounter}` } });
      return room.id;
    });
  }

  async function newGuest(tenantId: string, name: string, withPassword = false): Promise<string> {
    return withTenant(tenantId, async (tx) => {
      const g = await tx.guest.create({
        data: { tenantId, name, phone: `+2547${Math.floor(10000000 + Math.random() * 89999999)}`, email: uniqueEmail("guest"), passwordHash: withPassword ? "x-not-a-real-hash" : null },
      });
      return g.id;
    });
  }

  // 2 nights at 1000/night (WP-7 snapshot) -> folio 2000 outstanding.
  async function newReservation(
    tenantId: string,
    propertyId: string,
    guestId: string,
    status: "CONFIRMED" | "CHECKED_IN" | "CHECKED_OUT" | "CANCELLED" | "NO_SHOW" = "CONFIRMED",
  ): Promise<string> {
    const roomId = await newRoom(tenantId, propertyId);
    return withTenant(tenantId, async (tx) => {
      const r = await tx.reservation.create({
        data: { tenantId, propertyId, roomId, guestId, checkIn: new Date("2030-01-10"), checkOut: new Date("2030-01-12"), status, bookedRoomRate: 1000 },
      });
      return r.id;
    });
  }

  async function newPayment(tenantId: string, propertyId: string, businessUnitId: string, reservationId?: string): Promise<string> {
    return withTenant(tenantId, async (tx) => {
      const p = await tx.payment.create({
        data: { tenantId, propertyId, businessUnitId, reservationId, amount: 500, method: "CASH", status: "COMPLETED" },
      });
      return p.id;
    });
  }

  async function paymentsFor(tenantId: string, reservationId: string) {
    return withTenant(tenantId, (tx) => tx.payment.findMany({ where: { reservationId } }));
  }

  async function roomCount(tenantId: string, propertyId?: string) {
    return withTenant(tenantId, (tx) => tx.room.count({ where: propertyId ? { propertyId } : undefined }));
  }

  beforeAll(async () => {
    A = await createTestTenant(2);
    B = await createTestTenant(1);
    D = await createTestTenant(1);
    [P1, P2] = A.propertyIds;
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, P1);
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, P2);
    await installUnit(B.tenantId, "accommodation");

    await defineRole(A.tenantId, "STAFF_MGR", ["staff", "reservations", "guest_services"]);
    await defineRole(A.tenantId, "SUBSET_ROLE", ["reservations"]);
    await defineRole(A.tenantId, "SUPER_ROLE", ["reservations", "payments"]);
    await defineRole(A.tenantId, "RESTRICTED_CUSTOM", ["maintenance_report"]);
    await defineRole(A.tenantId, "ACCOM_MANAGER", ["reservations", "payments", "accommodation.payments.refund"]);
    await defineRole(A.tenantId, "RESTAURANT_REFUNDER", ["restaurant.pos.refund"]);
    await defineRole(A.tenantId, "STALE_MGR", ["staff", "reservations", "payments"]);
    await defineRole(A.tenantId, "STALE_TARGET", ["reservations", "payments"]);
    await defineRole(A.tenantId, "RACE_ACTOR", ["staff", "reservations"]);
    await defineRole(A.tenantId, "RACE_TARGET", ["reservations"]);

    ownerA = await login(A.tenantId, "OWNER", { propertyId: null });
    gmP1 = await login(A.tenantId, "GM", { propertyId: P1 });
    fdP1 = await login(A.tenantId, "FRONT_DESK", { propertyId: P1 });
    fdP2 = await login(A.tenantId, "FRONT_DESK", { propertyId: P2 });
    hkP1 = await login(A.tenantId, "HOUSEKEEPING", { propertyId: P1 });
    kitchenP1 = await login(A.tenantId, "KITCHEN", { propertyId: P1 });
    laundryP1 = await login(A.tenantId, "LAUNDRY", { propertyId: P1 });
    accountingP1 = await login(A.tenantId, "ACCOUNTING", { propertyId: P1 });
    restrictedCustomP1 = await login(A.tenantId, "RESTRICTED_CUSTOM", { propertyId: P1 });
    staffMgrP1 = await login(A.tenantId, "STAFF_MGR", { propertyId: P1 });
    accomMgrP1 = await login(A.tenantId, "ACCOM_MANAGER", { propertyId: P1 });
    restaurantRefunderP1 = await login(A.tenantId, "RESTAURANT_REFUNDER", { propertyId: P1 });
    unassignedGmA = await login(A.tenantId, "GM", "none");
    ownerB = await login(B.tenantId, "OWNER", { propertyId: null });
    fdB = await login(B.tenantId, "FRONT_DESK", { propertyId: B.propertyIds[0] });
    ownerBNoStaff = await login(B.tenantId, "OWNER", "none");
    ownerD = await login(D.tenantId, "OWNER", { propertyId: null });

    guestShared = await newGuest(A.tenantId, "Wanjiru Shared");
    guestP2Only = await newGuest(A.tenantId, "Otieno BranchTwo", true);
    resP1 = await newReservation(A.tenantId, P1, guestShared);
    resP2 = await newReservation(A.tenantId, P2, guestShared);
    await newReservation(A.tenantId, P2, guestP2Only);
    resCancelled = await newReservation(A.tenantId, P1, guestShared, "CANCELLED");
    resNoShow = await newReservation(A.tenantId, P1, guestShared, "NO_SHOW");
    resCheckedOutSettled = await newReservation(A.tenantId, P1, guestShared, "CHECKED_OUT");
    await withTenant(A.tenantId, (tx) =>
      tx.payment.create({ data: { tenantId: A.tenantId, propertyId: P1, businessUnitId: "accommodation", reservationId: resCheckedOutSettled, amount: 2000, method: "CASH", status: "COMPLETED" } }),
    );
    resCheckedOutOpen = await newReservation(A.tenantId, P1, guestShared, "CHECKED_OUT");

    const guestD = await newGuest(D.tenantId, "Tenant D Guest");
    resD = await newReservation(D.tenantId, D.propertyIds[0], guestD);

    // Notifications: staff rows per branch and tenant-wide, a financial row,
    // and a guest's private in-app row.
    await withTenant(A.tenantId, async (tx) => {
      const mk = async (key: string, data: { type: string; propertyId: string | null; guestId?: string }) => {
        const n = await tx.notification.create({
          data: { tenantId: A.tenantId, channel: "IN_APP", status: "SENT", title: key, body: key, type: data.type, propertyId: data.propertyId, guestId: data.guestId },
        });
        notif[key] = n.id;
      };
      await mk("roomReadyP1", { type: "room.ready", propertyId: P1 });
      await mk("roomReadyP2", { type: "room.ready", propertyId: P2 });
      await mk("tenantWide", { type: "room.ready", propertyId: null });
      await mk("paymentP1", { type: "payment.completed", propertyId: P1 });
      await mk("reservationP1", { type: "reservation.created", propertyId: P1 });
      await mk("guestPrivate", { type: "guest_service_request.status_changed", propertyId: P1, guestId: guestShared });
    });
    await withTenant(B.tenantId, async (tx) => {
      const n = await tx.notification.create({
        data: { tenantId: B.tenantId, channel: "IN_APP", status: "SENT", title: "b", body: "b", type: "room.ready", propertyId: null },
      });
      notif.tenantBUnscoped = n.id;
    });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    // Same relative order as server.ts: BU-gated routers, then platform.
    app.use(gateRouter("accommodation", reservationRoutes));
    app.use(paymentRoutes);
    app.use(guestRoutes);
    app.use(reportingRoutes);
    app.use(notificationRoutes);
    app.use(staffRoutes);
    app.use(propertyRoutes);
    app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error("[wp8a1 test app] unhandled", err);
      res.status(500).json({ error: "Internal server error" });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 180_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    for (const t of [A, B, D]) {
      if (!t) continue;
      await withTenant(t.tenantId, (tx) => tx.businessUnitInstallation.deleteMany({ where: { tenantId: t.tenantId } }));
      await destroyTestTenant(t.tenantId);
    }
  }, 180_000);

  // ================================================================
  // Fix A — role-grant privilege escalation (PF-04)
  // ================================================================
  describe("Fix A — grant ceiling on POST /staff/:id/grant-access", () => {
    async function newStaff(propertyId: string | null) {
      return createTestStaff(A.tenantId, { primaryPropertyId: propertyId });
    }
    async function grant(actor: Actor | null, staffId: string, role: string, headers: Record<string, string> = {}) {
      const email = uniqueEmail(`grant-${role.toLowerCase()}`);
      const res = await call(actor, "POST", `/staff/${staffId}/grant-access`, { email, password: "Str0ngPass!", role }, headers);
      const user = await prisma.user.findUnique({ where: { email } });
      return { res, user };
    }

    it("unauthenticated caller → 401, nothing created", async () => {
      const { res, user } = await grant(null, await newStaff(P1), "FRONT_DESK");
      expect(res.status).toBe(401);
      expect(user).toBeNull();
    });

    it("Front Desk cannot create a GM login (lacks `staff`) → 403", async () => {
      const { res, user } = await grant(fdP1, await newStaff(P1), "GM");
      expect(res.status).toBe(403);
      expect(user).toBeNull();
    });

    it("staff manager (custom role with `staff`) cannot grant GM → 403, no User", async () => {
      const { res, user } = await grant(staffMgrP1, await newStaff(P1), "GM");
      expect(res.status).toBe(403);
      expect(user).toBeNull();
    });

    it("staff manager cannot grant the seeded FRONT_DESK role either (it holds `payments`, the manager doesn't) → 403", async () => {
      const { res, user } = await grant(staffMgrP1, await newStaff(P1), "FRONT_DESK");
      expect(res.status).toBe(403);
      expect(user).toBeNull();
    });

    it("custom-role grant within the ceiling succeeds (SUBSET_ROLE ⊆ STAFF_MGR) → 201", async () => {
      const staffId = await newStaff(P1);
      const { res, user } = await grant(staffMgrP1, staffId, "SUBSET_ROLE");
      expect(res.status).toBe(201);
      expect(user?.role).toBe("SUBSET_ROLE");
    });

    it("custom-role grant above the ceiling is denied (SUPER_ROLE adds `payments`) → 403", async () => {
      const { res, user } = await grant(staffMgrP1, await newStaff(P1), "SUPER_ROLE");
      expect(res.status).toBe(403);
      expect(user).toBeNull();
    });

    it("nobody can grant OWNER or AI_SERVICE (bypass roles) — not even the Owner → 400, no User", async () => {
      for (const actor of [ownerA, gmP1, staffMgrP1]) {
        for (const role of ["OWNER", "AI_SERVICE"]) {
          const { res, user } = await grant(actor, await newStaff(P1), role);
          expect(res.status).toBe(400);
          expect(user).toBeNull();
        }
      }
    });

    it("role-key casing/alias tricks don't resolve to a real role (\"gm\", \"Gm\", \" GM\") → 400", async () => {
      for (const role of ["gm", "Gm", " GM", "OWNER "]) {
        const { res, user } = await grant(ownerA, await newStaff(P1), role);
        expect(res.status).toBe(400);
        expect(user).toBeNull();
      }
    });

    it("a user cannot grant access to their own staff record → 403", async () => {
      const { res } = await grant(staffMgrP1, staffMgrP1.staffId!, "SUBSET_ROLE");
      expect(res.status).toBe(403);
    });

    it("a user cannot elevate themselves through ANOTHER staff record they create: POST /staff then grant GM → 403", async () => {
      const created = await call(staffMgrP1, "POST", "/staff", { fullName: "Sock Puppet" });
      expect(created.status).toBe(201);
      const { id } = (await created.json()) as { id: string };
      const { res, user } = await grant(staffMgrP1, id, "GM");
      expect(res.status).toBe(403);
      expect(user).toBeNull();
      const staffRow = await withTenant(A.tenantId, (tx) => tx.staff.findUniqueOrThrow({ where: { id } }));
      expect(staffRow.userId).toBeNull();
    });

    it("a branch-restricted grantor cannot provision a staff member at another branch → 404 (existence hidden)", async () => {
      const { res, user } = await grant(gmP1, await newStaff(P2), "FRONT_DESK");
      expect(res.status).toBe(404);
      expect(user).toBeNull();
    });

    it("a branch-restricted grantor cannot widen scope via x-property-id → 403", async () => {
      const { res, user } = await grant(gmP1, await newStaff(P2), "FRONT_DESK", { "x-property-id": P2 });
      expect(res.status).toBe(403);
      expect(user).toBeNull();
    });

    it("a branch-restricted grantor cannot provision a no-branch staff record in a multi-branch tenant → 404", async () => {
      const { res, user } = await grant(gmP1, await newStaff(null), "FRONT_DESK");
      expect(res.status).toBe(404);
      expect(user).toBeNull();
    });

    it("GM may provision equal-or-lower authority at its own branch (FRONT_DESK) → 201", async () => {
      const { res, user } = await grant(gmP1, await newStaff(P1), "FRONT_DESK");
      expect(res.status).toBe(201);
      expect(user?.role).toBe("FRONT_DESK");
    });

    it("Owner retains the legitimate administrative path: GM login at any branch → 201", async () => {
      const { res, user } = await grant(ownerA, await newStaff(P2), "GM");
      expect(res.status).toBe(201);
      expect(user?.role).toBe("GM");
    });

    it("a TERMINATED staff member cannot receive a login → 409", async () => {
      const staffId = await newStaff(P1);
      await withTenant(A.tenantId, (tx) => tx.staff.update({ where: { id: staffId }, data: { employmentStatus: "TERMINATED" } }));
      const { res, user } = await grant(ownerA, staffId, "FRONT_DESK");
      expect(res.status).toBe(409);
      expect(user).toBeNull();
    });

    it("stale permission cache cannot be exploited: the ceiling reads grants from the database, not the 30 s cache", async () => {
      const staleMgr = await login(A.tenantId, "STALE_MGR", { propertyId: P1 });
      // Warm the cache: STALE_MGR currently holds staff+reservations+payments.
      expect(await hasPermission(A.tenantId, "STALE_MGR", "payments")).toBe(true);
      // Revoke `payments` directly in the database WITHOUT invalidating the
      // in-process cache — the cache still says STALE_MGR has it.
      await withTenant(A.tenantId, (tx) => tx.rolePermission.deleteMany({ where: { tenantId: A.tenantId, role: "STALE_MGR", resource: "payments" } }));
      expect(await hasPermission(A.tenantId, "STALE_MGR", "payments")).toBe(true); // proves the cache is stale
      const { res, user } = await grant(staleMgr, await newStaff(P1), "STALE_TARGET");
      expect(res.status).toBe(403);
      expect(user).toBeNull();
    });

    it("a session whose role claim no longer matches the account is refused → 403", async () => {
      const drifting = await login(A.tenantId, "GM", { propertyId: P1 });
      await prisma.user.update({ where: { id: drifting.userId }, data: { role: "SUBSET_ROLE" } });
      const { res, user } = await grant(drifting, await newStaff(P1), "FRONT_DESK");
      expect(res.status).toBe(403);
      expect(user).toBeNull();
    });

    it("concurrent role edit between check and provisioning cannot bypass the ceiling (tenant authorization lock)", async () => {
      // A permission-grid edit that widens RACE_TARGET (adds `payments`,
      // which RACE_ACTOR lacks) is in flight and holds the tenant
      // authorization lock. The grant must wait for it and then judge the
      // COMMITTED, widened role — never the pre-edit snapshot.
      const raceActorUserId = await createTestUser(A.tenantId, "RACE_ACTOR");
      await createTestStaff(A.tenantId, { userId: raceActorUserId, primaryPropertyId: P1 });
      const targetStaffId = await newStaff(P1);
      const email = uniqueEmail("grant-race");

      let signalLockHeld!: () => void;
      const lockHeld = new Promise<void>((resolve) => (signalLockHeld = resolve));
      const edit = prisma.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${A.tenantId}, true)`;
          await lockTenantAuthorization(tx, A.tenantId);
          await tx.rolePermission.create({ data: { tenantId: A.tenantId, role: "RACE_TARGET", resource: "payments" } });
          signalLockHeld();
          await new Promise((r) => setTimeout(r, 800));
        },
        { timeout: 15_000 },
      );
      await lockHeld;
      const attempt = grantSystemAccess(A.tenantId, targetStaffId, { email, password: "Str0ngPass!", role: "RACE_TARGET" }, P1, {
        userId: raceActorUserId,
        role: "RACE_ACTOR",
        unrestricted: false,
        ownPropertyId: P1,
      });
      await edit;
      await expect(attempt).rejects.toBeInstanceOf(RoleGrantExceedsAuthorityError);
      expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    });
  });

  // ================================================================
  // Branch administration boundary — Owner portfolio vs branch GM
  // ================================================================
  describe("branch administration is separated from branch operations", () => {
    it("GM cannot create or delete a branch", async () => {
      const create = await call(gmP1, "POST", "/properties", {
        name: "Unauthorized branch",
        email: uniqueEmail("unauthorized-branch"),
      });
      expect(create.status).toBe(403);

      const remove = await call(gmP1, "DELETE", `/properties/${P1}`);
      expect(remove.status).toBe(403);
    });

    it("GM may update its own branch but another branch is hidden", async () => {
      const own = await call(gmP1, "PATCH", `/properties/${P1}`, { phone: "+254700000001" });
      expect(own.status).toBe(200);

      const foreign = await call(gmP1, "PATCH", `/properties/${P2}`, { phone: "+254700000002" });
      expect(foreign.status).toBe(404);
    });

    it("Owner may administer a branch from organization scope", async () => {
      const update = await call(ownerA, "PATCH", `/properties/${P2}`, { phone: "+254700000003" });
      expect(update.status).toBe(200);
    });
  });

  // ================================================================
  // Fix B — reservation and guest read/write authorization (PF-09, PF-10c/d)
  // ================================================================
  describe("Fix B — reservation reads", () => {
    async function listIds(actor: Actor, path = "/reservations", headers: Record<string, string> = {}) {
      const res = await call(actor, "GET", path, undefined, headers);
      return { status: res.status, rows: res.status === 200 ? ((await res.json()) as { id: string; propertyId: string }[]) : [] };
    }

    it("unauthenticated → 401 on list, search and detail", async () => {
      expect((await call(null, "GET", "/reservations")).status).toBe(401);
      expect((await call(null, "GET", "/reservations/search?q=Wanjiru")).status).toBe(401);
      expect((await call(null, "GET", `/reservations/${resP1}`)).status).toBe(401);
    });

    it("Housekeeping, Kitchen, Laundry and a restricted custom role are denied the full reservation list/search/detail → 403", async () => {
      for (const actor of [hkP1, kitchenP1, laundryP1, restrictedCustomP1]) {
        expect((await call(actor, "GET", "/reservations")).status).toBe(403);
        expect((await call(actor, "GET", "/reservations/search?q=Wanjiru")).status).toBe(403);
        expect((await call(actor, "GET", `/reservations/${resP1}`)).status).toBe(403);
      }
    });

    it("Front Desk (Branch A) sees only Branch A reservations", async () => {
      const { status, rows } = await listIds(fdP1);
      expect(status).toBe(200);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.propertyId === P1)).toBe(true);
      expect(rows.some((r) => r.id === resP2)).toBe(false);
    });

    it("Branch B employee sees only Branch B", async () => {
      const { status, rows } = await listIds(fdP2);
      expect(status).toBe(200);
      expect(rows.every((r) => r.propertyId === P2)).toBe(true);
      expect(rows.some((r) => r.id === resP2)).toBe(true);
    });

    it("Accountant (legacy `payments`) and GM keep reservation reads, branch-scoped", async () => {
      for (const actor of [accountingP1, gmP1]) {
        const { status, rows } = await listIds(actor);
        expect(status).toBe(200);
        expect(rows.every((r) => r.propertyId === P1)).toBe(true);
      }
    });

    it("Owner can read every branch (selecting the branch, since Accommodation is installed per branch here)", async () => {
      const p1 = await listIds(ownerA, `/reservations?propertyId=${P1}`);
      const p2 = await listIds(ownerA, `/reservations?propertyId=${P2}`);
      expect(p1.status).toBe(200);
      expect(p2.status).toBe(200);
      expect(p1.rows.some((r) => r.id === resP1)).toBe(true);
      expect(p2.rows.some((r) => r.id === resP2)).toBe(true);
      // Pre-existing, unchanged gate behavior (not WP-8A1): with
      // Accommodation installed per branch only, "All properties" fails the
      // tenant-wide install check in requireBusinessUnit.
      expect((await listIds(ownerA)).status).toBe(403);
    });

    it("cross-property detail is hidden (404); own-branch detail works", async () => {
      expect((await call(fdP1, "GET", `/reservations/${resP2}`)).status).toBe(404);
      expect((await call(fdP1, "GET", `/reservations/${resP1}`)).status).toBe(200);
    });

    it("query/header manipulation cannot widen a restricted user's scope → 403", async () => {
      expect((await call(fdP1, "GET", `/reservations?propertyId=${P2}`)).status).toBe(403);
      expect((await call(fdP1, "GET", "/reservations", undefined, { "x-property-id": P2 })).status).toBe(403);
      expect((await call(fdP1, "GET", `/reservations/${resP2}`, undefined, { "x-property-id": P2 })).status).toBe(403);
    });

    it("search is branch-scoped: Front Desk P1 never gets the P2 stay", async () => {
      const res = await call(fdP1, "GET", "/reservations/search?q=Wanjiru");
      expect(res.status).toBe(200);
      const rows = (await res.json()) as { id: string; propertyId: string }[];
      expect(rows.some((r) => r.id === resP1)).toBe(true);
      expect(rows.some((r) => r.id === resP2)).toBe(false);
    });

    it("cross-tenant: another organization's Owner gets 404 for this tenant's reservation", async () => {
      expect((await call(ownerB, "GET", `/reservations/${resP1}`)).status).toBe(404);
    });

    it("a staff user with no branch in a multi-branch tenant is denied (fail-closed NO_ACCESS) → 403", async () => {
      expect((await call(unassignedGmA, "GET", "/reservations")).status).toBe(403);
    });

    it("a revoked session is refused → 401", async () => {
      const fd = await login(A.tenantId, "FRONT_DESK", { propertyId: P1 });
      expect((await call(fd, "GET", "/reservations")).status).toBe(200);
      await revokeSession(A.tenantId, fd.sessionId, "wp8a1-test");
      expect((await call(fd, "GET", "/reservations")).status).toBe(401);
    });

    it("a guest-portal token cannot be used against staff endpoints → 401", async () => {
      const guestToken = jwt.sign({ sub: guestShared, tenantId: A.tenantId, type: "guest" }, env.jwtSecret, { expiresIn: "1h" });
      const res = await fetch(`${baseUrl}/reservations`, { headers: { Authorization: `Bearer ${guestToken}` } });
      expect(res.status).toBe(401);
      const res2 = await fetch(`${baseUrl}/guests`, { headers: { Cookie: `hc_session=${guestToken}` } });
      expect(res2.status).toBe(401);
    });
  });

  describe("Fix B — Housekeeping operational summary (no guest PII)", () => {
    it("Housekeeping gets room/date/status only for its own branch", async () => {
      const res = await call(hkP1, "GET", "/reservations/operational-summary");
      expect(res.status).toBe(200);
      const rows = (await res.json()) as Record<string, unknown>[];
      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(Object.keys(row).sort()).toEqual(["checkIn", "checkOut", "id", "propertyId", "roomId", "status"]);
        expect(row.propertyId).toBe(P1);
        expect(["CONFIRMED", "CHECKING_IN", "CHECKED_IN"]).toContain(row.status);
      }
      expect(rows.some((r) => r.id === resP2)).toBe(false);
    });

    it("Kitchen, Laundry and a restricted custom role are denied the summary → 403", async () => {
      for (const actor of [kitchenP1, laundryP1, restrictedCustomP1]) {
        expect((await call(actor, "GET", "/reservations/operational-summary")).status).toBe(403);
      }
    });

    it("Housekeeping cannot pull another branch's summary via header → 403", async () => {
      expect((await call(hkP1, "GET", "/reservations/operational-summary", undefined, { "x-property-id": P2 })).status).toBe(403);
    });
  });

  describe("Fix B — guest routes", () => {
    it("Kitchen, Laundry, Housekeeping and a restricted custom role cannot list, search or read guests → 403", async () => {
      for (const actor of [kitchenP1, laundryP1, hkP1, restrictedCustomP1]) {
        expect((await call(actor, "GET", "/guests")).status).toBe(403);
        expect((await call(actor, "GET", "/guests/search?q=Wanjiru")).status).toBe(403);
        expect((await call(actor, "GET", `/guests/${guestShared}`)).status).toBe(403);
      }
    });

    it("Front Desk and Accountant can list guests (branch-scoped)", async () => {
      for (const actor of [fdP1, accountingP1]) {
        const res = await call(actor, "GET", "/guests");
        expect(res.status).toBe(200);
        const rows = (await res.json()) as { id: string }[];
        expect(rows.some((g) => g.id === guestShared)).toBe(true);
        expect(rows.some((g) => g.id === guestP2Only)).toBe(false);
      }
    });

    it("guest stay history is filtered to the caller's branch (R7 / PF-10d)", async () => {
      const res = await call(fdP1, "GET", `/guests/${guestShared}`);
      expect(res.status).toBe(200);
      const body = (await res.json()) as { reservations: { id: string; propertyId: string }[] };
      expect(body.reservations.length).toBeGreaterThan(0);
      expect(body.reservations.every((r) => r.propertyId === P1)).toBe(true);
      expect(body.reservations.some((r) => r.id === resP2)).toBe(false);
    });

    it("Owner still sees the guest's full cross-branch history", async () => {
      const res = await call(ownerA, "GET", `/guests/${guestShared}`);
      const body = (await res.json()) as { reservations: { id: string }[] };
      expect(body.reservations.some((r) => r.id === resP1)).toBe(true);
      expect(body.reservations.some((r) => r.id === resP2)).toBe(true);
    });

    it("a guest with stays only at another branch is hidden (404)", async () => {
      expect((await call(fdP1, "GET", `/guests/${guestP2Only}`)).status).toBe(404);
    });

    it("guest edits: Kitchen and Accountant (view-only) are denied (403); Front Desk can edit at its branch", async () => {
      expect((await call(kitchenP1, "PATCH", `/guests/${guestShared}`, { name: "Hacked" })).status).toBe(403);
      expect((await call(accountingP1, "PATCH", `/guests/${guestShared}`, { name: "Hacked" })).status).toBe(403);
      expect((await call(fdP1, "PATCH", `/guests/${guestP2Only}`, { name: "Hacked" })).status).toBe(404);
      const ok = await call(fdP1, "PATCH", `/guests/${guestShared}`, { name: "Wanjiru Shared" });
      expect(ok.status).toBe(200);
      const g = await withTenant(A.tenantId, (tx) => tx.guest.findUniqueOrThrow({ where: { id: guestP2Only } }));
      expect(g.name).toBe("Otieno BranchTwo");
    });

    it("guest create: Housekeeping denied (403), Front Desk allowed (201), unassigned multi-branch user denied (403)", async () => {
      expect((await call(hkP1, "POST", "/guests", { name: "Walk-in" })).status).toBe(403);
      expect((await call(unassignedGmA, "POST", "/guests", { name: "Walk-in" })).status).toBe(403);
      expect((await call(fdP1, "POST", "/guests", { name: "Walk-in" })).status).toBe(201);
    });

    it("cross-tenant guest read → 404", async () => {
      expect((await call(ownerB, "GET", `/guests/${guestShared}`)).status).toBe(404);
    });
  });

  describe("Fix B — guest portal deactivation (PF-10c)", () => {
    it("a branch-restricted user cannot deactivate another branch's guest portal → 404, password untouched", async () => {
      const resForP2Guest = await newReservation(A.tenantId, P2, guestP2Only);
      const res = await call(fdP1, "POST", `/reservations/${resForP2Guest}/deactivate-portal`);
      expect(res.status).toBe(404);
      const g = await withTenant(A.tenantId, (tx) => tx.guest.findUniqueOrThrow({ where: { id: guestP2Only } }));
      expect(g.passwordHash).not.toBeNull();
    });

    it("Housekeeping cannot deactivate a portal (lacks `reservations`) → 403", async () => {
      expect((await call(hkP1, "POST", `/reservations/${resP1}/deactivate-portal`)).status).toBe(403);
    });

    it("Front Desk can deactivate its own branch's guest portal → 200", async () => {
      const g = await newGuest(A.tenantId, "Portal P1", true);
      const r = await newReservation(A.tenantId, P1, g);
      const res = await call(fdP1, "POST", `/reservations/${r}/deactivate-portal`);
      expect(res.status).toBe(200);
      const after = await withTenant(A.tenantId, (tx) => tx.guest.findUniqueOrThrow({ where: { id: g } }));
      expect(after.passwordHash).toBeNull();
    });
  });

  // ================================================================
  // Fix C — property-scoped reporting (PF-10b)
  // ================================================================
  describe("Fix C — /reports/dashboard and /reports/ota-channels", () => {
    async function dashboard(actor: Actor, qs = "", headers: Record<string, string> = {}) {
      const res = await call(actor, "GET", `/reports/dashboard${qs}`, undefined, headers);
      return { status: res.status, body: res.status === 200 ? ((await res.json()) as { totalRooms: number }) : null };
    }

    it("Branch A GM sees only Branch A figures, including when propertyId is omitted or empty", async () => {
      const p1Rooms = await roomCount(A.tenantId, P1);
      const allRooms = await roomCount(A.tenantId);
      expect(allRooms).toBeGreaterThan(p1Rooms);
      for (const qs of ["", "?propertyId=", `?propertyId=${P1}`]) {
        const { status, body } = await dashboard(gmP1, qs);
        expect(status).toBe(200);
        expect(body!.totalRooms).toBe(p1Rooms);
      }
    });

    it("Branch A GM cannot request Branch B by query, header or malformed id → 403", async () => {
      expect((await dashboard(gmP1, `?propertyId=${P2}`)).status).toBe(403);
      expect((await dashboard(gmP1, "", { "x-property-id": P2 })).status).toBe(403);
      expect((await dashboard(gmP1, "?propertyId=not-a-real-id")).status).toBe(403);
      expect((await call(gmP1, "GET", `/reports/ota-channels?propertyId=${P2}`)).status).toBe(403);
      expect((await call(gmP1, "GET", "/reports/ota-channels", undefined, { "x-property-id": P2 })).status).toBe(403);
    });

    it("Accountant (has `reports`) is also branch-scoped", async () => {
      const p1Rooms = await roomCount(A.tenantId, P1);
      const { status, body } = await dashboard(accountingP1);
      expect(status).toBe(200);
      expect(body!.totalRooms).toBe(p1Rooms);
    });

    it("Owner gets tenant-wide totals, and a specific branch on request; an unknown id is 404", async () => {
      const allRooms = await roomCount(A.tenantId);
      const p2Rooms = await roomCount(A.tenantId, P2);
      expect((await dashboard(ownerA)).body!.totalRooms).toBe(allRooms);
      expect((await dashboard(ownerA, `?propertyId=${P2}`)).body!.totalRooms).toBe(p2Rooms);
      expect((await dashboard(ownerA, "?propertyId=not-a-real-id")).status).toBe(404);
      expect((await call(ownerA, "GET", "/reports/ota-channels")).status).toBe(200);
    });

    it("roles without `reports` are denied → 403; unauthenticated → 401; no-branch user → 403", async () => {
      for (const actor of [fdP1, hkP1, kitchenP1, restrictedCustomP1]) {
        expect((await dashboard(actor)).status).toBe(403);
        expect((await call(actor, "GET", "/reports/ota-channels")).status).toBe(403);
      }
      expect((await call(null, "GET", "/reports/dashboard")).status).toBe(401);
      expect((await dashboard(unassignedGmA)).status).toBe(403);
    });
  });

  // ================================================================
  // Fix D — reservation payment authorization (PF-10a / AC-02)
  // ================================================================
  describe("Fix D — /reservations/:id/pay/*", () => {
    it("authorized Front Desk cash payment at its own branch → 201, attributed to the reservation's property", async () => {
      const r = await newReservation(A.tenantId, P1, guestShared);
      const res = await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 500 });
      expect(res.status).toBe(201);
      const rows = await paymentsFor(A.tenantId, r);
      expect(rows).toHaveLength(1);
      expect(rows[0].propertyId).toBe(P1);
      expect(rows[0].businessUnitId).toBe("accommodation");
    });

    it("authorized Accountant cash payment → 201", async () => {
      const r = await newReservation(A.tenantId, P1, guestShared);
      expect((await call(accountingP1, "POST", `/reservations/${r}/pay/cash`, { amount: 2000 })).status).toBe(201);
    });

    it("cross-property payment is denied for cash, card and M-Pesa (404), no Payment row, no gateway call", async () => {
      const r = await newReservation(A.tenantId, P2, guestShared);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 100 })).status).toBe(404);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/card`, { amount: 100 })).status).toBe(404);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/mpesa`, { amount: 100, phoneNumber: "254700000000" })).status).toBe(404);
      expect(await paymentsFor(A.tenantId, r)).toHaveLength(0);
    });

    it("header manipulation cannot redirect a restricted cashier to another branch → 403", async () => {
      const r = await newReservation(A.tenantId, P2, guestShared);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 100 }, { "x-property-id": P2 })).status).toBe(403);
      expect(await paymentsFor(A.tenantId, r)).toHaveLength(0);
    });

    it("unauthorized business-unit roles (Kitchen, Housekeeping, Laundry, restricted custom) → 403", async () => {
      const r = await newReservation(A.tenantId, P1, guestShared);
      for (const actor of [kitchenP1, hkP1, laundryP1, restrictedCustomP1]) {
        expect((await call(actor, "POST", `/reservations/${r}/pay/cash`, { amount: 100 })).status).toBe(403);
      }
      expect((await call(null, "POST", `/reservations/${r}/pay/cash`, { amount: 100 })).status).toBe(401);
      expect(await paymentsFor(A.tenantId, r)).toHaveLength(0);
    });

    it("CANCELLED and NO_SHOW reservations are rejected (409) on every rail, nothing written", async () => {
      for (const r of [resCancelled, resNoShow]) {
        expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 100 })).status).toBe(409);
        expect((await call(fdP1, "POST", `/reservations/${r}/pay/card`, { amount: 100 })).status).toBe(409);
        expect((await call(fdP1, "POST", `/reservations/${r}/pay/mpesa`, { amount: 100, phoneNumber: "254700000000" })).status).toBe(409);
        expect(await paymentsFor(A.tenantId, r)).toHaveLength(0);
      }
    });

    it("CHECKED_OUT: a settled stay can't take more money (409); a genuinely reopened balance can be settled (201) but not exceeded (409)", async () => {
      expect((await call(fdP1, "POST", `/reservations/${resCheckedOutSettled}/pay/cash`, { amount: 100 })).status).toBe(409);
      expect((await call(fdP1, "POST", `/reservations/${resCheckedOutOpen}/pay/cash`, { amount: 2500 })).status).toBe(409);
      expect((await call(fdP1, "POST", `/reservations/${resCheckedOutOpen}/pay/cash`, { amount: 2000 })).status).toBe(201);
    });

    it("overpayment is rejected with a controlled 409; paying exactly the balance succeeds; then nothing more is accepted", async () => {
      const r = await newReservation(A.tenantId, P1, guestShared);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 2000.5 })).status).toBe(409);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/card`, { amount: 5000 })).status).toBe(409);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 1500 })).status).toBe(201);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 600 })).status).toBe(409);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 500 })).status).toBe(201);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 1 })).status).toBe(409);
      const total = (await paymentsFor(A.tenantId, r)).reduce((s, p) => s + Number(p.amount), 0);
      expect(total).toBe(2000);
    });

    it("concurrent cash payments cannot jointly overpay (per-reservation lock)", async () => {
      const r = await newReservation(A.tenantId, P1, guestShared);
      const results = await Promise.all([1, 2, 3].map(() => call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 1500 })));
      expect(results.filter((x) => x.status === 201)).toHaveLength(1);
      expect(results.filter((x) => x.status === 409)).toHaveLength(2);
      const total = (await paymentsFor(A.tenantId, r)).reduce((s, p) => s + Number(p.amount), 0);
      expect(total).toBe(1500);
    });

    it("invalid amounts are rejected (400): negative, zero, non-numeric, sub-cent", async () => {
      const r = await newReservation(A.tenantId, P1, guestShared);
      for (const amount of [-5, 0, "abc", 10.005]) {
        expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount })).status).toBe(400);
      }
      expect(await paymentsFor(A.tenantId, r)).toHaveLength(0);
    });

    it("Accommodation not installed for the organization → 403 before any payment logic", async () => {
      expect((await call(ownerD, "POST", `/reservations/${resD}/pay/cash`, { amount: 100 })).status).toBe(403);
      expect(await paymentsFor(D.tenantId, resD)).toHaveLength(0);
    });

    it("cross-tenant: another organization cannot pay against this tenant's reservation → 404", async () => {
      const r = await newReservation(A.tenantId, P1, guestShared);
      expect((await call(ownerB, "POST", `/reservations/${r}/pay/cash`, { amount: 100 })).status).toBe(404);
      expect(await paymentsFor(A.tenantId, r)).toHaveLength(0);
    });

    it("stale / non-existent reservation id → 404", async () => {
      expect((await call(fdP1, "POST", "/reservations/does-not-exist/pay/cash", { amount: 100 })).status).toBe(404);
    });
  });

  // ================================================================
  // Fix E — refund authorization (PF-11 / AC-06)
  // ================================================================
  describe("Fix E — PATCH /payments/:id/refund", () => {
    async function refund(actor: Actor | null, paymentId: string) {
      return call(actor, "PATCH", `/payments/${paymentId}/refund`, { reason: "wp8a1 test" });
    }
    async function status(tenantId: string, paymentId: string) {
      return withTenant(tenantId, (tx) => tx.payment.findUniqueOrThrow({ where: { id: paymentId } }));
    }

    it("Front Desk cannot refund merely because it holds `payments` → 403, payment untouched", async () => {
      const p = await newPayment(A.tenantId, P1, "accommodation", resP1);
      expect((await refund(fdP1, p)).status).toBe(403);
      expect((await status(A.tenantId, p)).status).toBe("COMPLETED");
    });

    it("authorized Accommodation manager refunds an Accommodation payment → 200, attributed to its staff record", async () => {
      const p = await newPayment(A.tenantId, P1, "accommodation", resP1);
      expect((await refund(accomMgrP1, p)).status).toBe(200);
      const row = await status(A.tenantId, p);
      expect(row.status).toBe("REFUNDED");
      expect(row.refundedByStaffId).toBe(accomMgrP1.staffId);
    });

    it("Accommodation-only refund authority cannot refund Restaurant → 403", async () => {
      const p = await newPayment(A.tenantId, P1, "restaurant");
      expect((await refund(accomMgrP1, p)).status).toBe(403);
      expect((await status(A.tenantId, p)).status).toBe("COMPLETED");
    });

    it("Restaurant-only refund authority cannot refund Accommodation (403) but can refund Restaurant (200)", async () => {
      const acc = await newPayment(A.tenantId, P1, "accommodation", resP1);
      expect((await refund(restaurantRefunderP1, acc)).status).toBe(403);
      const rest = await newPayment(A.tenantId, P1, "restaurant");
      expect((await refund(restaurantRefunderP1, rest)).status).toBe(200);
    });

    it("cross-property refund is hidden (404) even with the right BU key", async () => {
      const p = await newPayment(A.tenantId, P2, "accommodation");
      expect((await refund(accomMgrP1, p)).status).toBe(404);
      expect((await status(A.tenantId, p)).status).toBe("COMPLETED");
    });

    it("unauthorized custom role, Housekeeping and Kitchen → 403", async () => {
      const p = await newPayment(A.tenantId, P1, "accommodation", resP1);
      for (const actor of [restrictedCustomP1, hkP1, kitchenP1]) expect((await refund(actor, p)).status).toBe(403);
      expect((await refund(null, p)).status).toBe(401);
      expect((await status(A.tenantId, p)).status).toBe("COMPLETED");
    });

    it("GM (legacy payments+accounting) and Accountant keep refund authority at their branch", async () => {
      expect((await refund(gmP1, await newPayment(A.tenantId, P1, "spa"))).status).toBe(200);
      expect((await refund(accountingP1, await newPayment(A.tenantId, P1, "accommodation", resP1))).status).toBe(200);
    });

    it("Owner retains refund authority for any branch and BU", async () => {
      expect((await refund(ownerA, await newPayment(A.tenantId, P2, "gym"))).status).toBe(200);
    });

    it("an already-refunded payment cannot be refunded again → 409", async () => {
      const p = await newPayment(A.tenantId, P1, "restaurant");
      expect((await refund(ownerA, p)).status).toBe(200);
      expect((await refund(ownerA, p)).status).toBe(409);
    });

    it("an actor with no linked staff record cannot refund (unattributable) → 403", async () => {
      const p = await newPayment(B.tenantId, B.propertyIds[0], "accommodation");
      expect((await refund(ownerBNoStaff, p)).status).toBe(403);
      expect((await status(B.tenantId, p)).status).toBe("COMPLETED");
    });

    it("cross-tenant refund → 404", async () => {
      const p = await newPayment(A.tenantId, P1, "accommodation", resP1);
      expect((await refund(ownerB, p)).status).toBe(404);
      expect((await status(A.tenantId, p)).status).toBe("COMPLETED");
    });
  });

  // ================================================================
  // Fix F — notification isolation (PF-13)
  // ================================================================
  describe("Fix F — staff notifications", () => {
    async function feed(actor: Actor, headers: Record<string, string> = {}) {
      const res = await call(actor, "GET", "/notifications", undefined, headers);
      expect(res.status).toBe(200);
      return new Set(((await res.json()) as { id: string }[]).map((n) => n.id));
    }

    it("staff never receive a guest's private notification (Owner included)", async () => {
      for (const actor of [ownerA, gmP1, fdP1, hkP1]) expect((await feed(actor)).has(notif.guestPrivate)).toBe(false);
    });

    it("Branch A staff don't receive Branch B's (or unscoped, in a multi-branch tenant) operational notifications", async () => {
      const ids = await feed(fdP1);
      expect(ids.has(notif.roomReadyP1)).toBe(true);
      expect(ids.has(notif.roomReadyP2)).toBe(false);
      expect(ids.has(notif.tenantWide)).toBe(false);
      const idsB = await feed(fdP2);
      expect(idsB.has(notif.roomReadyP2)).toBe(true);
      expect(idsB.has(notif.roomReadyP1)).toBe(false);
    });

    it("guest/financial event types are shown only to roles allowed to read that data", async () => {
      const fd = await feed(fdP1);
      expect(fd.has(notif.paymentP1)).toBe(true);
      expect(fd.has(notif.reservationP1)).toBe(true);
      const hk = await feed(hkP1);
      expect(hk.has(notif.roomReadyP1)).toBe(true);
      expect(hk.has(notif.paymentP1)).toBe(false);
      expect(hk.has(notif.reservationP1)).toBe(false);
    });

    it("Owner sees every branch's staff notifications and tenant-wide ones", async () => {
      const ids = await feed(ownerA);
      for (const key of ["roomReadyP1", "roomReadyP2", "tenantWide", "paymentP1"]) expect(ids.has(notif[key])).toBe(true);
    });

    it("single-branch tenant: restricted staff still see tenant-wide rows", async () => {
      expect((await feed(fdB)).has(notif.tenantBUnscoped)).toBe(true);
    });

    it("a restricted user cannot widen the feed via x-property-id → 403", async () => {
      expect((await call(fdP1, "GET", "/notifications", undefined, { "x-property-id": P2 })).status).toBe(403);
    });

    it("updates enforce the read rules: guest row, other branch and hidden type → 404, readAt unchanged", async () => {
      for (const [actor, key] of [
        [fdP1, "guestPrivate"],
        [fdP1, "roomReadyP2"],
        [hkP1, "paymentP1"],
        [ownerB, "roomReadyP1"],
      ] as [Actor, string][]) {
        expect((await call(actor, "PATCH", `/notifications/${notif[key]}/read`)).status).toBe(404);
        const row = await withTenant(A.tenantId, (tx) => tx.notification.findUniqueOrThrow({ where: { id: notif[key] } }));
        expect(row.readAt).toBeNull();
      }
      expect((await call(fdP1, "PATCH", `/notifications/${notif.roomReadyP1}/read`)).status).toBe(200);
    });

    it("unauthenticated → 401", async () => {
      expect((await call(null, "GET", "/notifications")).status).toBe(401);
    });

    it("the guest's own feed still returns their notification (guest identity preserved)", async () => {
      const mine = await listMyNotifications(A.tenantId, guestShared);
      expect(mine.some((n) => n.id === notif.guestPrivate)).toBe(true);
      const others = await listMyNotifications(A.tenantId, guestP2Only);
      expect(others.some((n) => n.id === notif.guestPrivate)).toBe(false);
    });

    it("event fan-out tags staff notifications with the event's property (no payload change, no migration)", async () => {
      expect(await resolveEventPropertyId(A.tenantId, { reservationId: resP2 })).toBe(P2);
      const pay = await newPayment(A.tenantId, P1, "restaurant");
      expect(await resolveEventPropertyId(A.tenantId, { paymentId: pay })).toBe(P1);
      expect(await resolveEventPropertyId(A.tenantId, { propertyId: P2 })).toBe(P2);
      expect(await resolveEventPropertyId(A.tenantId, {})).toBeNull();
      // A foreign tenant's id resolves to nothing under this tenant's RLS.
      expect(await resolveEventPropertyId(B.tenantId, { reservationId: resP1 })).toBeNull();

      await notifyStaff(A.tenantId, { type: "room.ready", title: "fanout", body: "fanout", propertyId: await resolveEventPropertyId(A.tenantId, { reservationId: resP2 }) });
      const row = await withTenant(A.tenantId, (tx) => tx.notification.findFirstOrThrow({ where: { title: "fanout" } }));
      expect(row.propertyId).toBe(P2);
      expect(row.guestId).toBeNull();
      expect((await feed(fdP1)).has(row.id)).toBe(false);
      expect((await feed(fdP2)).has(row.id)).toBe(true);
    });
  });

  // ================================================================
  // Normal operational flows after hardening (legitimate workflows)
  // ================================================================
  describe("legitimate hotel workflows remain usable", () => {
    it("Front Desk: list → search → detail → guest lookup → take payment, all at its own branch", async () => {
      expect((await call(fdP1, "GET", "/reservations")).status).toBe(200);
      expect((await call(fdP1, "GET", "/reservations/search?q=Wanjiru")).status).toBe(200);
      expect((await call(fdP1, "GET", `/reservations/${resP1}`)).status).toBe(200);
      expect((await call(fdP1, "GET", "/guests/search?q=Wanjiru")).status).toBe(200);
      const r = await newReservation(A.tenantId, P1, guestShared);
      expect((await call(fdP1, "POST", `/reservations/${r}/pay/cash`, { amount: 2000 })).status).toBe(201);
    });

    it("/my-permissions-equivalent: legacy grants imply the new view keys exactly where intended", async () => {
      expect(await hasPermission(A.tenantId, "FRONT_DESK", "accommodation.reservations.view")).toBe(true);
      expect(await hasPermission(A.tenantId, "FRONT_DESK", "guests.manage")).toBe(true);
      expect(await hasPermission(A.tenantId, "FRONT_DESK", "payments.refund")).toBe(false);
      expect(await hasPermission(A.tenantId, "ACCOUNTING", "guests.view")).toBe(true);
      expect(await hasPermission(A.tenantId, "ACCOUNTING", "guests.manage")).toBe(false);
      expect(await hasPermission(A.tenantId, "HOUSEKEEPING", "accommodation.reservations.view")).toBe(false);
      expect(await hasPermission(A.tenantId, "KITCHEN", "guests.view")).toBe(false);
      expect(await hasPermission(A.tenantId, "LAUNDRY", "guests.view")).toBe(false);
      expect(await hasPermission(A.tenantId, "SECURITY", "accommodation.reservations.view")).toBe(false);
    });

    it("existing tenants (roles seeded BEFORE WP-8A1, no new keys) are secure by default with no Owner opt-in", async () => {
      // The exact pre-WP-8A1 DEFAULT_ROLE_RESOURCES lists for the roles the
      // audit discusses, as an existing tenant's RolePermission rows hold them.
      const legacy: Record<string, Resource[]> = {
        LEGACY_FRONT_DESK: ["concierge", "facilities_book", "guest_services", "guest_requests_queue", "kitchen_orders", "laundry_request", "lost_found_report", "lost_found_manage", "maintenance_report", "payments", "reservations", "restaurant.tables.view", "restaurant.reservations.view", "restaurant.reservations.manage", "security_create"],
        LEGACY_HOUSEKEEPING: ["guest_services", "housekeeping", "inventory_report", "laundry_request", "lost_found_report", "maintenance_report"],
        LEGACY_KITCHEN: ["inventory_report", "kitchen_orders", "kitchen_manage", "restaurant.tables.view", "restaurant.recipes.view"],
        LEGACY_ACCOUNTING: ["accounting", "finance", "inventory_report", "inventory_manage", "payments", "reports", "suppliers"],
        LEGACY_GM_FINANCE: ["accounting", "payments", "reports", "reservations", "staff"],
      };
      for (const [role, resources] of Object.entries(legacy)) await setRoleResources(A.tenantId, role, resources);

      // Legitimate workflows survive without new grants.
      expect(await hasPermission(A.tenantId, "LEGACY_FRONT_DESK", "accommodation.reservations.view")).toBe(true);
      expect(await hasPermission(A.tenantId, "LEGACY_FRONT_DESK", "guests.view")).toBe(true);
      expect(await hasPermission(A.tenantId, "LEGACY_FRONT_DESK", "guests.manage")).toBe(true);
      expect(await hasPermission(A.tenantId, "LEGACY_ACCOUNTING", "accommodation.reservations.view")).toBe(true);
      expect(await hasPermission(A.tenantId, "LEGACY_ACCOUNTING", "payments.refund")).toBe(true);
      expect(await hasPermission(A.tenantId, "LEGACY_GM_FINANCE", "payments.refund")).toBe(true);
      // The vulnerabilities stay closed.
      expect(await hasPermission(A.tenantId, "LEGACY_FRONT_DESK", "payments.refund")).toBe(false);
      expect(await hasPermission(A.tenantId, "LEGACY_FRONT_DESK", "accommodation.payments.refund")).toBe(false);
      expect(await hasPermission(A.tenantId, "LEGACY_HOUSEKEEPING", "accommodation.reservations.view")).toBe(false);
      expect(await hasPermission(A.tenantId, "LEGACY_HOUSEKEEPING", "guests.view")).toBe(false);
      expect(await hasPermission(A.tenantId, "LEGACY_KITCHEN", "guests.view")).toBe(false);
      expect(await hasPermission(A.tenantId, "LEGACY_ACCOUNTING", "guests.manage")).toBe(false);
    });
  });
});
