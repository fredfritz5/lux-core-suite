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
import { createCustomRole } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { createLeaveRequest } from "../../modules/leave/leaveService.js";
import reportingRoutes from "../../modules/reporting/reportingRoutes.js";
import roleRoutes from "../../modules/roles/roleRoutes.js";
import permissionRoutes from "../../modules/permissions/permissionRoutes.js";
import propertyRoutes from "../../modules/properties/propertyRoutes.js";
import businessUnitRoutes from "../../modules/businessUnits/businessUnitRoutes.js";
import leaveRoutes from "../../modules/leave/leaveRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P1-A — Owner workspace backend: the authoritative management summary,
// custom-role administration (rename / delete), organization audit events
// (branches, Business Units), the branch-delete FK refusal, and the
// leave maker≠checker rule the workspaces now surface. Real Postgres
// (disposable test DB), real RLS, real Session rows, real routers.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string | null;
}

async function login(tenantId: string, role: string, staff: { propertyId: string | null } | "none"): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = staff !== "none" ? await createTestStaff(tenantId, { userId, primaryPropertyId: staff.propertyId }) : null;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  const token = jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" });
  return { token, userId, staffId };
}

async function call(actor: Actor | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}), ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function pay(tenantId: string, propertyId: string, businessUnitId: string, amount: number, status: "COMPLETED" | "PENDING" | "REFUNDED") {
  await withTenant(tenantId, (tx) => tx.payment.create({ data: { tenantId, propertyId, businessUnitId, amount, method: "CASH", status } }));
}

async function auditRows(tenantId: string, action: string) {
  return withTenant(tenantId, (tx) => tx.auditLog.findMany({ where: { tenantId, action }, orderBy: { createdAt: "asc" } }));
}

describe("P1-A — Owner workspace backend (real Postgres, real routers)", { timeout: 60_000 }, () => {
  let A: TestTenant; // two branches: [0] Accommodation + Restaurant, [1] Restaurant only
  let B: TestTenant; // separate tenant, Restaurant-only single branch
  let ownerA: Actor;
  let gmA0: Actor;
  let gmA1: Actor;
  let fdA0: Actor;
  let ownerB: Actor;

  beforeAll(async () => {
    A = await createTestTenant(2);
    B = await createTestTenant(1);
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, A.propertyIds[0]);
    await installUnit(A.tenantId, "restaurant", "ACTIVE", undefined, A.propertyIds[0]);
    await installUnit(A.tenantId, "restaurant", "ACTIVE", undefined, A.propertyIds[1]);
    await installUnit(B.tenantId, "restaurant", "ACTIVE", undefined, B.propertyIds[0]);

    ownerA = await login(A.tenantId, "OWNER", { propertyId: null });
    gmA0 = await login(A.tenantId, "GM", { propertyId: A.propertyIds[0] });
    gmA1 = await login(A.tenantId, "GM", { propertyId: A.propertyIds[1] });
    fdA0 = await login(A.tenantId, "FRONT_DESK", { propertyId: A.propertyIds[0] });
    ownerB = await login(B.tenantId, "OWNER", { propertyId: null });

    await pay(A.tenantId, A.propertyIds[0], "accommodation", 1000, "COMPLETED");
    await pay(A.tenantId, A.propertyIds[0], "restaurant", 250, "COMPLETED");
    await pay(A.tenantId, A.propertyIds[0], "restaurant", 999, "PENDING");
    await pay(A.tenantId, A.propertyIds[0], "restaurant", 75, "REFUNDED");
    await pay(A.tenantId, A.propertyIds[1], "restaurant", 400, "COMPLETED");
    await pay(B.tenantId, B.propertyIds[0], "restaurant", 7777, "COMPLETED");

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(reportingRoutes);
    app.use(roleRoutes);
    app.use(permissionRoutes);
    app.use(propertyRoutes);
    app.use(businessUnitRoutes);
    app.use(leaveRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 180_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    for (const t of [A, B]) if (t) await destroyTestTenant(t.tenantId);
  }, 180_000);

  describe("GET /reports/management-summary (authoritative 'collected')", () => {
    it("401 without a session; 403 without `reports` (Front Desk)", async () => {
      expect((await call(null, "GET", "/reports/management-summary")).status).toBe(401);
      expect((await call(fdA0, "GET", "/reports/management-summary")).status).toBe(403);
    });

    it("Owner sees every branch of their own tenant, grouped by branch and Business Unit; COMPLETED only", async () => {
      const { status, body } = await call(ownerA, "GET", "/reports/management-summary");
      expect(status).toBe(200);
      expect(body.basis.metric).toBe("completed_payments");
      expect(body.scope.propertyId).toBeNull();
      expect(body.totals.today.total).toBe(1650);
      expect(body.totals.pendingPayments).toBe(1);
      expect(body.totals.refundedLast30Days).toEqual({ total: 75, count: 1 });
      const b0 = body.byProperty.find((r: { propertyId: string }) => r.propertyId === A.propertyIds[0]);
      expect(b0.today.total).toBe(1250);
      expect(Object.fromEntries(b0.byBusinessUnit.map((u: { businessUnitId: string; today: { total: number } }) => [u.businessUnitId, u.today.total]))).toEqual({
        accommodation: 1000,
        restaurant: 250,
      });
      // Tenant isolation: tenant B's 7777 is never included.
      expect(JSON.stringify(body)).not.toContain("7777");
      expect(body.byProperty.map((r: { propertyId: string }) => r.propertyId).sort()).toEqual([...A.propertyIds].sort());
    });

    it("Owner can narrow to one branch through the validated property context", async () => {
      const { body } = await call(ownerA, "GET", `/reports/management-summary?propertyId=${A.propertyIds[1]}`);
      expect(body.scope.propertyId).toBe(A.propertyIds[1]);
      expect(body.totals.today.total).toBe(400);
    });

    it("a branch GM is forced to their own branch; asking for another branch is 403", async () => {
      const own = await call(gmA1, "GET", "/reports/management-summary");
      expect(own.status).toBe(200);
      expect(own.body.scope.propertyId).toBe(A.propertyIds[1]);
      expect(own.body.totals.today.total).toBe(400);
      expect(own.body.byProperty.map((r: { propertyId: string }) => r.propertyId)).toEqual([A.propertyIds[1]]);
      expect((await call(gmA1, "GET", `/reports/management-summary?propertyId=${A.propertyIds[0]}`)).status).toBe(403);
      expect((await call(gmA1, "GET", "/reports/management-summary", undefined, { "x-property-id": A.propertyIds[0] })).status).toBe(403);
    });

    it("a Restaurant-only tenant gets a correct summary (no Accommodation assumed)", async () => {
      const { status, body } = await call(ownerB, "GET", "/reports/management-summary");
      expect(status).toBe(200);
      expect(body.totals.today.total).toBe(7777);
      expect(body.byProperty[0].byBusinessUnit.map((u: { businessUnitId: string }) => u.businessUnitId)).toEqual(["restaurant"]);
    });

    it("another tenant's property id is 404 (no existence leak)", async () => {
      expect((await call(ownerB, "GET", `/reports/management-summary?propertyId=${A.propertyIds[0]}`)).status).toBe(404);
    });
  });

  describe("custom-role administration", () => {
    beforeAll(async () => {
      await createCustomRole(A.tenantId, { key: "BRANCH_MANAGER", name: "Branch manager", scope: "ORGANIZATION" });
      await setRoleResources(A.tenantId, "BRANCH_MANAGER", ["staff", "reports"] as Resource[]);
      await createCustomRole(A.tenantId, { key: "UNUSED_ROLE", name: "Unused", scope: "ORGANIZATION" });
      await setRoleResources(A.tenantId, "UNUSED_ROLE", ["security"] as Resource[]);
      await createTestUser(A.tenantId, "BRANCH_MANAGER");
    });

    it("POST /roles via the API still works for the Owner (UI uses ORGANIZATION scope) and is Owner-only", async () => {
      expect((await call(gmA0, "POST", "/roles", { key: "GM_MADE", name: "x", scope: "ORGANIZATION" })).status).toBe(403);
      const created = await call(ownerA, "POST", "/roles", { key: "THERAPIST", name: "Therapist", scope: "ORGANIZATION" });
      expect(created.status).toBe(201);
      expect(created.body.scope).toBe("ORGANIZATION");
    });

    it("roles catalog reports how many logins hold each role", async () => {
      const { body } = await call(ownerA, "GET", "/permissions/catalog/roles");
      const byKey = Object.fromEntries(body.roles.map((r: { key: string; assignedUsers: number }) => [r.key, r.assignedUsers]));
      expect(byKey.BRANCH_MANAGER).toBe(1);
      expect(byKey.UNUSED_ROLE).toBe(0);
      expect(byKey.GM).toBe(2);
    });

    it("rename: Owner only; custom only; key unchanged; audited", async () => {
      expect((await call(gmA0, "PATCH", "/roles/UNUSED_ROLE", { name: "Hack" })).status).toBe(403);
      expect((await call(ownerA, "PATCH", "/roles/GM", { name: "Boss" })).status).toBe(400);
      expect((await call(ownerA, "PATCH", "/roles/NOPE", { name: "x" })).status).toBe(404);
      expect((await call(ownerA, "PATCH", "/roles/UNUSED_ROLE", { name: "" })).status).toBe(400);
      expect((await call(ownerA, "PATCH", "/roles/UNUSED_ROLE", { name: "Renamed", key: "X" })).status).toBe(400);
      const ok = await call(ownerA, "PATCH", "/roles/UNUSED_ROLE", { name: "Renamed role" });
      expect(ok.status).toBe(200);
      expect(ok.body.key).toBe("UNUSED_ROLE");
      expect(ok.body.name).toBe("Renamed role");
      const rows = await auditRows(A.tenantId, "role.updated");
      expect(rows).toHaveLength(1);
      expect(rows[0].actorUserId).toBe(ownerA.userId);
      expect(rows[0].propertyId).toBeNull();
      expect(rows[0].changes).toEqual([{ field: "name", from: "Unused", to: "Renamed role" }]);
    });

    it("another tenant's Owner cannot see, rename or delete it (404)", async () => {
      expect((await call(ownerB, "PATCH", "/roles/UNUSED_ROLE", { name: "x" })).status).toBe(404);
      expect((await call(ownerB, "DELETE", "/roles/UNUSED_ROLE")).status).toBe(404);
    });

    it("delete: refused for a role held by a login (409), for system roles (400), for non-Owners (403)", async () => {
      const held = await call(ownerA, "DELETE", "/roles/BRANCH_MANAGER");
      expect(held.status).toBe(409);
      expect(held.body.holders).toBe(1);
      expect((await call(ownerA, "DELETE", "/roles/FRONT_DESK")).status).toBe(400);
      expect((await call(gmA0, "DELETE", "/roles/UNUSED_ROLE")).status).toBe(403);
      const role = await withTenant(A.tenantId, (tx) => tx.role.findUnique({ where: { tenantId_key: { tenantId: A.tenantId, key: "BRANCH_MANAGER" } } }));
      expect(role).not.toBeNull();
    });

    it("delete of an unused custom role removes it and its grants, audited with what was removed", async () => {
      const res = await call(ownerA, "DELETE", "/roles/UNUSED_ROLE");
      expect(res.status).toBe(204);
      const [role, grants] = await withTenant(A.tenantId, (tx) =>
        Promise.all([
          tx.role.findUnique({ where: { tenantId_key: { tenantId: A.tenantId, key: "UNUSED_ROLE" } } }),
          tx.rolePermission.count({ where: { tenantId: A.tenantId, role: "UNUSED_ROLE" } }),
        ]),
      );
      expect(role).toBeNull();
      expect(grants).toBe(0);
      const rows = await auditRows(A.tenantId, "role.deleted");
      expect(rows).toHaveLength(1);
      expect(rows[0].metadata).toEqual({ removedPermissions: ["security"] });
    });
  });

  describe("branch administration audit and safe refusal", () => {
    it("PATCH /properties/:id records only changed fields, contact details masked", async () => {
      const res = await call(ownerA, "PATCH", `/properties/${A.propertyIds[1]}?propertyId=${A.propertyIds[1]}`, { name: "Westlands", email: "manager@westlands.example", address: undefined });
      expect(res.status).toBe(200);
      const rows = await auditRows(A.tenantId, "property.updated");
      expect(rows).toHaveLength(1);
      expect(rows[0].propertyId).toBe(A.propertyIds[1]);
      const changes = rows[0].changes as { field: string; to: string }[];
      expect(changes.map((c) => c.field).sort()).toEqual(["email", "name"]);
      expect(changes.find((c) => c.field === "email")!.to).not.toContain("manager@");
      // A no-op save writes nothing.
      await call(ownerA, "PATCH", `/properties/${A.propertyIds[1]}?propertyId=${A.propertyIds[1]}`, { name: "Westlands" });
      expect(await auditRows(A.tenantId, "property.updated")).toHaveLength(1);
    });

    it("a GM cannot edit another branch (403) and edits of their own are audited", async () => {
      expect((await call(gmA1, "PATCH", `/properties/${A.propertyIds[0]}?propertyId=${A.propertyIds[0]}`, { name: "Taken" })).status).toBe(403);
      expect((await call(gmA1, "PATCH", `/properties/${A.propertyIds[0]}`, { name: "Taken" })).status).toBe(404);
      expect((await call(gmA1, "PATCH", `/properties/${A.propertyIds[1]}?propertyId=${A.propertyIds[1]}`, { phone: "+254700000111" })).status).toBe(200);
      const rows = await auditRows(A.tenantId, "property.updated");
      expect(rows.at(-1)!.actorUserId).toBe(gmA1.userId);
    });

    it("POST /properties is audited; DELETE of a branch with staff is a clean 409, not a 500", async () => {
      const created = await call(ownerA, "POST", "/properties", { name: "Pop-up", email: "popup@example.test" });
      expect(created.status).toBe(201);
      expect((await auditRows(A.tenantId, "property.created")).map((r) => r.resourceId)).toContain(created.body.id);
      await createTestStaff(A.tenantId, { primaryPropertyId: created.body.id });
      const refused = await call(ownerA, "DELETE", `/properties/${created.body.id}`);
      expect(refused.status).toBe(409);
      expect(await withTenant(A.tenantId, (tx) => tx.property.count({ where: { id: created.body.id } }))).toBe(1);
      expect((await auditRows(A.tenantId, "property.deleted")).map((r) => r.resourceId)).not.toContain(created.body.id);
      await withTenant(A.tenantId, (tx) => tx.staff.deleteMany({ where: { primaryPropertyId: created.body.id } }));
      expect((await call(ownerA, "DELETE", `/properties/${created.body.id}`)).status).toBe(204);
      const deleted = (await auditRows(A.tenantId, "property.deleted")).find((r) => r.resourceId === created.body.id)!;
      expect(deleted.propertyId).toBeNull();
    });

    it("Business Unit activation and status changes are audited; a GM without business_units_manage is refused", async () => {
      expect((await call(gmA1, "POST", "/business-units/spa/install", {})).status).toBe(403);
      const installed = await call(ownerA, "POST", `/business-units/spa/install?propertyId=${A.propertyIds[1]}`, {});
      expect(installed.status).toBe(201);
      const inst = await auditRows(A.tenantId, "business_unit.installed");
      expect(inst).toHaveLength(1);
      expect(inst[0].propertyId).toBe(A.propertyIds[1]);
      expect(inst[0].businessUnitId).toBe("spa");
      const suspended = await call(ownerA, "PATCH", `/business-units/spa?propertyId=${A.propertyIds[1]}`, { status: "SUSPENDED" });
      expect(suspended.status).toBe(200);
      const changed = await auditRows(A.tenantId, "business_unit.status_changed");
      expect(changed).toHaveLength(1);
      expect(changed[0].changes).toEqual([{ field: "status", from: "ACTIVE", to: "SUSPENDED" }]);
    });
  });

  describe("leave decisions: maker is not checker (DEF-13)", () => {
    it("a manager cannot decide their own leave request; another manager can", async () => {
      const own = await createLeaveRequest(A.tenantId, { propertyId: A.propertyIds[0], staffId: gmA0.staffId!, type: "ANNUAL", startDate: "2026-12-01", endDate: "2026-12-03" });
      const self = await call(gmA0, "PATCH", `/leave-requests/${own.id}/decide`, { status: "APPROVED" });
      expect(self.status).toBe(403);
      const still = await withTenant(A.tenantId, (tx) => tx.leaveRequest.findUniqueOrThrow({ where: { id: own.id } }));
      expect(still.status).toBe("PENDING");
      // A GM of the other branch cannot decide it either (branch isolation).
      expect((await call(gmA1, "PATCH", `/leave-requests/${own.id}/decide`, { status: "APPROVED" })).status).toBe(404);
      // The Owner (a different person with a staff record) can.
      const decided = await call(ownerA, "PATCH", `/leave-requests/${own.id}/decide`, { status: "APPROVED" });
      expect(decided.status).toBe(200);
      expect(decided.body.approvedByStaffId).toBe(ownerA.staffId);
    });
  });
});
