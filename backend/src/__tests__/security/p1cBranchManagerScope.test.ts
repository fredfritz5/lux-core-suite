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
import { hasPermission, setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import propertyRoutes from "../../modules/properties/propertyRoutes.js";
import staffRoutes from "../../modules/staff/staffRoutes.js";
import staffShiftRoutes from "../../modules/staffShifts/staffShiftRoutes.js";
import maintenanceRoutes from "../../modules/maintenance/maintenanceRoutes.js";
import reportingRoutes from "../../modules/reporting/reportingRoutes.js";
import businessUnitRoutes from "../../modules/businessUnits/businessUnitRoutes.js";
import permissionRoutes from "../../modules/permissions/permissionRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P1-C — what a "Branch Manager" really is in this codebase, proven
// against the real server:
//   * NOT a built-in role. It is a custom role an Owner creates.
//   * Its PROPERTY scope is real: every non-bypass login is confined by
//     attachPropertyContext to its Staff.primaryPropertyId, for reads AND
//     writes, whatever the client sends.
//   * Its BUSINESS-UNIT scope is enforced by the permission gate: a
//     BUSINESS_UNIT role may receive only resources belonging to its unit.
//     This test verifies that the Owner permissions endpoint rejects a
//     cross-unit grant while retaining the permitted Restaurant grant.
//   * Its delegated staff administration is bounded by the WP-8A1 grant
//     ceiling and by its own branch.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string;
}

async function login(tenantId: string, role: string, propertyId: string): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  const token = jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" });
  return { token, userId, staffId };
}

async function call(actor: Actor, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${actor.token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const today = new Date().toISOString().slice(0, 10);

describe("P1-C — Branch Manager custom role: property isolation and Business Unit grant scope", { timeout: 60_000 }, () => {
  let T: TestTenant; // [0] Restaurant + Spa, [1] Restaurant
  let bm0: Actor; // custom BRANCH_MANAGER at branch 0
  let owner: Actor;
  let shift0: string;
  let shift1: string;
  let task1: string;

  beforeAll(async () => {
    T = await createTestTenant(2);
    await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, T.propertyIds[0]);
    await installUnit(T.tenantId, "spa", "ACTIVE", undefined, T.propertyIds[0]);
    await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, T.propertyIds[1]);
    await createCustomRole(T.tenantId, { key: "BRANCH_MANAGER", name: "Branch manager", scope: "ORGANIZATION" });
    await setRoleResources(T.tenantId, "BRANCH_MANAGER", ["staff", "reports", "properties", "maintenance_report", "maintenance_manage"] as Resource[]);
    await createCustomRole(T.tenantId, { key: "MAINT_REPORTER", name: "Maintenance reporter", scope: "ORGANIZATION" });
    await setRoleResources(T.tenantId, "MAINT_REPORTER", ["maintenance_report"] as Resource[]);
    // A Restaurant-scoped role may hold Restaurant resources only.
    await createCustomRole(T.tenantId, { key: "RESTAURANT_ONLY_MGR", name: "Restaurant manager", scope: "BUSINESS_UNIT", businessUnitId: "restaurant" });
    await setRoleResources(T.tenantId, "RESTAURANT_ONLY_MGR", ["restaurant.dashboard.view"] as Resource[]);

    owner = await login(T.tenantId, "OWNER", T.propertyIds[0]);
    bm0 = await login(T.tenantId, "BRANCH_MANAGER", T.propertyIds[0]);
    const s0 = await createTestStaff(T.tenantId, { primaryPropertyId: T.propertyIds[0] });
    const s1 = await createTestStaff(T.tenantId, { primaryPropertyId: T.propertyIds[1] });
    await withTenant(T.tenantId, async (tx) => {
      shift0 = (await tx.staffShift.create({ data: { tenantId: T.tenantId, propertyId: T.propertyIds[0], staffId: s0, date: new Date(today), period: "MORNING" } })).id;
      shift1 = (await tx.staffShift.create({ data: { tenantId: T.tenantId, propertyId: T.propertyIds[1], staffId: s1, date: new Date(today), period: "MORNING" } })).id;
      task1 = (await tx.maintenanceTask.create({ data: { tenantId: T.tenantId, propertyId: T.propertyIds[1], category: "OTHER", priority: "HIGH", description: "Branch 1 leak" } })).id;
    });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    for (const r of [propertyRoutes, staffRoutes, staffShiftRoutes, maintenanceRoutes, reportingRoutes, businessUnitRoutes, permissionRoutes]) app.use(r);
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 180_000);

  afterAll(async () => {
    // beforeAll can fail before app.listen() (for example, when a fixture
    // violates a role's Business Unit grant ceiling). In that case there is
    // no server to close; optional-chaining the close call would never invoke
    // the Promise resolver and would leave Vitest hanging until its timeout.
    if (server?.listening) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        // Close fetch keep-alive sockets so cleanup does not wait for their
        // idle timeout after a failed or completed HTTP test.
        server.closeAllConnections();
      });
    }
    if (T) {
      await withTenant(T.tenantId, (tx) => tx.maintenanceTask.deleteMany({ where: { tenantId: T.tenantId } }));
      await destroyTestTenant(T.tenantId);
    }
  }, 180_000);

  it("the server reports OWN_BRANCH scope for the custom role (what the UI's scope note shows)", async () => {
    const me = await call(bm0, "GET", "/permissions/catalog");
    expect(me.body.me.bypassesPermissionChecks).toBe(false);
    expect(me.body.me.branchScope).toBe("OWN_BRANCH");
  });

  it("property reads are confined to the manager's own branch whatever the client sends", async () => {
    const props = await call(bm0, "GET", "/properties");
    expect(props.body.map((p: { id: string }) => p.id)).toEqual([T.propertyIds[0]]);
    const staff = await call(bm0, "GET", "/staff");
    expect(staff.body.every((s: { primaryPropertyId: string }) => s.primaryPropertyId === T.propertyIds[0])).toBe(true);
    for (const [path, hdr] of [
      [`/staff?propertyId=${T.propertyIds[1]}`, {}],
      [`/staff-shifts?date=${today}`, { "x-property-id": T.propertyIds[1] }],
      [`/maintenance-tasks?propertyId=${T.propertyIds[1]}`, {}],
      [`/reports/management-summary?propertyId=${T.propertyIds[1]}`, {}],
      [`/my-business-units?propertyId=${T.propertyIds[1]}`, {}],
    ] as const) {
      expect((await call(bm0, "GET", path, undefined, hdr)).status).toBe(403);
    }
  });

  it("property writes: own branch details 200, another branch refused; attendance only on own branch's shifts", async () => {
    expect((await call(bm0, "PATCH", `/properties/${T.propertyIds[0]}?propertyId=${T.propertyIds[0]}`, { phone: "+254711000000" })).status).toBe(200);
    expect((await call(bm0, "PATCH", `/properties/${T.propertyIds[1]}?propertyId=${T.propertyIds[1]}`, { name: "Hijack" })).status).toBe(403);
    expect((await call(bm0, "PATCH", `/properties/${T.propertyIds[1]}`, { name: "Hijack" })).status).toBe(404);
    const unchanged = await withTenant(T.tenantId, (tx) => tx.property.findUniqueOrThrow({ where: { id: T.propertyIds[1] } }));
    expect(unchanged.name).not.toBe("Hijack");

    expect((await call(bm0, "PATCH", `/staff-shifts/${shift0}/clock-in`, {})).status).toBe(200);
    expect((await call(bm0, "PATCH", `/staff-shifts/${shift1}/clock-in`, {})).status).toBe(404);
    expect((await call(bm0, "PATCH", `/staff-shifts/${shift1}/attendance`, { status: "ABSENT" })).status).toBe(404);
    const other = await withTenant(T.tenantId, (tx) => tx.staffShift.findUniqueOrThrow({ where: { id: shift1 } }));
    expect(other.actualClockIn).toBeNull();
    expect(other.status).toBe("SCHEDULED");
    expect((await call(bm0, "PATCH", `/maintenance-tasks/${task1}/start`, {})).status).toBe(404);
  });

  it("delegated staff administration stays inside the branch and under the grant ceiling", async () => {
    expect((await call(bm0, "POST", "/staff", { fullName: "Elsewhere", primaryPropertyId: T.propertyIds[1] })).status).toBe(403);
    const created = await call(bm0, "POST", "/staff", { fullName: "New hire" });
    expect(created.status).toBe(201);
    expect(created.body.primaryPropertyId).toBe(T.propertyIds[0]);
    // A stronger role (GM) exceeds the manager's own authority.
    expect((await call(bm0, "POST", `/staff/${created.body.id}/grant-access`, { email: `gm-${Date.now()}@example.test`, password: "password123", role: "GM" })).status).toBe(403);
    // A role whose permissions are a subset is allowed.
    const ok = await call(bm0, "POST", `/staff/${created.body.id}/grant-access`, { email: `mr-${Date.now()}@example.test`, password: "password123", role: "MAINT_REPORTER" });
    expect(ok.status).toBe(201);
    // Owner-only actions remain refused.
    expect((await call(bm0, "POST", "/properties", { name: "x", email: "x@example.test" })).status).toBe(403);
    expect((await call(bm0, "POST", "/business-units/gym/install", {})).status).toBe(403);
  });

  it("a Business-Unit-scoped role cannot receive permissions from another unit", async () => {
    const role = await withTenant(T.tenantId, (tx) => tx.role.findUniqueOrThrow({ where: { tenantId_key: { tenantId: T.tenantId, key: "RESTAURANT_ONLY_MGR" } } }));
    expect(role.scope).toBe("BUSINESS_UNIT");
    expect(role.businessUnitId).toBe("restaurant");
    expect(await hasPermission(T.tenantId, "RESTAURANT_ONLY_MGR", "restaurant.dashboard.view" as Resource)).toBe(true);
    expect(await hasPermission(T.tenantId, "RESTAURANT_ONLY_MGR", "spa.appointments.view" as Resource)).toBe(false);

    const response = await call(owner, "PUT", "/role-permissions", {
      role: "RESTAURANT_ONLY_MGR",
      resources: ["restaurant.dashboard.view", "spa.appointments.view"],
    });
    expect(response.status).toBe(400);
    expect(response.body.resources).toEqual(["spa.appointments.view"]);
    // A rejected replacement is atomic: the permitted grant remains intact.
    expect(await hasPermission(T.tenantId, "RESTAURANT_ONLY_MGR", "restaurant.dashboard.view" as Resource)).toBe(true);
    expect(await hasPermission(T.tenantId, "RESTAURANT_ONLY_MGR", "spa.appointments.view" as Resource)).toBe(false);
  });
});
