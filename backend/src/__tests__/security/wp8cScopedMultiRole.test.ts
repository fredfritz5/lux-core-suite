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
import { requireBusinessUnit } from "../../modules/businessUnits/businessUnitMiddleware.js";
import { requireAuth } from "../../modules/auth/authMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
import { requirePermission } from "../../modules/permissions/permissionMiddleware.js";
import { createCustomRole, deleteCustomRole, RoleInUseError } from "../../modules/roles/roleService.js";
import { setRoleResources } from "../../modules/permissions/permissionService.js";
import type { Resource } from "../../modules/permissions/permissionCatalog.js";
import { assignRole, changePrimaryRole, revokeAssignment } from "../../modules/staff/roleAssignmentService.js";
import roleAssignmentRoutes from "../../modules/staff/roleAssignmentRoutes.js";
import permissionRoutes from "../../modules/permissions/permissionRoutes.js";
import propertyRoutes from "../../modules/properties/propertyRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-8C — scoped multi-role assignment. Same discipline as WP-8A1: real
// PostgreSQL (the disposable test DB), real RLS through app_user, real Session
// rows, requests through the REAL requireAuth -> attachPropertyContext ->
// requireBusinessUnit -> requirePermission chain. The "probe" routes below are
// the smallest possible handlers behind the production gates; they exist so
// each question ("may this login do <key> at <branch> in <unit>?") is asked
// exactly the way a production route asks it.

const PASSWORD = "password123";
let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
  userId: string;
  staffId: string;
  sessionId: string;
}

async function login(tenantId: string, role: string, propertyId: string | null): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  const token = jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" });
  return { token, userId, staffId, sessionId: result.sessionId };
}

async function call(actor: Actor | null, method: string, path: string, opts: { body?: object; property?: string } = {}) {
  const h: Record<string, string> = {};
  if (actor) h.Authorization = `Bearer ${actor.token}`;
  if (opts.property) h["x-property-id"] = opts.property;
  let payload: string | undefined;
  if (opts.body) {
    h["Content-Type"] = "application/json";
    payload = JSON.stringify(opts.body);
  }
  return fetch(`${baseUrl}${path}`, { method, headers: h, body: payload });
}

async function defineRole(tenantId: string, key: string, resources: Resource[], scope: "ORGANIZATION" | "BUSINESS_UNIT" = "ORGANIZATION", businessUnitId?: string) {
  await createCustomRole(tenantId, { key, name: key, scope, businessUnitId });
  await setRoleResources(tenantId, key, resources);
}

describe("WP-8C — scoped multi-role assignment (real Postgres, real middleware chain)", { timeout: 60_000 }, () => {
  let T: TestTenant; // two branches
  let U: TestTenant; // another organization
  let R: TestTenant; // standalone Restaurant: one branch, no Accommodation
  let P1: string;
  let P2: string;

  let owner: Actor;
  let mary: Actor; // RECEPTION @P1 (single role, legacy shape)
  let john: Actor; // WAITER @P1 + CASHIER @P1 (two roles, same branch)
  let jane: Actor; // WAITER @P1 + CASHIER @P2
  let peter: Actor; // RECEPTION @P1 + CASHIER @P2 (confused-deputy probe)
  let sam: Actor; // WAITER @P1 + SUPERVISOR(kitchen+bar) narrowed to restaurant @P1
  let kate: Actor; // CASHIER @P1, WAITER assignment @P2 where restaurant is NOT installed
  let lena: Actor; // primary RECEPTION @P2 + CASHIER assignment @P1 (default-branch ordering)
  let gmTarget: Actor; // a General Manager the staff manager must not be able to demote
  let mgr: Actor; // STAFFMGR @P1: staff + reservations
  let target: Actor; // an ordinary staff member @P1 that mgr manages
  let target2: Actor; // second target
  let ownerU: Actor;
  let waiterR: Actor; // standalone restaurant waiter
  let ownerR: Actor;

  beforeAll(async () => {
    T = await createTestTenant(2);
    U = await createTestTenant(1);
    R = await createTestTenant(1);
    [P1, P2] = T.propertyIds;

    // Restaurant + Bar + Accommodation at P1; Accommodation only at P2.
    await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, P1);
    await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, P2);
    await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, P1);
    await installUnit(T.tenantId, "bar", "ACTIVE", undefined, P1);
    // Standalone Restaurant organization: Restaurant only, never Accommodation.
    await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);

    for (const tenantId of [T.tenantId, R.tenantId]) {
      await defineRole(tenantId, "WAITER", ["kitchen_orders", "restaurant.tables.view"]);
      await defineRole(tenantId, "CASHIER", ["payments"]);
      await defineRole(tenantId, "RECEPTION", ["reservations"]);
    }
    await defineRole(T.tenantId, "SUPERVISOR", ["kitchen_orders", "bar.orders.manage", "bar.orders.view"]);
    await defineRole(T.tenantId, "STAFFMGR", ["staff", "reservations"]);
    await defineRole(T.tenantId, "BARTENDER", ["bar.orders.manage", "bar.orders.view"], "BUSINESS_UNIT", "bar");

    owner = await login(T.tenantId, "OWNER", null);
    mary = await login(T.tenantId, "RECEPTION", P1);
    john = await login(T.tenantId, "WAITER", P1);
    jane = await login(T.tenantId, "WAITER", P1);
    peter = await login(T.tenantId, "RECEPTION", P1);
    sam = await login(T.tenantId, "WAITER", P1);
    kate = await login(T.tenantId, "CASHIER", P1);
    mgr = await login(T.tenantId, "STAFFMGR", P1);
    lena = await login(T.tenantId, "RECEPTION", P2);
    gmTarget = await login(T.tenantId, "GM", P1);
    target = await login(T.tenantId, "WAITER", P1);
    target2 = await login(T.tenantId, "WAITER", P1);
    ownerU = await login(U.tenantId, "OWNER", null);
    ownerR = await login(R.tenantId, "OWNER", null);
    waiterR = await login(R.tenantId, "WAITER", R.propertyIds[0]);

    const ownerActor = { userId: (await prisma.user.findFirstOrThrow({ where: { tenantId: T.tenantId, role: "OWNER" } })).id, role: "OWNER", unrestricted: true };
    const give = (a: Actor, roleKey: string, propertyId: string, businessUnitId?: string) =>
      assignRole(T.tenantId, ownerActor, a.staffId, { roleKey, propertyId, businessUnitId }, undefined);
    await give(john, "CASHIER", P1);
    await give(jane, "CASHIER", P2);
    await give(peter, "CASHIER", P2);
    await give(sam, "SUPERVISOR", P1, "restaurant");
    await give(kate, "WAITER", P2);
    await give(lena, "CASHIER", P1);

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    const probe = (path: string, resource: Resource, unit?: string) =>
      app.get(path, requireAuth, attachPropertyContext, ...(unit ? [requireBusinessUnit(unit)] : []), requirePermission(resource), (req, res) => {
        res.json({ ok: true, propertyId: req.propertyContext?.propertyId, role: req.auth!.role });
      });
    probe("/probe/orders", "kitchen_orders", "restaurant");
    probe("/probe/cashier", "payments");
    probe("/probe/reception", "reservations");
    probe("/probe/bar", "bar.orders.manage", "bar");
    app.use(roleAssignmentRoutes);
    app.use(permissionRoutes);
    app.use(propertyRoutes);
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
    for (const t of [T, U, R]) await destroyTestTenant(t.tenantId);
  });

  // ------------------------------------------------------------------ 1-2
  it("a single-role login behaves exactly as before WP-8C", async () => {
    expect((await call(mary, "GET", "/probe/reception", { property: P1 })).status).toBe(200);
    expect((await call(mary, "GET", "/probe/cashier", { property: P1 })).status).toBe(403);
    // No explicit branch: defaults to its own branch.
    const r = await call(mary, "GET", "/probe/reception");
    expect(r.status).toBe(200);
    expect((await r.json()).propertyId).toBe(P1);
    // Cannot step into a branch it has no role at.
    expect((await call(mary, "GET", "/probe/reception", { property: P2 })).status).toBe(403);
  });

  it("two roles at the same branch combine there", async () => {
    expect((await call(john, "GET", "/probe/orders", { property: P1 })).status).toBe(200); // primary WAITER
    expect((await call(john, "GET", "/probe/cashier", { property: P1 })).status).toBe(200); // assigned CASHIER
    expect((await call(john, "GET", "/probe/reception", { property: P1 })).status).toBe(403); // never held
  });

  // ------------------------------------------------------------------ 4, 19
  it("different roles at different branches stay at their own branch; switching property never escalates", async () => {
    // jane: waiter at P1, cashier at P2.
    expect((await call(jane, "GET", "/probe/orders", { property: P1 })).status).toBe(200);
    expect((await call(jane, "GET", "/probe/cashier", { property: P1 })).status).toBe(403);
    expect((await call(jane, "GET", "/probe/cashier", { property: P2 })).status).toBe(200);
    // The waiter grant does not follow her to P2 (and restaurant is not even installed there).
    expect((await call(jane, "GET", "/probe/orders", { property: P2 })).status).toBe(403);
  });

  it("confused deputy: a permission from assignment A is never combined with the scope of assignment B", async () => {
    // peter: RECEPTION (primary, P1) + CASHIER (assignment, P2).
    expect((await call(peter, "GET", "/probe/reception", { property: P1 })).status).toBe(200);
    expect((await call(peter, "GET", "/probe/cashier", { property: P1 })).status).toBe(403); // cashier is a P2 grant
    expect((await call(peter, "GET", "/probe/cashier", { property: P2 })).status).toBe(200);
    expect((await call(peter, "GET", "/probe/reception", { property: P2 })).status).toBe(403); // reception is a P1 grant
    // Pooled view (the wrong implementation) would let him do both everywhere; /my-access shows the true split.
    const access = await (await call(peter, "GET", "/my-access")).json();
    const byBranch = Object.fromEntries(access.branches.map((b: { propertyId: string; resources: string[] }) => [b.propertyId, b.resources]));
    expect(byBranch[P1]).toContain("reservations");
    expect(byBranch[P1]).not.toContain("payments");
    expect(byBranch[P2]).toContain("payments");
    expect(byBranch[P2]).not.toContain("reservations");
  });

  // ------------------------------------------------------------------ 3, 7, 12
  it("a business-unit-narrowed assignment grants only that unit's keys; a Restaurant role never reaches the Bar", async () => {
    // sam holds SUPERVISOR(kitchen_orders + bar.*) but only for the restaurant unit.
    expect((await call(sam, "GET", "/probe/orders", { property: P1 })).status).toBe(200);
    expect((await call(sam, "GET", "/probe/bar", { property: P1 })).status).toBe(403);
    // A waiter (no bar keys at all) cannot use Bar either.
    expect((await call(john, "GET", "/probe/bar", { property: P1 })).status).toBe(403);
  });

  it("a business-unit-scoped role cannot be given another unit's keys", async () => {
    await expect(setRoleResources(T.tenantId, "BARTENDER", ["kitchen_orders"])).rejects.toThrow(/does not allow/);
    await expect(setRoleResources(T.tenantId, "BARTENDER", ["restaurant.menu.manage"])).rejects.toThrow(/does not allow/);
  });

  it("an unauthorized / not-installed business unit is refused even with the right key", async () => {
    // kate holds WAITER at P2, but Restaurant is not installed at P2.
    expect((await call(kate, "GET", "/probe/orders", { property: P2 })).status).toBe(403);
    // Her cashier role at P1 is unaffected.
    expect((await call(kate, "GET", "/probe/cashier", { property: P1 })).status).toBe(200);
  });

  // ------------------------------------------------------------------ 6, 16
  it("another organization's resources are unreachable", async () => {
    expect((await call(ownerU, "GET", "/probe/cashier", { property: P1 })).status).toBe(404);
    // Assignments in tenant T are invisible to another tenant's access view.
    const theirs = await (await call(ownerU, "GET", "/my-access")).json();
    expect(theirs.branches).toEqual([]);
    expect(theirs.unrestricted).toBe(true);
  });

  it("Owner keeps full access everywhere", async () => {
    expect((await call(owner, "GET", "/probe/cashier", { property: P1 })).status).toBe(200);
    expect((await call(owner, "GET", "/probe/cashier", { property: P2 })).status).toBe(200);
    expect((await call(owner, "GET", "/probe/orders", { property: P1 })).status).toBe(200);
  });

  // ------------------------------------------------------------------ 11, 14
  it("revoking an assignment takes effect on the very next request of an already-signed-in user, keeping the rest", async () => {
    const row = await withTenant(T.tenantId, (tx) => tx.userRoleAssignment.findFirstOrThrow({ where: { userId: jane.userId, roleKey: "CASHIER", status: "ACTIVE" } }));
    expect((await call(jane, "GET", "/probe/cashier", { property: P2 })).status).toBe(200);
    const ownerActor = { userId: (await prisma.user.findFirstOrThrow({ where: { tenantId: T.tenantId, role: "OWNER" } })).id, role: "OWNER", unrestricted: true };
    await revokeAssignment(T.tenantId, ownerActor, row.id, "shift change", undefined);
    expect((await call(jane, "GET", "/probe/cashier", { property: P2 })).status).toBe(403);
    // Jane's branch P2 is no longer reachable at all; P1 waiter authority is intact.
    expect((await call(jane, "GET", "/probe/orders", { property: P1 })).status).toBe(200);
    const after = await withTenant(T.tenantId, (tx) => tx.userRoleAssignment.findUniqueOrThrow({ where: { id: row.id } }));
    expect(after.status).toBe("REVOKED");
    expect(after.revokedAt).not.toBeNull();
    expect(after.revokeReason).toBe("shift change");
  });

  it("an expired / revoked session is refused regardless of assignments", async () => {
    await revokeSession(T.tenantId, john.sessionId, "test");
    expect((await call(john, "GET", "/probe/cashier", { property: P1 })).status).toBe(401);
  });

  it("a role change is authoritative immediately even though the JWT still carries the old role", async () => {
    // mary signed in as RECEPTION; the token says RECEPTION.
    expect((await call(mary, "GET", "/probe/reception", { property: P1 })).status).toBe(200);
    const ownerActor = { userId: (await prisma.user.findFirstOrThrow({ where: { tenantId: T.tenantId, role: "OWNER" } })).id, role: "OWNER", unrestricted: true };
    await changePrimaryRole(T.tenantId, ownerActor, mary.staffId, "CASHIER", undefined);
    expect((await call(mary, "GET", "/probe/reception", { property: P1 })).status).toBe(403);
    expect((await call(mary, "GET", "/probe/cashier", { property: P1 })).status).toBe(200);
    const body = await (await call(mary, "GET", "/probe/cashier", { property: P1 })).json();
    expect(body.role).toBe("CASHIER");
    // And back, so later tests see the original shape.
    await changePrimaryRole(T.tenantId, ownerActor, mary.staffId, "RECEPTION", undefined);
  });

  // ------------------------------------------------------------------ 9, 10
  it("a staff manager cannot grant beyond their own authority, nor to themselves, nor at a branch they do not work in", async () => {
    // mgr holds staff + reservations at P1.
    const tooMuch = await call(mgr, "POST", `/staff/${target.staffId}/role-assignments`, { body: { roleKey: "CASHIER", propertyId: P1 }, property: P1 });
    expect(tooMuch.status).toBe(403); // payments is above the manager's ceiling

    const self = await call(mgr, "POST", `/staff/${mgr.staffId}/role-assignments`, { body: { roleKey: "RECEPTION", propertyId: P1 }, property: P1 });
    expect(self.status).toBe(403);

    const otherBranch = await call(mgr, "POST", `/staff/${target.staffId}/role-assignments`, { body: { roleKey: "RECEPTION", propertyId: P2 }, property: P2 });
    expect(otherBranch.status).toBe(403); // mgr cannot even enter P2

    const ok = await call(mgr, "POST", `/staff/${target.staffId}/role-assignments`, { body: { roleKey: "RECEPTION", propertyId: P1, reason: "covers front desk" }, property: P1 });
    expect(ok.status).toBe(201);
    expect((await call(target, "GET", "/probe/reception", { property: P1 })).status).toBe(200);

    const dup = await call(mgr, "POST", `/staff/${target.staffId}/role-assignments`, { body: { roleKey: "RECEPTION", propertyId: P1 }, property: P1 });
    expect(dup.status).toBe(409);

    // Refused attempts are recorded as security events.
    const denied = await withTenant(T.tenantId, (tx) => tx.auditLog.count({ where: { tenantId: T.tenantId, action: "staff.role.assign_denied" } }));
    expect(denied).toBeGreaterThanOrEqual(2);
  });

  it("a staff manager cannot demote someone whose authority exceeds their own (changing a role removes the old one too)", async () => {
    const r = await call(mgr, "PUT", `/staff/${gmTarget.staffId}/primary-role`, { body: { roleKey: "RECEPTION" }, property: P1 });
    expect(r.status).toBe(403);
    const stillGm = await prisma.user.findUniqueOrThrow({ where: { id: gmTarget.userId } });
    expect(stillGm.role).toBe("GM");
  });

  it("a role that is still held through an active assignment cannot be deleted", async () => {
    await expect(deleteCustomRole(T.tenantId, "SUPERVISOR")).rejects.toBeInstanceOf(RoleInUseError);
  });

  it("a plain staff member without the staff permission cannot manage anyone's access", async () => {
    const r = await call(target2, "POST", `/staff/${target.staffId}/role-assignments`, { body: { roleKey: "RECEPTION", propertyId: P1 }, property: P1 });
    expect(r.status).toBe(403);
  });

  it("a manager cannot revoke an assignment more powerful than their own authority", async () => {
    const cashierRow = await withTenant(T.tenantId, (tx) => tx.userRoleAssignment.findFirstOrThrow({ where: { userId: peter.userId, roleKey: "CASHIER", status: "ACTIVE" } }));
    // mgr (P1 only) cannot see P2's assignment at all.
    const r = await call(mgr, "POST", `/staff/${peter.staffId}/role-assignments/${cashierRow.id}/revoke`, { body: {}, property: P1 });
    expect(r.status).toBe(404);
  });

  it("assignment history is preserved and reviewable; Owner and bypass logins are not assignable", async () => {
    const access = await (await call(owner, "GET", `/staff/${jane.staffId}/access`)).json();
    expect(access.hasLogin).toBe(true);
    const revoked = access.assignments.filter((a: { status: string }) => a.status === "REVOKED");
    expect(revoked.length).toBe(1);
    expect(access.assignments.every((a: { grantedAt: string }) => !!a.grantedAt)).toBe(true);

    const toOwner = await call(owner, "POST", `/staff/${ownerR.staffId}/role-assignments`, { body: { roleKey: "CASHIER", propertyId: P1 } });
    expect(toOwner.status).toBeGreaterThanOrEqual(400); // Owner of another tenant: not found
    const bypass = await call(owner, "POST", `/staff/${target2.staffId}/role-assignments`, { body: { roleKey: "OWNER", propertyId: P1 } });
    expect(bypass.status).toBe(400);
  });

  it("assignments are audited with who, what and where", async () => {
    const rows = await withTenant(T.tenantId, (tx) => tx.auditLog.findMany({ where: { tenantId: T.tenantId, action: { in: ["staff.role.assigned", "staff.role.revoked", "staff.role.primary_changed"] } } }));
    expect(rows.some((r) => r.action === "staff.role.assigned")).toBe(true);
    expect(rows.some((r) => r.action === "staff.role.revoked")).toBe(true);
    expect(rows.some((r) => r.action === "staff.role.primary_changed")).toBe(true);
  });

  it("the database refuses a duplicate active grant and an inconsistent revocation row", async () => {
    await expect(
      withTenant(T.tenantId, (tx) =>
        tx.userRoleAssignment.create({ data: { tenantId: T.tenantId, userId: sam.userId, roleKey: "SUPERVISOR", propertyId: P1, businessUnitId: "restaurant" } }),
      ),
    ).rejects.toThrow();
    await expect(
      withTenant(T.tenantId, (tx) =>
        tx.userRoleAssignment.create({ data: { tenantId: T.tenantId, userId: sam.userId, roleKey: "CASHIER", propertyId: P1, status: "REVOKED" } }),
      ),
    ).rejects.toThrow();
  });

  // ------------------------------------------------------------------ 18
  it("a standalone Restaurant organization works with no Accommodation installed", async () => {
    const r = await call(waiterR, "GET", "/probe/orders");
    expect(r.status).toBe(200);
    expect((await r.json()).propertyId).toBe(R.propertyIds[0]);
    expect((await call(waiterR, "GET", "/probe/reception")).status).toBe(403);
    const access = await (await call(waiterR, "GET", "/my-access")).json();
    expect(access.branches).toHaveLength(1);
    expect(access.branches[0].roles[0].roleKey).toBe("WAITER");
  });

  it("the branch list offers exactly the branches a login may operate in (primary + active assignments), never others", async () => {
    const names = async (a: Actor) => ((await (await call(a, "GET", "/properties")).json()) as { id: string }[]).map((p) => p.id).sort();
    expect(await names(mary)).toEqual([P1]);
    expect(await names(peter)).toEqual([P1, P2].sort());
    expect(await names(owner)).toEqual([P1, P2].sort());
    expect(await names(ownerU)).not.toContain(P1);
    // The login's PRIMARY branch is listed first (the web app defaults a restricted user to the first entry).
    const lenaFirst = ((await (await call(lena, "GET", "/properties")).json()) as { id: string }[])[0].id;
    expect(lenaFirst).toBe(P2);
  });

  // ------------------------------------------------------------------ 20
  it("/my-permissions and /my-access report exactly what the gates enforce", async () => {
    for (const [actor, branch] of [[peter, P1], [peter, P2], [jane, P1], [sam, P1]] as const) {
      const mine = await (await call(actor, "GET", "/my-permissions", { property: branch })).json();
      const keys: string[] = mine.resources;
      // Every probe the gate grants must be advertised, and every probe it refuses must not be.
      const gateSays = async (path: string) => (await call(actor, "GET", path, { property: branch })).status === 200;
      expect(await gateSays("/probe/cashier")).toBe(keys.includes("payments"));
      expect(await gateSays("/probe/reception")).toBe(keys.includes("reservations"));
    }
  });
});
