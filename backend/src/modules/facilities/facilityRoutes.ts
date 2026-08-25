import { Router } from "express";
import { z } from "zod";
import { Prisma, type Guest } from "@prisma/client";
import {
  cancelFacilityBooking,
  createFacility,
  createFacilityBooking,
  deleteFacility,
  FacilityNotAvailableError,
  FacilityNotEnabledError,
  listFacilities,
  listFacilityBookings,
} from "./facilityService.js";
import { FacilityLockError } from "../../shared/redis/roomLock.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { toSafeGuest } from "../guests/guestService.js";
import { attachPropertyContext, PropertyMismatchError } from "../../shared/http/propertyContext.js";

// Same reasoning as reservationRoutes.ts's copy — a Guest relation carries
// real login credentials a booking response has no business exposing.
function sanitizeBooking<T extends { guest: Guest }>(booking: T): Omit<T, "guest"> & { guest: ReturnType<typeof toSafeGuest> } {
  return { ...booking, guest: toSafeGuest(booking.guest) };
}

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/facilities",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    res.json(await listFacilities(req.auth!.tenantId, req.propertyContext?.propertyId));
  }),
);

const facilityTypeSchema = z.enum([
  "EVENT_SPACE",
  "CONFERENCE_ROOM",
  "POOL",
  "GYM",
  "SPA",
  "RESTAURANT_TABLE",
  "OTHER",
]);

const createFacilitySchema = z.object({
  propertyId: z.string(),
  type: facilityTypeSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  capacity: z.coerce.number().int().positive().optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
  pricingMode: z.enum(["HOURLY", "FLAT"]).default("HOURLY"),
  basePrice: z.coerce.number().positive(),
});

router.post(
  "/facilities",
  requireAuth,
  attachPropertyContext,
  requirePermission("facilities_manage"),
  asyncHandler(async (req, res) => {
    const parsed = createFacilitySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const facility = await createFacility(req.auth!.tenantId, parsed.data);
      res.status(201).json(facility);
    } catch (error) {
      if (error instanceof FacilityNotEnabledError) {
        res.status(403).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/facilities/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("facilities_manage"),
  asyncHandler(async (req, res) => {
    try {
      await deleteFacility(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Facility not found" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/facility-bookings",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const facilityId = typeof req.query.facilityId === "string" ? req.query.facilityId : undefined;
    const bookings = await listFacilityBookings(req.auth!.tenantId, facilityId, req.propertyContext?.propertyId);
    res.json(bookings.map(sanitizeBooking));
  }),
);

const createFacilityBookingSchema = z.object({
  facilityId: z.string(),
  guestName: z.string().min(1),
  guestPhone: z.string().optional(),
  guestEmail: z.string().email().optional(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
});

router.post(
  "/facility-bookings",
  requireAuth,
  attachPropertyContext,
  requirePermission("facilities_book"),
  asyncHandler(async (req, res) => {
    const parsed = createFacilityBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const booking = await createFacilityBooking({
        tenantId: req.auth!.tenantId,
        facilityId: parsed.data.facilityId,
        guest: { name: parsed.data.guestName, phone: parsed.data.guestPhone, email: parsed.data.guestEmail },
        startsAt: parsed.data.startsAt,
        endsAt: parsed.data.endsAt,
        contextPropertyId: req.propertyContext?.propertyId,
      });
      res.status(201).json(sanitizeBooking(booking));
    } catch (error) {
      if (error instanceof FacilityNotAvailableError || error instanceof FacilityLockError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Facility not found" });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/facility-bookings/:id/cancel",
  requireAuth,
  attachPropertyContext,
  requirePermission("facilities_book"),
  asyncHandler(async (req, res) => {
    try {
      const booking = await cancelFacilityBooking(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(booking);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Booking not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
