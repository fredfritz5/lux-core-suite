import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import {
  listBookings,
  createBooking,
  confirmBooking,
  assignBooking,
  startTrip,
  markArrived,
  startProgress,
  completeTrip,
  cancelBooking,
  payBooking,
  BookingResourcePropertyMismatchError,
  BookingNotCompletedForPaymentError,
  OrderNotPayableError,
  VehicleUnavailableError,
} from "./transferBookingService.js";
import { InvalidTransferBookingTransitionError } from "./transferBookingStateMachine.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/transportation/bookings",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.bookings.view"),
  asyncHandler(async (req, res) => {
    const bookings = await listBookings(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(bookings);
  }),
);

const createSchema = z.object({
  serviceId: z.string().min(1),
  vehicleId: z.string().min(1).optional(),
  driverId: z.string().min(1).optional(),
  pickupLocationId: z.string().min(1).optional(),
  dropoffLocationId: z.string().min(1).optional(),
  guestName: z.string().optional(),
  guestPhone: z.string().min(1).optional(),
  scheduledTime: z.string().min(1),
  notes: z.string().optional(),
  roomId: z.string().min(1).optional(),
});

router.post(
  "/transportation/bookings",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.bookings.manage"),
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const propertyId = await resolvePropertyOrRespond(req, res);
    if (!propertyId) return;
    try {
      const staffId = await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId);
      const booking = await createBooking(req.auth!.tenantId, propertyId, { ...parsed.data, staffId });
      res.status(201).json(booking);
    } catch (error) {
      if (error instanceof BookingResourcePropertyMismatchError) {
        res.status(400).json({ error: "One of the selected resources does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

function transitionRoute(path: string, action: (tenantId: string, id: string, contextPropertyId?: string) => Promise<unknown>) {
  router.patch(
    path,
    requireAuth,
    attachPropertyContext,
    requirePermission("transportation.bookings.manage"),
    asyncHandler(async (req, res) => {
      try {
        const booking = await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(booking);
      } catch (error) {
        if (error instanceof InvalidTransferBookingTransitionError) {
          res.status(409).json({ error: error.message });
          return;
        }
        if (error instanceof VehicleUnavailableError) {
          res.status(409).json({ error: error.message });
          return;
        }
        if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
          res.status(404).json({ error: "Booking not found" });
          return;
        }
        throw error;
      }
    }),
  );
}

transitionRoute("/transportation/bookings/:id/confirm", confirmBooking);
transitionRoute("/transportation/bookings/:id/en-route", startTrip);
transitionRoute("/transportation/bookings/:id/arrived", markArrived);
transitionRoute("/transportation/bookings/:id/in-progress", startProgress);
transitionRoute("/transportation/bookings/:id/complete", completeTrip);
transitionRoute("/transportation/bookings/:id/cancel", cancelBooking);

const assignSchema = z.object({ vehicleId: z.string().min(1).optional(), driverId: z.string().min(1).optional() });

router.patch(
  "/transportation/bookings/:id/assign",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.bookings.manage"),
  asyncHandler(async (req, res) => {
    const parsed = assignSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const booking = await assignBooking(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(booking);
    } catch (error) {
      if (error instanceof InvalidTransferBookingTransitionError || error instanceof VehicleUnavailableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof BookingResourcePropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Booking not found" });
        return;
      }
      throw error;
    }
  }),
);

const paySchema = z.object({ method: z.enum(["CASH", "CARD"]) });

router.patch(
  "/transportation/bookings/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("transportation.bookings.manage"),
  asyncHandler(async (req, res) => {
    const parsed = paySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const booking = await payBooking(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(booking);
    } catch (error) {
      if (error instanceof BookingNotCompletedForPaymentError || error instanceof OrderNotPayableError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Booking not found" });
        return;
      }
      throw error;
    }
  }),
);

export default router;
