import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext, resolvePropertyOrRespond, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { env } from "../../config/env.js";
import {
  listBookings,
  createBooking,
  completeBooking,
  cancelBooking,
  payBooking,
  initiateMpesaPaymentForBooking,
  ItemPropertyMismatchError,
  InvalidBookingItemError,
  ActivityFullError,
  RoomPropertyMismatchError,
  BookingNotCompletedForPaymentError,
  BookingNotPayableError,
  MpesaPhoneRequiredError,
} from "./poolBookingService.js";
import { InvalidPoolBookingTransitionError } from "./poolBookingStateMachine.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";

const router = Router();

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

router.get(
  "/pool-recreation/bookings",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.bookings.view"),
  asyncHandler(async (req, res) => {
    const bookings = await listBookings(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(bookings);
  }),
);

const createSchema = z.object({
  guestName: z.string().optional(),
  notes: z.string().optional(),
  roomId: z.string().min(1).optional(),
  items: z
    .array(
      z.object({
        kind: z.enum(["ACTIVITY", "CABANA", "EQUIPMENT"]),
        activityId: z.string().min(1).optional(),
        cabanaId: z.string().min(1).optional(),
        equipmentItemId: z.string().min(1).optional(),
        quantity: z.coerce.number().int().positive(),
        scheduledTime: z.string().min(1).optional(),
      }),
    )
    .min(1),
});

router.post(
  "/pool-recreation/bookings",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.bookings.manage"),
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
      if (error instanceof ItemPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof InvalidBookingItemError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof ActivityFullError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof RoomPropertyMismatchError) {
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
    requirePermission("poolRecreation.bookings.manage"),
    asyncHandler(async (req, res) => {
      try {
        const booking = await action(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
        res.json(booking);
      } catch (error) {
        if (error instanceof InvalidPoolBookingTransitionError) {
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

transitionRoute("/pool-recreation/bookings/:id/complete", completeBooking);
transitionRoute("/pool-recreation/bookings/:id/cancel", cancelBooking);

const paySchema = z.object({
  method: z.enum(["CASH", "CARD", "MPESA"]),
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX").optional(),
});

router.patch(
  "/pool-recreation/bookings/:id/pay",
  requireAuth,
  attachPropertyContext,
  requirePermission("poolRecreation.bookings.manage"),
  asyncHandler(async (req, res) => {
    const parsed = paySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      if (parsed.data.method === "MPESA") {
        if (!parsed.data.phoneNumber) throw new MpesaPhoneRequiredError();
        const payment = await initiateMpesaPaymentForBooking(
          req.auth!.tenantId,
          req.params.id,
          { phoneNumber: parsed.data.phoneNumber, callbackBaseUrl: env.mpesa.callbackBaseUrl },
          req.propertyContext?.propertyId,
        );
        res.json(payment);
        return;
      }
      const booking = await payBooking(req.auth!.tenantId, req.params.id, { method: parsed.data.method }, req.propertyContext?.propertyId);
      res.json(booking);
    } catch (error) {
      if (error instanceof BookingNotCompletedForPaymentError || error instanceof BookingNotPayableError || error instanceof MpesaPhoneRequiredError) {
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
