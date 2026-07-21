import { Router } from "express";
import { z } from "zod";
import { Prisma, ReservationSource } from "@prisma/client";
import {
  createReservation,
  RoomNotAvailableError,
  beginCheckIn,
  checkInReservation,
  checkOutReservation,
  cancelReservation,
  markNoShow,
  completeRegistration,
} from "./reservationService.js";
import { InvalidStatusTransitionError } from "./reservationStateMachine.js";
import { RoomLockError } from "../../shared/redis/roomLock.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import { withTenant } from "../../shared/db/tenantContext.js";

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

const router = Router();

const createReservationSchema = z.object({
  propertyId: z.string(),
  roomId: z.string(),
  guest: z.object({
    name: z.string().min(1),
    phone: z.string().min(1).optional(),
    email: z.string().email().optional(),
  }),
  checkIn: z.coerce.date(),
  checkOut: z.coerce.date(),
  source: z.nativeEnum(ReservationSource).default(ReservationSource.DIRECT),
});

router.post(
  "/reservations",
  requireAuth,
  requireRole("OWNER", "GM", "FRONT_DESK", "AI_SERVICE"),
  asyncHandler(async (req, res) => {
    const parsed = createReservationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const reservation = await createReservation({
        tenantId: req.auth!.tenantId,
        ...parsed.data,
      });
      res.status(201).json(reservation);
    } catch (error) {
      if (error instanceof RoomNotAvailableError || error instanceof RoomLockError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/reservations",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const reservations = await withTenant(tenantId, (tx) =>
      tx.reservation.findMany({
        where: propertyId ? { propertyId } : undefined,
        include: { guest: true, room: { include: { roomType: true } }, property: true },
        orderBy: { checkIn: "desc" },
      }),
    );
    res.json(reservations);
  }),
);

const registrationSchema = z.object({
  idType: z.enum(["NATIONAL_ID", "PASSPORT", "DRIVING_LICENSE", "OTHER"]),
  idNumber: z.string().min(1),
});

router.patch(
  "/reservations/:id/registration",
  requireAuth,
  requireRole("OWNER", "GM", "FRONT_DESK"),
  asyncHandler(async (req, res) => {
    const parsed = registrationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const reservation = await completeRegistration(req.auth!.tenantId, req.params.id, parsed.data);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/reservations/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const reservation = await withTenant(tenantId, (tx) =>
      tx.reservation.findUnique({
        where: { id: req.params.id },
        include: {
          guest: true,
          room: { include: { roomType: true } },
          property: true,
          payments: true,
        },
      }),
    );
    if (!reservation) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    res.json(reservation);
  }),
);

// Optional — reception doing a longer walk-in intake can mark "actively
// working on this guest now" before the final check-in click, so anyone
// else looking at the arrivals list can see that too. Not required: the
// check-in route below still works directly from CONFIRMED.
router.patch(
  "/reservations/:id/begin-check-in",
  requireAuth,
  requireRole("OWNER", "GM", "FRONT_DESK"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await beginCheckIn(req.auth!.tenantId, req.params.id);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      if (error instanceof InvalidStatusTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const checkInSchema = z.object({ keyLabel: z.string().optional() });

router.patch(
  "/reservations/:id/check-in",
  requireAuth,
  requireRole("OWNER", "GM", "FRONT_DESK"),
  asyncHandler(async (req, res) => {
    const parsed = checkInSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const reservation = await checkInReservation(
        req.auth!.tenantId,
        req.params.id,
        parsed.data.keyLabel,
        req.auth!.userId,
      );
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      if (error instanceof InvalidStatusTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/reservations/:id/check-out",
  requireAuth,
  requireRole("OWNER", "GM", "FRONT_DESK"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await checkOutReservation(req.auth!.tenantId, req.params.id);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      if (error instanceof InvalidStatusTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/reservations/:id/cancel",
  requireAuth,
  requireRole("OWNER", "GM", "FRONT_DESK", "AI_SERVICE"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await cancelReservation(req.auth!.tenantId, req.params.id);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      if (error instanceof InvalidStatusTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.patch(
  "/reservations/:id/no-show",
  requireAuth,
  requireRole("OWNER", "GM", "FRONT_DESK"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await markNoShow(req.auth!.tenantId, req.params.id);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      if (error instanceof InvalidStatusTransitionError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

export default router;
