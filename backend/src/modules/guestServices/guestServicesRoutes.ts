import { Router } from "express";
import { z } from "zod";
import { GuestServiceCategory, GuestServiceRequestStatus, Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { listGuestServiceRequests, updateGuestServiceRequestStatus, assignGuestServiceRequest } from "./guestServiceRequestService.js";
import { toSafeGuest } from "../guests/guestService.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/guest-service-requests",
  requireAuth,
  attachPropertyContext,
  requirePermission("guest_services"),
  asyncHandler(async (req, res) => {
    const category =
      typeof req.query.category === "string" ? (req.query.category as GuestServiceCategory) : undefined;
    const requests = await listGuestServiceRequests(req.auth!.tenantId, { category, propertyId: req.propertyContext?.propertyId });
    res.json(requests.map((r) => ({ ...r, guest: toSafeGuest(r.guest) })));
  }),
);

const updateStatusSchema = z.object({ status: z.nativeEnum(GuestServiceRequestStatus) });

router.patch(
  "/guest-service-requests/:id/status",
  requireAuth,
  attachPropertyContext,
  requirePermission("guest_services"),
  asyncHandler(async (req, res) => {
    const parsed = updateStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const updated = await updateGuestServiceRequestStatus(
        req.auth!.tenantId,
        req.params.id,
        parsed.data.status,
        req.propertyContext?.propertyId,
      );
      res.json(updated);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Request not found" });
        return;
      }
      throw error;
    }
  }),
);

const assignSchema = z.object({ assignedToStaffId: z.string().min(1).nullable() });

router.patch(
  "/guest-service-requests/:id/assign",
  requireAuth,
  attachPropertyContext,
  requirePermission("guest_services"),
  asyncHandler(async (req, res) => {
    const parsed = assignSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const assignedByStaffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const updated = await assignGuestServiceRequest(
        req.auth!.tenantId,
        req.params.id,
        parsed.data.assignedToStaffId,
        req.propertyContext?.propertyId,
        assignedByStaffId,
      );
      res.json(updated);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Request not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
