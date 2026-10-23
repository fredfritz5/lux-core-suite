import { Router } from "express";
import { z } from "zod";
import { AccommodationChannelEventStatus, AccommodationOperatingModel, Prisma } from "@prisma/client";
import { listChannels, createChannel, deleteChannel, getRoomAvailabilityIcs, updateChannelCommissionRate, RoomNotFoundForChannelError } from "./channelService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { requireAccommodationModel } from "../accommodation/accommodationModelMiddleware.js";
import { listChannelReconciliationEvents, setChannelEventReview } from "./channelReconciliationService.js";
import { updateChannelAccommodationMapping } from "./channelService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// Public export feed: polled by an external OTA server, not a browser — no
// session, no Origin header, so tenant/room can't be resolved any other way
// than having it encoded right in the URL (same pattern the M-Pesa callback
// route already uses for the same reason).
router.get(
  "/calendar/:tenantId/:roomId.ics",
  asyncHandler(async (req, res) => {
    const ics = await getRoomAvailabilityIcs(req.params.tenantId, req.params.roomId);
    if (ics === null) {
      res.status(404).send("Room not found");
      return;
    }
    res.set("Content-Type", "text/calendar; charset=utf-8");
    res.send(ics);
  }),
);

router.get(
  "/channels",
  requireAuth,
  requireAccommodationModel("HOTEL_LODGE"),
  requirePermission("channels"),
  asyncHandler(async (req, res) => {
    res.json(await listChannels(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const createChannelSchema = z.object({
  roomId: z.string(),
  platform: z.enum(["BOOKING_COM", "AIRBNB", "OTHER"]),
  importUrl: z.string().url(),
  operatingModel: z.nativeEnum(AccommodationOperatingModel).optional(),
  accommodationRatePlanId: z.string().min(1).optional(),
});

router.post(
  "/channels",
  requireAuth,
  requireAccommodationModel("HOTEL_LODGE"),
  requirePermission("channels"),
  asyncHandler(async (req, res) => {
    const parsed = createChannelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const channel = await createChannel(req.auth!.tenantId, parsed.data, req.propertyContext?.propertyId);
      res.status(201).json(channel);
    } catch (error) {
      if (error instanceof RoomNotFoundForChannelError) {
        res.status(400).json({ error: error.message || "Room not found" });
        return;
      }
      if (error instanceof PropertyMismatchError) {
        res.status(400).json({ error: "That room does not belong to the current property" });
        return;
      }
      throw error;
    }
  }),
);

const updateChannelSchema = z.object({
  commissionRatePercent: z.coerce.number().min(0).max(100).nullable(),
});

router.patch(
  "/channels/:id",
  requireAuth,
  requireAccommodationModel("HOTEL_LODGE"),
  requirePermission("channels"),
  asyncHandler(async (req, res) => {
    const parsed = updateChannelSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const channel = await updateChannelCommissionRate(
        req.auth!.tenantId,
        req.params.id,
        parsed.data.commissionRatePercent,
        req.propertyContext?.propertyId,
      );
      res.json(channel);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Channel not found" });
        return;
      }
      throw error;
    }
  }),
);

router.get("/channels/reconciliation-events", requireAuth, requireAccommodationModel("HOTEL_LODGE"), requirePermission("channels"), asyncHandler(async (req, res) => {
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch to view its OTA reconciliation records." }); return; }
  const status = typeof req.query.status === "string" ? AccommodationChannelEventStatus[req.query.status as keyof typeof AccommodationChannelEventStatus] : undefined;
  if (req.query.status && !status) { res.status(400).json({ error: "Unknown reconciliation status." }); return; }
  res.json(await listChannelReconciliationEvents({ tenantId: req.auth!.tenantId, propertyId: req.propertyContext.propertyId, status }));
}));

router.patch("/channels/:id/accommodation-mapping", requireAuth, requireAccommodationModel("HOTEL_LODGE"), requirePermission("channels"), asyncHandler(async (req, res) => {
  const parsed = z.object({ operatingModel: z.nativeEnum(AccommodationOperatingModel).nullable(), accommodationRatePlanId: z.string().min(1).nullable() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  try { res.json(await updateChannelAccommodationMapping(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId)); }
  catch (error) {
    if (isNotFoundError(error) || error instanceof PropertyMismatchError) { res.status(404).json({ error: "Channel not found in this branch." }); return; }
    if (error instanceof RoomNotFoundForChannelError) { res.status(400).json({ error: error.message }); return; }
    throw error;
  }
}));

router.patch("/channels/reconciliation-events/:id/review", requireAuth, requireAccommodationModel("HOTEL_LODGE"), requirePermission("channels"), asyncHandler(async (req, res) => {
  const parsed = z.object({ status: z.enum(["REVIEW_REQUIRED", "REJECTED"]), reason: z.string().trim().min(1).max(1000) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  if (!req.propertyContext?.propertyId) { res.status(400).json({ error: "Select a branch to review this OTA event." }); return; }
  const event = await setChannelEventReview({ tenantId: req.auth!.tenantId, propertyId: req.propertyContext.propertyId, id: req.params.id, ...parsed.data });
  if (!event) { res.status(404).json({ error: "OTA event not found in this branch." }); return; }
  res.json(event);
}));

router.delete(
  "/channels/:id",
  requireAuth,
  requireAccommodationModel("HOTEL_LODGE"),
  requirePermission("channels"),
  asyncHandler(async (req, res) => {
    try {
      await deleteChannel(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Channel not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
