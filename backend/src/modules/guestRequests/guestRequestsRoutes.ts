import { Router } from "express";
import { listGuestRequestsQueue } from "./guestRequestsService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";

const router = Router();

router.get(
  "/guest-requests",
  requireAuth,
  attachPropertyContext,
  requirePermission("guest_requests_queue"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const items = await listGuestRequestsQueue(tenantId, { propertyId });
    res.json(items);
  }),
);

export default router;
