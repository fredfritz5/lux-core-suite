import { Router, type Request } from "express";
import {
  listStaffNotifications,
  markStaffNotificationRead,
  NotificationNotFoundError,
  STAFF_NOTIFICATION_TYPE_PERMISSION,
  type StaffNotificationScope,
} from "./notificationService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { attachPropertyContext, getUserBranchScope } from "../../shared/http/propertyContext.js";
import { hasPermission } from "../permissions/permissionService.js";
import { withTenant } from "../../shared/db/tenantContext.js";

const router = Router();

// WP-8A1 (PF-13) — builds the caller's notification scope entirely
// server-side from the session, the fail-closed property context and the
// caller's own effective permissions. Nothing the client sends (beyond the
// property selection attachPropertyContext already validates) widens it.
// See notificationService.ts for the filtering rules themselves.
async function resolveStaffNotificationScope(req: Request): Promise<StaffNotificationScope> {
  const auth = req.auth!;
  const branchScope = await getUserBranchScope(auth);
  let includeUnscoped = branchScope.kind === "UNRESTRICTED";
  if (!includeUnscoped) {
    const propertyCount = await withTenant(auth.tenantId, (tx) => tx.property.count());
    includeUnscoped = propertyCount === 1;
  }
  const hiddenTypes: string[] = [];
  for (const [type, resource] of Object.entries(STAFF_NOTIFICATION_TYPE_PERMISSION)) {
    if (!(await hasPermission(auth.tenantId, auth.role, resource))) hiddenTypes.push(type);
  }
  return { propertyId: req.propertyContext?.propertyId, includeUnscoped, hiddenTypes };
}

router.get(
  "/notifications",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const scope = await resolveStaffNotificationScope(req);
    res.json(await listStaffNotifications(req.auth!.tenantId, scope));
  }),
);

router.patch(
  "/notifications/:id/read",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    try {
      const scope = await resolveStaffNotificationScope(req);
      const notification = await markStaffNotificationRead(req.auth!.tenantId, req.params.id, scope);
      res.json(notification);
    } catch (error) {
      if (error instanceof NotificationNotFoundError) {
        res.status(404).json({ error: "Notification not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
