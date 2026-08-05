import { Router } from "express";
import { z } from "zod";
import { GuestServiceCategory, GuestServiceRequestStatus } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { listGuestServiceRequests, updateGuestServiceRequestStatus } from "./guestServiceRequestService.js";
import { toSafeGuest } from "../guests/guestService.js";

const router = Router();

router.get(
  "/guest-service-requests",
  requireAuth,
  requirePermission("guest_services"),
  asyncHandler(async (req, res) => {
    const category =
      typeof req.query.category === "string" ? (req.query.category as GuestServiceCategory) : undefined;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const requests = await listGuestServiceRequests(req.auth!.tenantId, { category, propertyId });
    res.json(requests.map((r) => ({ ...r, guest: toSafeGuest(r.guest) })));
  }),
);

const updateStatusSchema = z.object({ status: z.nativeEnum(GuestServiceRequestStatus) });

router.patch(
  "/guest-service-requests/:id/status",
  requireAuth,
  requirePermission("guest_services"),
  asyncHandler(async (req, res) => {
    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const updated = await updateGuestServiceRequestStatus(req.auth!.tenantId, req.params.id, parsed.data.status);
    res.json(updated);
  }),
);

export default router;
