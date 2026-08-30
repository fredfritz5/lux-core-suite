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
  sendQuote,
  markTentative,
  confirmBooking,
  startBooking,
  completeBooking,
  cancelBooking,
  payBooking,
  VenuePropertyMismatchError,
  SeatingConfigurationVenueMismatchError,
  RoomPropertyMismatchError,
  BookingNotCompletedForPaymentError,
  BookingNotPayableError,
} from "./conferenceBookingService.js";
import { InvalidConferenceBookingTransitionError } from "./conferenceBookingStateMachine.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/conference-events/bookings",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.bookings.view"),
  asyncHandler(async (req, res) => {
    const bookings = await listBookings(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(bookings);
  }),
);

const createSchema = z.object({
  venueId: z.string().min(1),
  seatingConfigurationId: z.string().min(1).optional(),
  clientName: z.string().min(1),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  quotedPrice: z.coerce.number().nonnegative(),
  notes: z.string().optional(),
  roomId: z.string().min(1).optional(),
});

router.post(
  "/conference-events/bookings",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.bookings.manage"),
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
      if (error instanceof VenuePropertyMismatchError) {
        res.status(400).json({ error: "That venue or seating configuration does not belong to the current property." });
        return;
      }
      if (error instanceof SeatingConfigurationVenueMismatchError || error instanceof RoomPropertyMismatchError) {
        res.status(400).json({ error: error.message });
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
    requirePermission("conferenceEvents.bookings.manage"),
    asyncHandler(async (req, res) => {
      try {
        const booking = await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(booking);
      } catch (error) {
        if (error instanceof InvalidConferenceBookingTransitionError) {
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

const sendQuoteSchema = z.object({ quotedPrice: z.coerce.number().nonnegative().optional(), quoteValidUntil: z.string().optional() });

router.patch(
  "/conference-events/bookings/:id/send-quote",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.bookings.manage"),
  asyncHandler(async (req, res) => {
    const parsed = sendQuoteSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const booking = await sendQuote(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(booking);
    } catch (error) {
      if (error instanceof InvalidConferenceBookingTransitionError) {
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

transitionRoute("/conference-events/bookings/:id/mark-tentative", markTentative);
transitionRoute("/conference-events/bookings/:id/confirm", confirmBooking);
transitionRoute("/conference-events/bookings/:id/start", startBooking);
transitionRoute("/conference-events/bookings/:id/complete", completeBooking);
transitionRoute("/conference-events/bookings/:id/cancel", cancelBooking);

const paySchema = z.object({ method: z.enum(["CASH", "CARD"]) });

router.patch(
  "/conference-events/bookings/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("conferenceEvents.bookings.manage"),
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
      if (error instanceof BookingNotCompletedForPaymentError || error instanceof BookingNotPayableError) {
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
