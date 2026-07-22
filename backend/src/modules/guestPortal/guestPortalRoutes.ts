import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireGuestAuth } from "../guestAuth/guestAuthMiddleware.js";
import { getReservationFolio } from "../reservations/folioService.js";
import { cancelReservation } from "../reservations/reservationService.js";
import { InvalidStatusTransitionError } from "../reservations/reservationStateMachine.js";
import { createFacilityBooking, FacilityNotAvailableError } from "../facilities/facilityService.js";
import { FacilityLockError } from "../../shared/redis/roomLock.js";

const router = Router();

// Every route below is scoped to req.guestAuth.guestId, never just
// tenantId — a logged-in guest can see their own stays, never another
// guest's, even one at the same property.
router.get(
  "/guest/reservations",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const reservations = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.reservation.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { room: { include: { roomType: true } }, property: true },
        orderBy: { checkIn: "desc" },
      }),
    );
    res.json(reservations);
  }),
);

router.get(
  "/guest/reservations/:id/folio",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    // Ownership check first, before folioService ever runs — a guest
    // guessing another reservation's id at this same property must get
    // the same 404 as a nonexistent one, not a peek at someone else's bill.
    const reservation = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { guestId: true } }),
    );
    if (!reservation || reservation.guestId !== req.guestAuth!.guestId) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    const folio = await getReservationFolio(req.guestAuth!.tenantId, req.params.id);
    res.json(folio);
  }),
);

// Self-service cancellation — deliberately narrower than what the
// underlying state machine technically permits (CONFIRMED or CHECKING_IN
// → CANCELLED): a guest can back out of a plain confirmed booking
// themselves, but once front desk has actively started processing them
// (CHECKING_IN), that's a human conversation, not a self-service click.
router.patch(
  "/guest/reservations/:id/cancel",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const reservation = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { guestId: true, status: true } }),
    );
    if (!reservation || reservation.guestId !== req.guestAuth!.guestId) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    if (reservation.status !== "CONFIRMED") {
      res
        .status(400)
        .json({ error: "This reservation can no longer be cancelled online — please contact the property." });
      return;
    }
    try {
      const updated = await cancelReservation(req.guestAuth!.tenantId, req.params.id);
      res.json(updated);
    } catch (error) {
      if (error instanceof InvalidStatusTransitionError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// A logged-in guest booking a facility already IS the identity that would
// otherwise need typing into the anonymous public form — reuses the exact
// same createFacilityBooking (same Redis lock, same exclusion-constraint
// guarantee as every other booking path) rather than a parallel
// implementation, just fed from the session instead of a request body.
router.get(
  "/guest/facility-bookings",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const bookings = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.facilityBooking.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { facility: true },
        orderBy: { startsAt: "desc" },
      }),
    );
    res.json(bookings);
  }),
);

const createGuestFacilityBookingSchema = z.object({
  facilityId: z.string(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
});

router.post(
  "/guest/facility-bookings",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const parsed = createGuestFacilityBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const guest = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } }),
    );
    try {
      const booking = await createFacilityBooking({
        tenantId: req.guestAuth!.tenantId,
        facilityId: parsed.data.facilityId,
        guest: { name: guest.name, phone: guest.phone ?? undefined, email: guest.email ?? undefined },
        startsAt: parsed.data.startsAt,
        endsAt: parsed.data.endsAt,
      });
      res.status(201).json(booking);
    } catch (error) {
      if (error instanceof FacilityNotAvailableError || error instanceof FacilityLockError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

export default router;
