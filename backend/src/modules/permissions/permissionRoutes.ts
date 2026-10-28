import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import { businessUnitForPermissionResource, describeAuthority, getExplicitResourcesByRole, getMyResources, getPermissionGrid, setRoleResources } from "./permissionService.js";
import { LEGACY_IMPLIED_RESOURCES, RESOURCES } from "./permissionCatalog.js";
import { countRoleHolders, getRole, listRolesForTenant } from "../roles/roleService.js";
import { getUserBranchScope, readRequestedPropertyId } from "../../shared/http/propertyContext.js";
import { describeMyAccess, pickBranchForDisplay, resourcesInContext } from "./accessControl.js";
import { isBusinessUnitActiveAnywhere, listCatalog } from "../businessUnits/businessUnitService.js";
import { listEntitledBusinessUnitIds } from "../subscriptions/subscriptionService.js";

const router = Router();

// Any signed-in staff member — this is what their own nav/UI should show,
// not the full Owner-only grid below.
router.get(
  "/my-permissions",
  requireAuth,
  asyncHandler(async (req, res) => {
    // WP-8C: the effective keys at the branch this request is looking at (the primary role only where it applies,
    // plus every active role assignment at that branch). Display-only; gated routes decide for themselves.
    const branch = await pickBranchForDisplay(req.auth!, readRequestedPropertyId(req));
    const resources = await resourcesInContext(req.auth!, branch);
    res.json({ resources });
  }),
);

// WP-8A2 — the read-only permission catalog the frontend's capability
// layer and the Owner's grid read instead of a hand-copied key list.
// Any signed-in staff member may read it, because it reveals nothing
// beyond what /my-permissions already does: the platform's resource key
// names and the code-defined legacy implication rules (both identical for
// every tenant), plus the CALLER'S OWN role authority and branch-scope
// kind. Nothing about any other user or role is returned here.
// Read-only: no write, no cache mutation, no change to any rule.
router.get(
  "/permissions/catalog",
  requireAuth,
  asyncHandler(async (req, res) => {
    const { tenantId, role } = req.auth!;
    const roleRow = await getRole(tenantId, role);
    const bypassesPermissionChecks = Boolean(roleRow?.bypassesPermissionChecks);
    const explicit = (await getExplicitResourcesByRole(tenantId)).get(role) ?? [];
    const authority = describeAuthority(explicit, bypassesPermissionChecks);
    const scope = await getUserBranchScope(req.auth!);
    // WP-8C — `effective` is what this login can do at the branch the request
    // is looking at: the primary role where it applies plus every active role
    // assignment at that branch (display only; the gates decide). `explicit` /
    // `impliedBy` still describe the primary role, which is what the Owner grid shows.
    const branchId = await pickBranchForDisplay(req.auth!, readRequestedPropertyId(req));
    const effective = (await resourcesInContext(req.auth!, branchId)).slice().sort();
    const access = await describeMyAccess(req.auth!);
    const roles = access.branches.find((b) => b.propertyId === branchId)?.roles ?? [];
    res.json({
      resources: [...RESOURCES],
      legacyImplications: LEGACY_IMPLIED_RESOURCES,
      me: {
        role,
        roleName: roleRow?.name ?? role,
        bypassesPermissionChecks,
        branchScope: scope.kind,
        ...authority,
        effective,
        branchId: branchId ?? null,
        roles,
      },
    });
  }),
);

// WP-8A2 — Owner-only companion: every configurable role (system AND
// custom — getPermissionGrid only ever listed the seeded system roles,
// OPS-05) with its explicit, effective and legacy-implied grants, plus
// whether each Business Unit is installed anywhere and entitled, so the
// grid can mark keys that currently have no effect. Same requireRole
// ("OWNER") guard as the grid it describes (GET/PUT /role-permissions),
// for the same lock-out reason documented below. Read-only.
router.get(
  "/permissions/catalog/roles",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const [roles, explicitByRole, entitled, holders] = await Promise.all([
      listRolesForTenant(tenantId),
      getExplicitResourcesByRole(tenantId),
      listEntitledBusinessUnitIds(tenantId),
      countRoleHolders(tenantId),
    ]);
    const businessUnits = await Promise.all(
      listCatalog().map(async (unit) => ({
        id: unit.id,
        name: unit.name,
        installedAnywhere: await isBusinessUnitActiveAnywhere(tenantId, unit.id),
        // null = no subscription row = grandfathered, every unit entitled
        // (same rule requireBusinessUnit applies).
        entitled: entitled === null ? true : entitled.has(unit.id),
      })),
    );
    res.json({
      roles: roles
        .filter((r) => !r.bypassesPermissionChecks)
        .map((r) => ({
          key: r.key,
          name: r.name,
          isSystem: r.isSystem,
          scope: r.scope,
          businessUnitId: r.businessUnitId,
          // P1 — how many logins hold this role (drives "can this custom
          // role be deleted?" and the role list in the Owner workspace).
          assignedUsers: holders.get(r.key) ?? 0,
          ...describeAuthority(explicitByRole.get(r.key) ?? [], false),
        })),
      businessUnits,
    });
  }),
);

// Owner-only, deliberately using requireRole directly rather than the new
// requirePermission system — the page that configures everyone else's
// access can't itself be one of the things being configured, or an Owner
// could accidentally lock themselves out of the page that would fix it.
router.get(
  "/role-permissions",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const grid = await getPermissionGrid(req.auth!.tenantId);
    res.json(grid);
  }),
);

// role used to be a hardcoded 7-value zod enum (roles were a closed
// UserRole Postgres enum then) — now a plain string, validated at request
// time against this tenant's real Role rows instead of a literal list that
// had to be kept in sync by hand across 3 other files.
const updateSchema = z.object({
  role: z.string().min(1),
  resources: z.array(z.enum(RESOURCES)),
});

router.put(
  "/role-permissions",
  requireAuth,
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const role = await getRole(req.auth!.tenantId, parsed.data.role);
    if (!role) {
      res.status(400).json({ error: `No role "${parsed.data.role}" exists for this organization` });
      return;
    }
    if (role.bypassesPermissionChecks) {
      res.status(400).json({ error: `"${role.name}" always has full access. Its permissions can't be configured here` });
      return;
    }
    if (role.scope === "BUSINESS_UNIT") {
      const invalid = parsed.data.resources.filter((resource) => {
        const unit = businessUnitForPermissionResource(resource);
        return unit !== null && unit !== role.businessUnitId;
      });
      if (invalid.length > 0) {
        res.status(400).json({ error: `This ${role.name} role cannot receive permissions from another Business Unit`, resources: invalid });
        return;
      }
    }
    await setRoleResources(req.auth!.tenantId, parsed.data.role, parsed.data.resources);
    const grid = await getPermissionGrid(req.auth!.tenantId);
    res.json(grid);
  }),
);

export default router;
