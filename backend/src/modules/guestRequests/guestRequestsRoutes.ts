import { Router } from "express";
import { listGuestRequestsQueue } from "./guestRequestsService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

const router = Router();

router.get(
  "/guest-requests",
  requireAuth,
  requirePermission("guest_requests_queue"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const items = await listGuestRequestsQueue(tenantId, { propertyId });
    res.json(items);
  }),
);

export default router;
