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
import { RESOURCES, type Resource } from "../../modules/permissions/permissionCatalog.js";
import permissionRoutes from "../../modules/permissions/permissionRoutes.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-8A2 — the read-only permission catalog endpoints the frontend's
// capability layer and the Owner's permission grid depend on. Real
// Postgres (disposable test DB), real RLS, real Session rows, the real
// permissionRoutes router. Proves: authentication and Owner-only access
// control; explicit vs effective vs legacy-implied distinctions match the
// gate (hasPermission) exactly; custom roles are listed; nothing about
// another tenant or another role leaks to a non-Owner; and the endpoints
// never write.

const PASSWORD = "password123";

let server: Server;
let baseUrl = "";

interface Actor {
  token: string;
}

async function login(tenantId: string, role: string, staff: { propertyId: string | null } | "none"): Promise<Actor> {
  const userId = await createTestUser(tenantId, role);
  if (staff !== "none") await createTestStaff(tenantId, { userId, primaryPropertyId: staff.propertyId });
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const result = await authenticate(user.email, PASSWORD);
  const token = jwt.sign({ sub: userId, tenantId, role: user.role, sid: result.sessionId }, env.jwtSecret, { expiresIn: "1h" });
  return { token };
}

async function get(actor: Actor | null, path: string) {
  return fetch(`${baseUrl}${path}`, { headers: actor ? { Authorization: `Bearer ${actor.token}` } : {} });
}

interface CatalogBody {
  resources: string[];
  legacyImplications: Record<string, string[][]>;
  me: {
    role: string;
    roleName: string;
    bypassesPermissionChecks: boolean;
    branchScope: string;
    explicit: string[];
    effective: string[];
    impliedBy: Record<string, string[][]>;
  };
}

interface RolesBody {
  roles: { key: string; name: string; isSystem: boolean; scope: string; explicit: string[]; effective: string[]; impliedBy: Record<string, string[][]> }[];
  businessUnits: { id: string; installedAnywhere: boolean; entitled: boolean }[];
}

describe("WP-8A2 — read-only permission catalog (real Postgres, real router)", { timeout: 30_000 }, () => {
  let A: TestTenant; // two branches, Accommodation per branch
  let B: TestTenant; // separate tenant
  let ownerA: Actor;
  let gmA: Actor;
  let fdA: Actor;
  let legacyFdA: Actor; // LEGACY_FD: reservations + payments only (pre-WP-8A1 shape)
  let customA: Actor; // LOBBY_ATTENDANT: lost_found_report + maintenance_report
  let unassignedA: Actor; // GM with no Staff row, 2-branch tenant -> NO_ACCESS
  let ownerB: Actor;

  beforeAll(async () => {
    A = await createTestTenant(2);
    B = await createTestTenant(1);
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, A.propertyIds[0]);
    await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, A.propertyIds[1]);
    await createCustomRole(A.tenantId, { key: "LEGACY_FD", name: "Legacy Front Desk", scope: "ORGANIZATION" });
    await setRoleResources(A.tenantId, "LEGACY_FD", ["reservations", "payments"] as Resource[]);
    await createCustomRole(A.tenantId, { key: "LOBBY_ATTENDANT", name: "Lobby Attendant", scope: "BUSINESS_UNIT", businessUnitId: "accommodation" });
    await setRoleResources(A.tenantId, "LOBBY_ATTENDANT", ["lost_found_report", "maintenance_report"] as Resource[]);
    await createCustomRole(B.tenantId, { key: "TENANT_B_SECRET_ROLE", name: "B only", scope: "ORGANIZATION" });

    ownerA = await login(A.tenantId, "OWNER", { propertyId: null });
    gmA = await login(A.tenantId, "GM", { propertyId: A.propertyIds[0] });
    fdA = await login(A.tenantId, "FRONT_DESK", { propertyId: A.propertyIds[0] });
    legacyFdA = await login(A.tenantId, "LEGACY_FD", { propertyId: A.propertyIds[0] });
    customA = await login(A.tenantId, "LOBBY_ATTENDANT", { propertyId: A.propertyIds[1] });
    unassignedA = await login(A.tenantId, "GM", "none");
    ownerB = await login(B.tenantId, "OWNER", { propertyId: null });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.use(permissionRoutes);
    await new Promise<void>((resolve) => {
      server = app.listen(0, "127.0.0.1", () => resolve());
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 180_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => server?.close(() => resolve()));
    for (const t of [A, B]) {
      if (!t) continue;
      await withTenant(t.tenantId, (tx) => tx.businessUnitInstallation.deleteMany({ where: { tenantId: t.tenantId } }));
      await destroyTestTenant(t.tenantId);
    }
  }, 180_000);

  describe("access control", () => {
    it("unauthenticated → 401 on both endpoints", async () => {
      expect((await get(null, "/permissions/catalog")).status).toBe(401);
      expect((await get(null, "/permissions/catalog/roles")).status).toBe(401);
    });

    it("every non-Owner role (GM, Front Desk, custom) → 403 on the roles catalog", async () => {
      for (const actor of [gmA, fdA, legacyFdA, customA, unassignedA]) {
        expect((await get(actor, "/permissions/catalog/roles")).status).toBe(403);
      }
    });

    it("any signed-in staff member can read their own catalog entry (200)", async () => {
      for (const actor of [ownerA, gmA, fdA, legacyFdA, customA, unassignedA]) {
        expect((await get(actor, "/permissions/catalog")).status).toBe(200);
      }
    });
  });

  describe("caller's own authority (GET /permissions/catalog)", () => {
    it("serves the backend resource catalog and implication rules (no hand-copied drift)", async () => {
      const body = (await (await get(fdA, "/permissions/catalog")).json()) as CatalogBody;
      expect(body.resources).toEqual([...RESOURCES]);
      expect(body.legacyImplications["guests.view"]).toEqual([["reservations"], ["payments"]]);
      expect(body.legacyImplications["accommodation.payments.refund"]).toBeUndefined();
    });

    it("Owner: bypass, every resource effective, nothing explicit, UNRESTRICTED scope", async () => {
      const { me } = (await (await get(ownerA, "/permissions/catalog")).json()) as CatalogBody;
      expect(me.bypassesPermissionChecks).toBe(true);
      expect(me.effective.length).toBe(RESOURCES.length);
      expect(me.explicit).toEqual([]);
      expect(me.branchScope).toBe("UNRESTRICTED");
    });

    it("legacy-shaped custom role: guests/reservation view keys are effective but marked implied, not explicit", async () => {
      const { me } = (await (await get(legacyFdA, "/permissions/catalog")).json()) as CatalogBody;
      expect(me.bypassesPermissionChecks).toBe(false);
      expect(me.explicit).toEqual(["payments", "reservations"]);
      for (const key of ["guests.view", "guests.manage", "accommodation.reservations.view"]) {
        expect(me.effective).toContain(key);
        expect(me.explicit).not.toContain(key);
        expect(me.impliedBy[key]?.length).toBeGreaterThan(0);
      }
      expect(me.impliedBy["guests.view"]).toEqual([["reservations"], ["payments"]]);
      expect(me.impliedBy["guests.manage"]).toEqual([["reservations"]]);
      // payments alone never implies refund authority (PF-11 stays closed)
      expect(me.effective).not.toContain("payments.refund");
      expect(me.effective).not.toContain("accommodation.payments.refund");
    });

    it("effective set equals what the gate (hasPermission) answers for every catalog key", async () => {
      for (const [actor, role] of [
        [legacyFdA, "LEGACY_FD"],
        [fdA, "FRONT_DESK"],
        [customA, "LOBBY_ATTENDANT"],
        [gmA, "GM"],
      ] as const) {
        const { me } = (await (await get(actor, "/permissions/catalog")).json()) as CatalogBody;
        const effective = new Set(me.effective);
        for (const resource of RESOURCES) {
          expect(effective.has(resource), `${role}:${resource}`).toBe(await hasPermission(A.tenantId, role, resource));
        }
      }
    });

    it("branch scope kind: own branch for assigned staff, NO_ACCESS for an unassigned non-owner in a multi-branch tenant", async () => {
      expect(((await (await get(gmA, "/permissions/catalog")).json()) as CatalogBody).me.branchScope).toBe("OWN_BRANCH");
      expect(((await (await get(unassignedA, "/permissions/catalog")).json()) as CatalogBody).me.branchScope).toBe("NO_ACCESS");
    });

    it("a custom role with no operational keys gets an accurate, minimal effective set", async () => {
      const { me } = (await (await get(customA, "/permissions/catalog")).json()) as CatalogBody;
      // Phase 1(b): maintenance_report implies maintenance.tasks.work (the key the own-task routes now use), so existing
      // reporters keep exactly the access they had. Nothing else is implied.
      expect(me.effective).toEqual(["lost_found_report", "maintenance.tasks.work", "maintenance_report"]);
      expect(me.impliedBy).toEqual({ "maintenance.tasks.work": [["maintenance_report"]] });
    });
  });

  describe("Owner roles catalog (GET /permissions/catalog/roles)", () => {
    it("lists system AND custom roles (OPS-05), never the bypass roles, never another tenant's roles", async () => {
      const body = (await (await get(ownerA, "/permissions/catalog/roles")).json()) as RolesBody;
      const keys = body.roles.map((r) => r.key);
      expect(keys).toEqual(expect.arrayContaining(["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING", "LEGACY_FD", "LOBBY_ATTENDANT"]));
      expect(keys).not.toContain("OWNER");
      expect(keys).not.toContain("AI_SERVICE");
      expect(keys).not.toContain("TENANT_B_SECRET_ROLE");
      const lobby = body.roles.find((r) => r.key === "LOBBY_ATTENDANT")!;
      expect(lobby.isSystem).toBe(false);
      expect(lobby.scope).toBe("BUSINESS_UNIT");

      const bKeys = ((await (await get(ownerB, "/permissions/catalog/roles")).json()) as RolesBody).roles.map((r) => r.key);
      expect(bKeys).toContain("TENANT_B_SECRET_ROLE");
      expect(bKeys).not.toContain("LEGACY_FD");
    });

    it("unticking an implied key (OPS-04) is shown as still effective with its source, matching the gate", async () => {
      // Owner "unticks" guests.view / reservation view on Front Desk but keeps `reservations`.
      const fdDefault = (((await (await get(ownerA, "/permissions/catalog/roles")).json()) as RolesBody).roles.find((r) => r.key === "FRONT_DESK"))!;
      const narrowed = fdDefault.explicit.filter((k) => k !== "guests.view" && k !== "accommodation.reservations.view");
      await setRoleResources(A.tenantId, "FRONT_DESK", narrowed as Resource[]);
      try {
        const fd = (((await (await get(ownerA, "/permissions/catalog/roles")).json()) as RolesBody).roles.find((r) => r.key === "FRONT_DESK"))!;
        expect(fd.explicit).not.toContain("guests.view");
        expect(fd.effective).toContain("guests.view");
        expect(fd.impliedBy["guests.view"]).toEqual([["reservations"], ["payments"]]);
        expect(await hasPermission(A.tenantId, "FRONT_DESK", "guests.view")).toBe(true);
      } finally {
        await setRoleResources(A.tenantId, "FRONT_DESK", fdDefault.explicit as Resource[]);
      }
    });

    it("reports Business Unit availability (installed anywhere / entitled)", async () => {
      const body = (await (await get(ownerA, "/permissions/catalog/roles")).json()) as RolesBody;
      const accommodation = body.businessUnits.find((u) => u.id === "accommodation")!;
      const spa = body.businessUnits.find((u) => u.id === "spa")!;
      expect(accommodation.installedAnywhere).toBe(true);
      expect(spa.installedAnywhere).toBe(false);
      expect(accommodation.entitled).toBe(true); // no subscription row → grandfathered
    });
  });

  it("is read-only: no RolePermission or Role row changes across every call", async () => {
    const before = await withTenant(A.tenantId, async (tx) => ({
      perms: await tx.rolePermission.count({ where: { tenantId: A.tenantId } }),
      roles: await tx.role.count({ where: { tenantId: A.tenantId } }),
    }));
    for (const actor of [ownerA, gmA, fdA, legacyFdA, customA]) {
      await get(actor, "/permissions/catalog");
      await get(actor, "/permissions/catalog/roles");
    }
    const after = await withTenant(A.tenantId, async (tx) => ({
      perms: await tx.rolePermission.count({ where: { tenantId: A.tenantId } }),
      roles: await tx.role.count({ where: { tenantId: A.tenantId } }),
    }));
    expect(after).toEqual(before);
  });
});
