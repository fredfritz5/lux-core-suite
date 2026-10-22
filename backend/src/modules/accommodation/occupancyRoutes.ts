import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { Prisma, AccommodationOperatingModel, InventoryBlockKind, InventoryBlockStatus, InventoryHoldSource, InventoryHoldStatus } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { RoomLockError } from "../../shared/redis/roomLock.js";
import { toSafeGuest } from "../guests/guestService.js";
import { ModelQuoteRequiredError, RoomNotAvailableError, UnitNotAvailableError } from "../reservations/reservationService.js";
import { getUnitAvailability } from "./availabilityService.js";
import { convertHold, createHold, HoldExpiredError, HoldNotActiveError, listHolds, releaseHold } from "./holdService.js";
import { BlockNotActiveError, closeBlock, createBlock, listBlocks } from "./blockService.js";
import { UnitNotSellableError, UnitUnavailableForCommitmentError } from "./occupancy.js";
import { InvalidStayDatesError, nightsBetweenDates } from "./stayDates.js";
import { InventoryValidationError } from "./inventoryErrors.js";

// P2 Package 1 (A3a) — availability, holds and blocks. Mounted through
// gateRouter("accommodation", …) (auth → property context → Business Unit
// entitlement/installation). tenantId and propertyId come only from the
// session and the enforced property context, never from the body.

const router = Router();

function isNotFound(error: unknown): boolean {
  return (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") || error instanceof PropertyMismatchError;
}

// One place that turns every occupancy refusal into an actionable response.
function respondOccupancyError(res: Response, error: unknown, notFound: string): boolean {
  if (error instanceof ModelQuoteRequiredError) {
    res.status(409).json({ error: error.message, code: "MODEL_QUOTE_REQUIRED" });
    return true;
  }
  if (isNotFound(error)) {
    res.status(404).json({ error: notFound });
    return true;
  }
  if (error instanceof InvalidStayDatesError) {
    res.status(400).json({ error: error.message, code: "INVALID_DATE_RANGE" });
    return true;
  }
  if (error instanceof InventoryValidationError) {
    res.status(400).json({ error: error.message, code: error.code });
    return true;
  }
  if (error instanceof UnitNotSellableError) {
    res.status(400).json({ error: error.message, code: "UNIT_NOT_SELLABLE" });
    return true;
  }
  if (error instanceof UnitUnavailableForCommitmentError || error instanceof UnitNotAvailableError) {
    res.status(409).json({ error: error.message, code: "UNIT_NOT_AVAILABLE", conflicts: error.conflicts });
    return true;
  }
  if (error instanceof RoomNotAvailableError || error instanceof RoomLockError) {
    res.status(409).json({ error: error.message, code: "UNIT_NOT_AVAILABLE" });
    return true;
  }
  if (error instanceof HoldNotActiveError || error instanceof BlockNotActiveError || error instanceof HoldExpiredError) {
    res.status(409).json({ error: error.message });
    return true;
  }
  return false;
}

// ------------------------------------------------------------ availability

const availabilitySchema = z.object({
  from: z.coerce.date(),
  to: z.coerce.date(),
  roomTypeId: z.string().optional(),
  buildingId: z.string().optional(),
  model: z.nativeEnum(AccommodationOperatingModel).optional(),
  sellableOnly: z.enum(["true", "false"]).optional(),
});

// Guest-free by construction (kinds and dates only), so housekeeping can
// hold this key too.
router.get(
  "/accommodation/availability",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.availability.view"),
  asyncHandler(async (req, res) => {
    const parsed = availabilitySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const { from, to } = parsed.data;
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || nightsBetweenDates(from, to) < 1) {
      res.status(400).json({ error: "The end date must be at least one day after the start date.", code: "INVALID_DATE_RANGE" });
      return;
    }
    if (nightsBetweenDates(from, to) > 366) {
      res.status(400).json({ error: "Availability can be queried for at most 366 days at a time." });
      return;
    }
    const units = await getUnitAvailability({
      tenantId: req.auth!.tenantId,
      propertyId: req.propertyContext?.propertyId,
      roomTypeId: parsed.data.roomTypeId,
      buildingId: parsed.data.buildingId,
      model: parsed.data.model,
      from,
      to,
      sellableOnly: parsed.data.sellableOnly === "true",
    });
    res.json({ from: parsed.data.from.toISOString().slice(0, 10), to: parsed.data.to.toISOString().slice(0, 10), units });
  }),
);

// ------------------------------------------------------------------- holds

const createHoldSchema = z.object({
  propertyId: z.string().optional(),
  roomId: z.string().min(1),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  source: z.nativeEnum(InventoryHoldSource).default("STAFF_QUOTE"),
  operatingModel: z.nativeEnum(AccommodationOperatingModel).optional(),
  ttlMinutes: z.coerce.number().int().min(1).max(7 * 24 * 60).optional(),
  note: z.string().max(500).optional(),
});

router.get(
  "/holds",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.holds.manage"),
  asyncHandler(async (req, res) => {
    const status = z.nativeEnum(InventoryHoldStatus).optional().safeParse(req.query.status);
    res.json(await listHolds(req.auth!.tenantId, req.propertyContext?.propertyId, status.success ? status.data : undefined));
  }),
);

router.post(
  "/holds",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.holds.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createHoldSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = req.propertyContext?.propertyId;
    if (!propertyId) {
      res.status(400).json({ error: "Select a property before placing a hold." });
      return;
    }
    try {
      const hold = await createHold({
        tenantId: req.auth!.tenantId,
        propertyId,
        roomId: parsed.data.roomId,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        source: parsed.data.source,
        operatingModel: parsed.data.operatingModel,
        ttlMinutes: parsed.data.ttlMinutes,
        note: parsed.data.note,
        actorStaffId: await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId),
      });
      res.status(201).json(hold);
    } catch (error) {
      if (respondOccupancyError(res, error, "Unit not found")) return;
      throw error;
    }
  }),
);

router.delete(
  "/holds/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.holds.manage"),
  asyncHandler(async (req: Request, res: Response) => {
    try {
      res.json(await releaseHold(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId));
    } catch (error) {
      if (respondOccupancyError(res, error, "Hold not found")) return;
      throw error;
    }
  }),
);

const convertSchema = z.object({
  guest: z.object({
    name: z.string().min(1),
    phone: z.string().min(1).optional(),
    email: z.string().email(),
  }),
});

// Converting a hold creates a reservation, so it needs the reservations
// power as well as the holds power.
router.post(
  "/holds/:id/convert",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.holds.manage"),
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    const parsed = convertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const result = await convertHold(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId, parsed.data.guest);
      res.status(201).json({ hold: result.hold, reservation: { ...result.reservation, guest: toSafeGuest(result.reservation.guest) } });
    } catch (error) {
      if (respondOccupancyError(res, error, "Hold not found")) return;
      throw error;
    }
  }),
);

// ------------------------------------------------------------------ blocks

const createBlockSchema = z.object({
  propertyId: z.string().optional(),
  roomId: z.string().min(1),
  kind: z.nativeEnum(InventoryBlockKind),
  startDate: z.coerce.date(),
  endDate: z.coerce.date().nullable().optional(),
  reason: z.string().trim().min(1).max(500),
  maintenanceTaskId: z.string().optional(),
});

router.get(
  "/inventory-blocks",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.availability.view"),
  asyncHandler(async (req, res) => {
    const status = z.nativeEnum(InventoryBlockStatus).optional().safeParse(req.query.status);
    res.json(await listBlocks(req.auth!.tenantId, req.propertyContext?.propertyId, status.success ? status.data : undefined));
  }),
);

router.post(
  "/inventory-blocks",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.blocks.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createBlockSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = req.propertyContext?.propertyId;
    if (!propertyId) {
      res.status(400).json({ error: "Select a property before blocking a unit." });
      return;
    }
    try {
      const block = await createBlock({
        tenantId: req.auth!.tenantId,
        propertyId,
        roomId: parsed.data.roomId,
        kind: parsed.data.kind,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate ?? null,
        reason: parsed.data.reason,
        maintenanceTaskId: parsed.data.maintenanceTaskId,
        actorStaffId: await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId),
      });
      res.status(201).json(block);
    } catch (error) {
      if (respondOccupancyError(res, error, "Unit not found")) return;
      throw error;
    }
  }),
);

function closeBlockHandler(to: "COMPLETED" | "CANCELLED") {
  return asyncHandler(async (req: Request, res: Response) => {
    try {
      res.json(await closeBlock(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId, to));
    } catch (error) {
      if (respondOccupancyError(res, error, "Block not found")) return;
      throw error;
    }
  });
}

router.post("/inventory-blocks/:id/release", requireAuth, attachPropertyContext, requirePermission("accommodation.blocks.manage"), closeBlockHandler("COMPLETED"));
router.post("/inventory-blocks/:id/cancel", requireAuth, attachPropertyContext, requirePermission("accommodation.blocks.manage"), closeBlockHandler("CANCELLED"));

export default router;
