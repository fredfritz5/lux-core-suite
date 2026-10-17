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
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import reportingRoutes from "../../modules/reporting/reportingRoutes.js";
import roleRoutes from "../../modules/roles/roleRoutes.js";
import permissionRoutes from "../../modules/permissions/permissionRoutes.js";
import propertyRoutes from "../../modules/properties/propertyRoutes.js";
import businessUnitRoutes from "../../modules/businessUnits/businessUnitRoutes.js";
import subscriptionRoutes from "../../modules/subscriptions/subscriptionRoutes.js";
import leaveRoutes from "../../modules/leave/leaveRoutes.js";
import staffShiftRoutes from "../../modules/staffShifts/staffShiftRoutes.js";
import workAssignmentRoutes from "../../modules/workAssignments/workAssignmentRoutes.js";
import paymentRoutes from "../../modules/payments/paymentRoutes.js";
import auditRoutes from "../../modules/audit/auditRoutes.js";
import staffRoutes from "../../modules/staff/staffRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// P1-B — every API the General Manager workspace (/dashboard/manage)
// calls, exercised for the boundaries the brief names: branch isolation
// in a multi-branch tenant, a Restaurant-only tenant (no Accommodation
// assumed), a custom role with fewer keys, and the Owner-only authority a
// GM must NOT have. Real Postgres, real RLS, real routers.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string | null;
}

async function login(tenantId: string, role: string, propertyId: string | null): Promise<Actor> {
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

describe("P1-B — General Manager workspace APIs (real Postgres, real routers)", { timeout: 60_000 }, () => {
  let H: TestTenant; // multi-branch hotel group: [0] Accommodation+Restaurant, [1] Restaurant
  let R: TestTenant; // Restaurant-only single branch
  let ownerH: Actor;
  let gmH0: Actor;
  let gmH1: Actor;
  let gmR: Actor;
  let lightManager: Actor; // custom: reports + staff only

  beforeAll(async () => {
    H = await createTestTenant(2);
    R = await createTestTenant(1);
    await installUnit(H.tenantId, "accommodation", "ACTIVE", undefined, H.propertyIds[0]);
    await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, H.propertyIds[0]);
    await installUnit(H.tenantId, "restaurant", "ACTIVE", undefined, H.propertyIds[1]);
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);
    await createCustomRole(H.tenantId, { key: "LIGHT_MANAGER", name: "Light manager", scope: "ORGANIZATION" });
    await setRoleResources(H.tenantId, "LIGHT_MANAGER", ["reports", "staff"] as Resource[]);

    ownerH = await login(H.tenantId, "OWNER", null);
    gmH0 = await login(H.tenantId, "GM", H.propertyIds[0]);
    gmH1 = await login(H.tenantId, "GM", H.propertyIds[1]);
    gmR = await login(R.tenantId, "GM", R.propertyIds[0]);
    lightManager = await login(H.tenantId, "LIGHT_MANAGER", H.propertyIds[1]);

    // Branch data the overview reads.
    const otherStaff0 = await createTestStaff(H.tenantId, { primaryPropertyId: H.propertyIds[0] });
    const otherStaff1 = await createTestStaff(H.tenantId, { primaryPropertyId: H.propertyIds[1] });
    await withTenant(H.tenantId, async (tx) => {
      await tx.staffShift.create({ data: { tenantId: H.tenantId, propertyId: H.propertyIds[0], staffId: otherStaff0, date: new Date(today), period: "MORNING", status: "PRESENT" } });
      await tx.staffShift.create({ data: { tenantId: H.tenantId, propertyId: H.propertyIds[1], staffId: otherStaff1, date: new Date(today), period: "MORNING", status: "ABSENT" } });
      await tx.payment.create({ data: { tenantId: H.tenantId, propertyId: H.propertyIds[0], businessUnitId: "restaurant", amount: 300, method: "CASH", status: "COMPLETED" } });
      await tx.payment.create({ data: { tenantId: H.tenantId, propertyId: H.propertyIds[1], businessUnitId: "restaurant", amount: 120, method: "CASH", status: "COMPLETED" } });
      // Tenant-level and branch-level audit rows for the scope check.
      await recordAuditEvent(tx, H.tenantId, { action: "role.created", resourceType: "role", resourceId: "X", propertyId: null, actor: { type: "SYSTEM", label: "internal" } });
      await recordAuditEvent(tx, H.tenantId, { action: "property.updated", resourceType: "property", resourceId: H.propertyIds[0], propertyId: H.propertyIds[0], actor: { type: "SYSTEM", label: "internal" } });
      await recordAuditEvent(tx, H.tenantId, { action: "property.updated", resourceType: "property", resourceId: H.propertyIds[1], propertyId: H.propertyIds[1], actor: { type: "SYSTEM", label: "internal" } });
    });
    await createLeaveRequest(H.tenantId, { propertyId: H.propertyIds[0], staffId: otherStaff0, type: "SICK", startDate: today, endDate: today });
    await createLeaveRequest(H.tenantId, { propertyId: H.propertyIds[1], staffId: otherStaff1, type: "ANNUAL", startDate: today, endDate: today });
    await withTenant(R.tenantId, (tx) => tx.payment.create({ data: { tenantId: R.tenantId, propertyId: R.propertyIds[0], businessUnitId: "restaurant", amount: 55, method: "CASH", status: "COMPLETED" } }));
    // The audit-view default grant applies to NEW tenants' GM; make it explicit here.
    const gmGrants = await withTenant(H.tenantId, (tx) => tx.rolePermission.findMany({ where: { tenantId: H.tenantId, role: "GM" }, select: { resource: true } }));
    if (!gmGrants.some((g) => g.resource === "audit.view")) {
      await setRoleResources(H.tenantId, "GM", [...gmGrants.map((g) => g.resource), "audit.view"] as Resource[]);
    }

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    for (const r of [reportingRoutes, roleRoutes, permissionRoutes, propertyRoutes, businessUnitRoutes, subscriptionRoutes, leaveRoutes, staffShiftRoutes, workAssignmentRoutes, paymentRoutes, auditRoutes, staffRoutes]) app.use(r);
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 180_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    for (const t of [H, R]) if (t) await destroyTestTenant(t.tenantId);
  }, 180_000);

  it("the overview's reads are confined to the GM's own branch (no client value widens them)", async () => {
    const summary = await call(gmH0, "GET", "/reports/management-summary");
    expect(summary.body.byProperty.map((r: { propertyId: string }) => r.propertyId)).toEqual([H.propertyIds[0]]);
    expect(summary.body.totals.today.total).toBe(300);

    const shifts = await call(gmH0, "GET", `/staff-shifts?date=${today}`);
    expect(shifts.status).toBe(200);
    expect(shifts.body.every((s: { propertyId: string }) => s.propertyId === H.propertyIds[0])).toBe(true);
    expect(shifts.body).toHaveLength(1);

    const leave = await call(gmH0, "GET", "/leave-requests?status=PENDING");
    expect(leave.body.every((l: { propertyId: string }) => l.propertyId === H.propertyIds[0])).toBe(true);
    expect(leave.body).toHaveLength(1);

    const staff = await call(gmH0, "GET", "/staff");
    expect(staff.body.every((s: { primaryPropertyId: string }) => s.primaryPropertyId === H.propertyIds[0])).toBe(true);

    for (const path of [`/reports/management-summary?propertyId=${H.propertyIds[1]}`, `/staff-shifts?date=${today}&propertyId=${H.propertyIds[1]}`, `/leave-requests?propertyId=${H.propertyIds[1]}`, `/work-assignments?propertyId=${H.propertyIds[1]}`]) {
      expect((await call(gmH0, "GET", path)).status).toBe(403);
    }
    expect((await call(gmH0, "GET", "/staff", undefined, { "x-property-id": H.propertyIds[1] })).status).toBe(403);
  });

  it("a GM cannot decide another branch's leave (404, no existence leak)", async () => {
    const other = await withTenant(H.tenantId, (tx) => tx.leaveRequest.findFirstOrThrow({ where: { propertyId: H.propertyIds[1] } }));
    expect((await call(gmH0, "PATCH", `/leave-requests/${other.id}/decide`, { status: "APPROVED" })).status).toBe(404);
    const own = await withTenant(H.tenantId, (tx) => tx.leaveRequest.findFirstOrThrow({ where: { propertyId: H.propertyIds[0] } }));
    const decided = await call(gmH0, "PATCH", `/leave-requests/${own.id}/decide`, { status: "REJECTED" });
    expect(decided.status).toBe(200);
    expect(decided.body.approvedByStaffId).toBe(gmH0.staffId);
  });

  it("a GM does NOT hold Owner-only governance: permissions, roles, branches, plan, unit installation", async () => {
    expect((await call(gmH0, "GET", "/role-permissions")).status).toBe(403);
    expect((await call(gmH0, "PUT", "/role-permissions", { role: "GM", resources: ["reports"] })).status).toBe(403);
    expect((await call(gmH0, "GET", "/permissions/catalog/roles")).status).toBe(403);
    expect((await call(gmH0, "POST", "/roles", { key: "GM_ROLE", name: "x", scope: "ORGANIZATION" })).status).toBe(403);
    expect((await call(gmH0, "PATCH", "/roles/LIGHT_MANAGER", { name: "x" })).status).toBe(403);
    expect((await call(gmH0, "DELETE", "/roles/LIGHT_MANAGER")).status).toBe(403);
    expect((await call(gmH0, "POST", "/properties", { name: "New", email: "n@example.test" })).status).toBe(403);
    expect((await call(gmH0, "DELETE", `/properties/${H.propertyIds[0]}`)).status).toBe(403);
    expect((await call(gmH0, "PATCH", "/subscriptions/me/plan", { planId: "anything" })).status).toBe(403);
    expect((await call(gmH0, "POST", "/business-units/spa/install", {})).status).toBe(403);
  });

  it("audit: a GM with audit.view sees only their branch's rows, never tenant-level administration", async () => {
    const res = await call(gmH0, "GET", "/audit-logs?limit=100");
    expect(res.status).toBe(200);
    expect(res.body.scope).toBe("PROPERTY");
    const props = new Set(res.body.items.map((i: { propertyId: string | null }) => i.propertyId));
    expect(props.has(null)).toBe(false);
    expect(props.has(H.propertyIds[1])).toBe(false);
    expect(res.body.items.some((i: { propertyId: string }) => i.propertyId === H.propertyIds[0])).toBe(true);
    // The Owner sees the tenant-level row.
    const owner = await call(ownerH, "GET", "/audit-logs?limit=100&action=role.created");
    expect(owner.body.items.length).toBeGreaterThan(0);
  });

  it("Restaurant-only tenant GM: summary and reports work; Accommodation-only APIs are not assumed", async () => {
    const summary = await call(gmR, "GET", "/reports/management-summary");
    expect(summary.status).toBe(200);
    expect(summary.body.totals.today.total).toBe(55);
    expect(summary.body.byProperty[0].byBusinessUnit.map((u: { businessUnitId: string }) => u.businessUnitId)).toEqual(["restaurant"]);
    expect((await call(gmR, "GET", `/staff-shifts?date=${today}`)).status).toBe(200);
    // Tenant isolation: tenant H's figures never appear.
    expect(JSON.stringify(summary.body)).not.toContain(H.propertyIds[0]);
    // A branch-restricted user is refused any branch but their own before the
    // id is even resolved — the same 403 as for a sibling branch, so another
    // tenant's id leaks nothing.
    expect((await call(gmR, "GET", `/reports/management-summary?propertyId=${H.propertyIds[0]}`)).status).toBe(403);
  });

  it("custom role with reports + staff only: overview reads work at its branch; payment ledger is refused", async () => {
    const summary = await call(lightManager, "GET", "/reports/management-summary");
    expect(summary.status).toBe(200);
    expect(summary.body.totals.today.total).toBe(120);
    expect((await call(lightManager, "GET", `/staff-shifts?date=${today}`)).status).toBe(200);
    expect((await call(lightManager, "GET", "/payments")).status).toBe(403);
    expect((await call(lightManager, "GET", "/audit-logs")).status).toBe(403);
    expect((await call(lightManager, "GET", `/reports/management-summary?propertyId=${H.propertyIds[0]}`)).status).toBe(403);
  });
});
