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
import { createCustomRole, countRoleHolders, getRole } from "../../modules/roles/roleService.js";
import { getExplicitResourcesByRole, resourceFitsRoleScope, setRoleResources } from "../../modules/permissions/permissionService.js";
import { RESOURCES } from "../../modules/permissions/permissionCatalog.js";
import { ROLE_TEMPLATES, applyRoleTemplate, listTemplatesForTenant, TemplateUnitNotInstalledError, TemplateNotApplicableError } from "../../modules/roles/roleTemplates.js";
import roleTemplateRoutes from "../../modules/roles/roleTemplateRoutes.js";
import maintenanceRoutes from "../../modules/maintenance/maintenanceRoutes.js";
import workAssignmentRoutes from "../../modules/workAssignments/workAssignmentRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-8C — own-work authorization and role templates (real Postgres, real
// middleware chain, nothing mocked).

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string | null;
}

async function login(tenantId: string, role: string, propertyId: string | null, withStaff = true): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = withStaff ? await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId }) : null;
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  return { token: jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" }), userId, staffId };
}

async function call(actor: Actor, method: string, path: string, opts: { body?: object; property?: string } = {}) {
  const h: Record<string, string> = { Authorization: `Bearer ${actor.token}` };
  if (opts.property) h["x-property-id"] = opts.property;
  if (opts.body) h["Content-Type"] = "application/json";
  return fetch(`${baseUrl}${path}`, { method, headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined });
}

describe("WP-8C — role templates (catalogue integrity)", () => {
  it("recovers the Matrix's 38 templates (36 tenant-applicable) and carries exactly the three opt-in Phase 5 Bar templates on top", () => {
    // Phase 5 added three OPT-IN narrow Bar templates; none is applied automatically and the original 38 are unchanged.
    const PHASE5 = ["BAR_WAITER", "BAR_PREP", "BAR_CASHIER"];
    const original = ROLE_TEMPLATES.filter((t) => !PHASE5.includes(t.key));
    expect(original).toHaveLength(38);
    expect(original.filter((t) => t.tenantApplicable)).toHaveLength(36);
    expect(ROLE_TEMPLATES.filter((t) => PHASE5.includes(t.key)).map((t) => t.key).sort()).toEqual([...PHASE5].sort());
    expect(ROLE_TEMPLATES).toHaveLength(41);
    expect(new Set(ROLE_TEMPLATES.map((t) => t.key)).size).toBe(41);
  });

  it("every granted key exists in the real permission catalogue and fits its own business-unit scope", () => {
    const known = new Set<string>(RESOURCES);
    for (const t of ROLE_TEMPLATES) {
      for (const r of t.resources) expect(known.has(r), `${t.key}: ${r}`).toBe(true);
      const role = t.businessUnitId ? { scope: "BUSINESS_UNIT", businessUnitId: t.businessUnitId } : { scope: "ORGANIZATION", businessUnitId: null };
      for (const r of t.resources) expect(resourceFitsRoleScope(role, r), `${t.key} cannot hold ${r}`).toBe(true);
    }
  });

  it("a template never substitutes a broader existing key for a missing one", () => {
    const waiter = ROLE_TEMPLATES.find((t) => t.key === "WAITER")!;
    // Phase 1(b): the narrow take key now exists, so the Waiter template is complete and carries NONE of the broad keys.
    expect(waiter.pendingKeys).toEqual([]);
    expect(waiter.readiness).toBe("READY");
    expect(waiter.resources).toContain("restaurant.orders.take");
    for (const broad of ["kitchen_manage", "kitchen_orders", "restaurant.orders.settle", "restaurant.pos.void", "restaurant.pos.discount", "restaurant.pos.refund"]) expect(waiter.resources).not.toContain(broad);
    // A template that still depends on a later feature says so (the Host needs the table-seating key).
    expect(ROLE_TEMPLATES.find((t) => t.key === "HOST")!.readiness).toBe("PARTIAL");
    const therapist = ROLE_TEMPLATES.find((t) => t.key === "THERAPIST")!;
    expect(therapist.resources).not.toContain("spa.appointments.manage");
    // Financial authority is flagged, not hidden.
    expect(ROLE_TEMPLATES.find((t) => t.key === "OUTLET_CASHIER")!.grantsFinancialAuthority).toBe(true);
    expect(ROLE_TEMPLATES.find((t) => t.key === "WAITER")!.grantsFinancialAuthority).toBe(false);
  });

  it("the Reservations Agent template can actually book (uses the real bookings key), is complete, and still takes no cash", () => {
    const agent = ROLE_TEMPLATES.find((t) => t.key === "RESERVATIONS_AGENT")!;
    // Before: it asked for reservations.create/amend/cancel, which do not exist, so only two view keys were granted.
    expect(agent.pendingKeys).toEqual([]);
    expect(agent.readiness).toBe("READY");
    expect(agent.resources).toContain("reservations");
    // No payment, refund or settlement authority comes with it.
    expect(agent.grantsFinancialAuthority).toBe(false);
    for (const money of ["payments", "payments.receive", "payments.refund", "finance", "accounting"]) expect(agent.resources).not.toContain(money);
  });
});

describe("WP-8C — templates applied and own-work enforced (real Postgres, real middleware chain)", { timeout: 60_000 }, () => {
  let T: TestTenant;
  let P1: string;
  let P2: string;
  let owner: Actor;
  let waiter: Actor;
  let tech1: Actor;
  let tech2: Actor;
  let noStaff: Actor;
  let supervisor: Actor;
  const task: Record<string, string> = {};
  const wa: Record<string, string> = {};

  async function newTask(propertyId: string, staffId: string | null, status: "ASSIGNED" | "REPORTED" = "ASSIGNED") {
    return withTenant(T.tenantId, (tx) =>
      tx.maintenanceTask.create({ data: { tenantId: T.tenantId, propertyId, description: "leaking tap", assignedToStaffId: staffId, status } }),
    ).then((t) => t.id);
  }
  async function newWorkAssignment(propertyId: string, staffId: string, status: "PENDING" | "IN_PROGRESS" = "PENDING") {
    return withTenant(T.tenantId, (tx) =>
      tx.workAssignment.create({ data: { tenantId: T.tenantId, propertyId, staffId, assignedEntityType: "MaintenanceTask", assignedEntityId: `e-${Math.random()}`, status } }),
    ).then((w) => w.id);
  }

  beforeAll(async () => {
    T = await createTestTenant(2);
    [P1, P2] = T.propertyIds;
    await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, P1);
    await createCustomRole(T.tenantId, { key: "TECHNICIAN", name: "Technician", scope: "ORGANIZATION" });
    await setRoleResources(T.tenantId, "TECHNICIAN", ["maintenance_report"]);
    await createCustomRole(T.tenantId, { key: "MAINT_SUP", name: "Maintenance supervisor", scope: "ORGANIZATION" });
    await setRoleResources(T.tenantId, "MAINT_SUP", ["maintenance_manage", "maintenance_report", "staff"]);

    owner = await login(T.tenantId, "OWNER", null, false);
    waiter = await login(T.tenantId, "GM", P1); // any non-owner role for gate checks
    tech1 = await login(T.tenantId, "TECHNICIAN", P1);
    tech2 = await login(T.tenantId, "TECHNICIAN", P1);
    supervisor = await login(T.tenantId, "MAINT_SUP", P1);
    noStaff = await login(T.tenantId, "TECHNICIAN", P1, false);

    task.t1 = await newTask(P1, tech1.staffId);
    task.t2 = await newTask(P1, tech2.staffId);
    task.t1other = await newTask(P1, tech1.staffId);
    task.t1p2 = await newTask(P2, tech1.staffId);
    task.unassigned = await newTask(P1, null, "REPORTED");
    wa.a1 = await newWorkAssignment(P1, tech1.staffId!);
    wa.a1b = await newWorkAssignment(P1, tech1.staffId!);
    wa.a1c = await newWorkAssignment(P1, tech1.staffId!);
    wa.a2 = await newWorkAssignment(P1, tech2.staffId!);
    wa.a1p2 = await newWorkAssignment(P2, tech1.staffId!);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(maintenanceRoutes);
    app.use(workAssignmentRoutes);
    app.use(roleTemplateRoutes);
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

  // ------------------------------------------------------------- templates
  it("applying a template creates an inert, scoped, audited role and grants nobody anything", async () => {
    const result = await applyRoleTemplate(T.tenantId, "WAITER");
    expect(result.role.key).toBe("WAITER");
    expect(result.role.scope).toBe("BUSINESS_UNIT");
    expect(result.role.businessUnitId).toBe("restaurant");
    const grants = (await getExplicitResourcesByRole(T.tenantId)).get("WAITER") ?? [];
    expect(grants.sort()).toEqual(ROLE_TEMPLATES.find((t) => t.key === "WAITER")!.resources.slice().sort());
    expect((await countRoleHolders(T.tenantId)).get("WAITER") ?? 0).toBe(0);
    const audit = await withTenant(T.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: T.tenantId, action: "role.template.applied" } }));
    expect(audit).toBe(1);
    expect((await getRole(T.tenantId, "WAITER"))?.scope).toBe("BUSINESS_UNIT");
  });

  it("never overwrites an existing role, refuses a unit that isn't active, and refuses platform-tier templates", async () => {
    await expect(applyRoleTemplate(T.tenantId, "WAITER")).rejects.toThrow();
    await expect(applyRoleTemplate(T.tenantId, "SPA_MANAGER")).rejects.toBeInstanceOf(TemplateUnitNotInstalledError);
    await expect(applyRoleTemplate(T.tenantId, "PLATFORM_SUPPORT")).rejects.toBeInstanceOf(TemplateNotApplicableError);
    const list = await listTemplatesForTenant(T.tenantId);
    expect(list.find((t) => t.key === "WAITER")!.unitActive).toBe(true);
    expect(list.find((t) => t.key === "SPA_MANAGER")!.unitActive).toBe(false);
    expect(list.some((t) => t.key === "PLATFORM_SUPPORT")).toBe(false);
  });

  it("only the Owner can list or apply templates over HTTP", async () => {
    expect((await call(waiter, "GET", "/role-templates")).status).toBe(403);
    expect((await call(waiter, "POST", "/role-templates/BARTENDER/apply", { body: {} })).status).toBe(403);
    expect((await call(owner, "GET", "/role-templates")).status).toBe(200);
    expect((await call(owner, "POST", "/role-templates/STOREKEEPER/apply", { body: {} })).status).toBe(201);
    expect((await call(owner, "POST", "/role-templates/STOREKEEPER/apply", { body: {} })).status).toBe(409);
    expect((await call(owner, "POST", "/role-templates/NOPE/apply", { body: {} })).status).toBe(404);
  });

  // ------------------------------------------------------------- own work
  it("a technician advances only their own assigned maintenance task", async () => {
    expect((await call(tech1, "PATCH", `/maintenance-tasks/${task.t1}/my/start`)).status).toBe(200);
    const done = await call(tech1, "PATCH", `/maintenance-tasks/${task.t1}/my/complete`, { body: { resolutionNotes: "washer replaced" } });
    expect(done.status).toBe(200);
    expect((await done.json()).status).toBe("COMPLETED");
  });

  it("another worker's task, an unassigned task and a task at another branch all look like 'not found'", async () => {
    expect((await call(tech1, "PATCH", `/maintenance-tasks/${task.t2}/my/start`)).status).toBe(404);
    expect((await call(tech1, "PATCH", `/maintenance-tasks/${task.unassigned}/my/start`)).status).toBe(404);
    // Assigned to tech1, but at P2 while tech1 operates at P1.
    expect((await call(tech1, "PATCH", `/maintenance-tasks/${task.t1p2}/my/start`)).status).toBe(404);
    // The untouched task really was not changed.
    const t2 = await withTenant(T.tenantId, (tx) => tx.maintenanceTask.findUniqueOrThrow({ where: { id: task.t2 } }));
    expect(t2.status).toBe("ASSIGNED");
  });

  it("a client-supplied staff id is never used to establish ownership", async () => {
    const r = await call(tech1, "PATCH", `/maintenance-tasks/${task.t2}/my/start?staffId=${tech2.staffId}`, { body: { staffId: tech2.staffId, assignedToStaffId: tech2.staffId } });
    expect(r.status).toBe(404);
  });

  it("own-work never grants supervisory powers: cancel/start-any/assign still need maintenance_manage", async () => {
    expect((await call(tech1, "PATCH", `/maintenance-tasks/${task.t1other}/cancel`)).status).toBe(403);
    expect((await call(tech1, "PATCH", `/maintenance-tasks/${task.t1other}/start`)).status).toBe(403);
    // The supervisor keeps the broad path.
    expect((await call(supervisor, "PATCH", `/maintenance-tasks/${task.t2}/start`)).status).toBe(200);
  });

  it("a login with no staff profile has no own work at all (and, in a multi-branch tenant, no branch either)", async () => {
    expect([403, 404]).toContain((await call(noStaff, "PATCH", `/maintenance-tasks/${task.t1other}/my/start`)).status);
    expect([403, 404]).toContain((await call(noStaff, "PATCH", `/work-assignments/${wa.a1}/my-status`, { body: { status: "IN_PROGRESS" } })).status);
  });

  it("a worker moves their own work assignment forward only: start, then finish", async () => {
    expect((await call(tech1, "PATCH", `/work-assignments/${wa.a1}/my-status`, { body: { status: "COMPLETED" } })).status).toBe(409); // cannot skip a step
    expect((await call(tech1, "PATCH", `/work-assignments/${wa.a1}/my-status`, { body: { status: "IN_PROGRESS" } })).status).toBe(200);
    const done = await call(tech1, "PATCH", `/work-assignments/${wa.a1}/my-status`, { body: { status: "COMPLETED" } });
    expect(done.status).toBe(200);
    expect((await done.json()).completedAt).toBeTruthy();
    expect((await call(tech1, "PATCH", `/work-assignments/${wa.a1}/my-status`, { body: { status: "IN_PROGRESS" } })).status).toBe(409); // cannot reopen
    expect((await call(tech1, "PATCH", `/work-assignments/${wa.a1b}/my-status`, { body: { status: "CANCELLED" } })).status).toBe(409); // cancelling is supervisory
  });

  it("work assignments of other people or other branches are invisible", async () => {
    expect((await call(tech1, "PATCH", `/work-assignments/${wa.a2}/my-status`, { body: { status: "IN_PROGRESS" } })).status).toBe(404);
    expect((await call(tech1, "PATCH", `/work-assignments/${wa.a1p2}/my-status`, { body: { status: "IN_PROGRESS" } })).status).toBe(404);
    const untouched = await withTenant(T.tenantId, (tx) => tx.workAssignment.findUniqueOrThrow({ where: { id: wa.a2 } }));
    expect(untouched.status).toBe("PENDING");
  });
});
