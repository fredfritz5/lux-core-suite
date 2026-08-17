import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import { getMyResources, getPermissionGrid, setRoleResources } from "./permissionService.js";
import { RESOURCES } from "./permissionCatalog.js";
import { getRole } from "../roles/roleService.js";

const router = Router();

// Any signed-in staff member — this is what their own nav/UI should show,
// not the full Owner-only grid below.
router.get(
  "/my-permissions",
  requireAuth,
  asyncHandler(async (req, res) => {
    const resources = await getMyResources(req.auth!.tenantId, req.auth!.role);
    res.json({ resources });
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
      res.status(400).json({ error: `"${role.name}" always has full access — its permissions can't be configured here` });
      return;
    }
    await setRoleResources(req.auth!.tenantId, parsed.data.role, parsed.data.resources);
    const grid = await getPermissionGrid(req.auth!.tenantId);
    res.json(grid);
  }),
);

export default router;
