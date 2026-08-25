import { Router } from "express";
import { z } from "zod";
import { Prisma, ReservationSource, type Guest } from "@prisma/client";
import {
  createReservation,
  RoomNotAvailableError,
  RoomPropertyMismatchError,
  beginCheckIn,
  checkInReservation,
  checkOutReservation,
  cancelReservation,
  markNoShow,
  completeRegistration,
} from "./reservationService.js";
import { getReservationFolio } from "./folioService.js";
import { InvalidStatusTransitionError } from "./reservationStateMachine.js";
import { RoomLockError } from "../../shared/redis/roomLock.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { PropertyMismatchError, assertPropertyContextMatch, attachPropertyContext } from "../../shared/http/propertyContext.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { env } from "../../config/env.js";
import { toSafeGuest } from "../guests/guestService.js";
import {
  activateGuestPortal,
  deactivateGuestPortal,
  GuestHasNoEmailError,
  ReservationNotFoundError,
} from "../guestAuth/guestPortalActivationService.js";

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

// Every route below that includes a Guest relation must send the response
// through this first — see toSafeGuest for why (passwordHash/
// passwordResetToken have no business leaving the server in a reservation
// payload, staff-facing or, worse, the public booking endpoints).
function sanitizeReservation<T extends { guest: Guest }>(reservation: T): Omit<T, "guest"> & { guest: ReturnType<typeof toSafeGuest> } {
  return { ...reservation, guest: toSafeGuest(reservation.guest) };
}

const router = Router();

const createReservationSchema = z.object({
  propertyId: z.string(),
  roomId: z.string(),
  guest: z.object({
    name: z.string().min(1),
    phone: z.string().min(1).optional(),
    // Required, not optional — every guest needs to be reachable for
    // guest-portal activation (email is the only login identifier the
    // portal has), so a reservation without one would create a guest who
    // can never be given portal access at all.
    email: z.string().email(),
  }),
  checkIn: z.coerce.date(),
  checkOut: z.coerce.date(),
  source: z.nativeEnum(ReservationSource).default(ReservationSource.DIRECT),
});

router.post(
  "/reservations",
  requireAuth,
  requirePermission("reservations"),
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
      res.status(201).json(sanitizeReservation(reservation));
    } catch (error) {
      if (error instanceof RoomNotAvailableError || error instanceof RoomLockError) {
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
    res.json(reservations.map(sanitizeReservation));
  }),
);

// Registered before /reservations/:id so "search" is never swallowed as
// an :id value. Searches across the tenant's full history, not just
// today/this property — finding a past or future guest by any of these
// is the actual point.
router.get(
  "/reservations/search",
  requireAuth,
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      res.json([]);
      return;
    }
    const tenantId = req.auth!.tenantId;
    const reservations = await withTenant(tenantId, (tx) =>
      tx.reservation.findMany({
        where: {
          OR: [
            { id: q },
            { idNumber: q },
            { guest: { name: { contains: q, mode: "insensitive" } } },
            { guest: { phone: { contains: q } } },
          ],
        },
        include: { guest: true, room: { include: { roomType: true } }, property: true },
        orderBy: { checkIn: "desc" },
        take: 20,
      }),
    );
    res.json(reservations.map(sanitizeReservation));
  }),
);

const registrationSchema = z.object({
  idType: z.enum(["NATIONAL_ID", "PASSPORT", "DRIVING_LICENSE", "OTHER"]),
  idNumber: z.string().min(1),
});

router.patch(
  "/reservations/:id/registration",
  requireAuth,
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    const parsed = registrationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const reservation = await completeRegistration(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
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
  attachPropertyContext,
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
    try {
      assertPropertyContextMatch(reservation.propertyId, req.propertyContext?.propertyId);
    } catch {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    res.json(sanitizeReservation(reservation));
  }),
);

router.get(
  "/reservations/:id/folio",
  requireAuth,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const folio = await getReservationFolio(req.auth!.tenantId, req.params.id);
      res.json(folio);
    } catch (error) {
      if (isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      throw error;
    }
  }),
);

// Front desk's one action to turn a booking into real portal access — see
// guestPortalActivationService.ts for what it actually does. Also the
// "Reactivate" action for a guest whose access was previously switched
// off: same endpoint, since issuing a fresh temporary password is exactly
// right either way.
router.post(
  "/reservations/:id/activate-portal",
  requireAuth,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const result = await activateGuestPortal(req.auth!.tenantId, req.params.id, env.frontendUrl);
      res.json(result);
    } catch (error) {
      if (error instanceof ReservationNotFoundError || isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      if (error instanceof GuestHasNoEmailError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.post(
  "/reservations/:id/deactivate-portal",
  requireAuth,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const result = await deactivateGuestPortal(req.auth!.tenantId, req.params.id);
      res.json(result);
    } catch (error) {
      if (error instanceof ReservationNotFoundError || isNotFoundError(error)) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      throw error;
    }
  }),
);

// Optional — reception doing a longer walk-in intake can mark "actively
// working on this guest now" before the final check-in click, so anyone
// else looking at the arrivals list can see that too. Not required: the
// check-in route below still works directly from CONFIRMED.
router.patch(
  "/reservations/:id/begin-check-in",
  requireAuth,
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await beginCheckIn(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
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
  attachPropertyContext,
  requirePermission("reservations"),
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
        req.propertyContext?.propertyId,
      );
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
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
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await checkOutReservation(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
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
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await cancelReservation(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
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
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await markNoShow(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(reservation);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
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
