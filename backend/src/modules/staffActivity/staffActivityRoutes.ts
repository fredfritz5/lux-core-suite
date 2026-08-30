import { Router } from "express";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";

const router = Router();

// A real audit trail of completed staff work — who did what, when. Only
// OWNER/GM can see it, same reasoning as staff productivity on the
// Analytics dashboard: this is a supervisory view, not something every
// role needs. Not filterable by room/reservation directly — refLabel is a
// display string, not a foreign key (see staffActivityLog.ts) — but a
// recent-activity feed is still a real, honest history, just not a
// per-entity one.
router.get(
  "/staff-activity",
  requireAuth,
  attachPropertyContext,
  requirePermission("staff_activity"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;

    const entries = await withTenant(tenantId, (tx) =>
      tx.staffActivityLog.findMany({
        where: propertyId ? { propertyId } : undefined,
        include: { user: { select: { id: true, email: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      }),
    );

    res.json(entries);
  }),
);

export default router;
