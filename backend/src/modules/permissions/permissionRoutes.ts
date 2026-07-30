import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import { getMyResources, getPermissionGrid, setRoleResources } from "./permissionService.js";
import { RESOURCES } from "./permissionCatalog.js";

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

const updateSchema = z.object({
  role: z.enum(["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"]),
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
    await setRoleResources(req.auth!.tenantId, parsed.data.role, parsed.data.resources);
    const grid = await getPermissionGrid(req.auth!.tenantId);
    res.json(grid);
  }),
);

export default router;
