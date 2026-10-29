import { Router } from "express";
import { z } from "zod";
import { Prisma, ReservationSource, type Guest } from "@prisma/client";
import {
  createReservation,
  createReservationWithAgreedPrice,
  RoomNotAvailableError,
  UnitNotAvailableError,
  UnitNotSellableError,
  InvalidStayDatesError,
  RoomPropertyMismatchError,
  RoomNotReadyForCheckInError,
  OutstandingBalanceError,
  beginCheckIn,
  checkInReservation,
  checkOutReservation,
  cancelReservation,
  markNoShow,
  restoreReservation,
  completeRegistration,
  amendReservation,
  ReservationNotAmendableError,
} from "./reservationService.js";
import { getReservationFolio, addReservationCharge } from "./folioService.js";
import { InvalidStatusTransitionError } from "./reservationStateMachine.js";
import { RoomLockError } from "../../shared/redis/roomLock.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requestHasPermission, requireAnyPermission, requirePermission } from "../permissions/permissionMiddleware.js";
import { PropertyMismatchError, assertPropertyContextMatch, attachPropertyContext } from "../../shared/http/propertyContext.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { env } from "../../config/env.js";
import { toSafeGuest } from "../guests/guestService.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { AccommodationPricingError, agreedPricingSchema } from "../accommodation/accommodationPricing.js";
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
  // Only staff who may manage rates can set one; checked in the handler.
  agreedPrice: agreedPricingSchema.optional(),
});

router.post(
  "/reservations",
  requireAuth,
  // Branch isolation — this used to write parsed.data.propertyId straight
  // to createReservation with no check at all: a branch-restricted user
  // could create a reservation (and its room hold) for a branch they have
  // no business touching. attachPropertyContext reads body.propertyId as
  // one of its 3 sources (see readRequestedPropertyId), so this both
  // enforces the restriction and resolves/validates it against the
  // tenant in one pass; the handler below then uses the *enforced*
  // req.propertyContext.propertyId, not the raw body value, so a
  // restricted user's request can never disagree with their own branch
  // by the time it reaches createReservation.
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    const parsed = createReservationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!req.propertyContext?.propertyId) {
      res.status(400).json({ error: "Select a property before creating a reservation." });
      return;
    }

    const { agreedPrice, ...bookingFields } = parsed.data;
    if (agreedPrice && !(await requestHasPermission(req, "accommodation.rates.manage"))) {
      res.status(403).json({ error: "Your role cannot set an agreed price. Ask a manager.", code: "AGREED_PRICE_NOT_ALLOWED" });
      return;
    }

    try {
      const bookingInput = { tenantId: req.auth!.tenantId, ...bookingFields, propertyId: req.propertyContext.propertyId };
      const reservation = agreedPrice
        ? await createReservationWithAgreedPrice(bookingInput, agreedPrice, await resolveStaffIdForUser(req.auth!.tenantId, req.auth!.userId))
        : await createReservation(bookingInput);
      res.status(201).json(sanitizeReservation(reservation));
    } catch (error) {
      // P2 Package 1 — INV-03: a zero-night or inverted range is a
      // validation error (it used to reach Postgres: 500 or a silent
      // zero-night booking).
      if (error instanceof AccommodationPricingError) {
        res.status(400).json({ error: error.message, code: error.code });
        return;
      }
      if (error instanceof InvalidStayDatesError) {
        res.status(400).json({ error: error.message, code: "INVALID_DATE_RANGE" });
        return;
      }
      if (error instanceof UnitNotSellableError) {
        res.status(400).json({ error: error.message, code: "UNIT_NOT_SELLABLE" });
        return;
      }
      // Staff see what is in the way (kinds/dates only; no guest data).
      if (error instanceof UnitNotAvailableError) {
        res.status(409).json({ error: error.message, code: "UNIT_NOT_AVAILABLE", conflicts: error.conflicts });
        return;
      }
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

// WP-8A1 (PF-09a) — every read below used to check only "is logged in":
// Kitchen, Laundry, Security and Housekeeping could list every
// reservation at their branch, including guest phone/email and ID
// number. Now gated by an explicit view key. Existing tenants' Front
// Desk/GM (`reservations`) and Accounting/cashiers (`payments`) receive it
// through LEGACY_IMPLIED_RESOURCES; nobody else does unless granted.
router.get(
  "/reservations",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.reservations.view"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const reservations = await withTenant(tenantId, (tx) =>
      tx.reservation.findMany({
        where: propertyId ? { propertyId } : undefined,
        include: { guest: true, room: { include: { roomType: true } }, property: true, accommodationRateLines: { select: { amount: true } } },
        orderBy: { checkIn: "desc" },
      }),
    );
    res.json(reservations.map(sanitizeReservation));
  }),
);

// Registered before /reservations/:id so "search" is never swallowed as
// an :id value. Searches across the tenant's full history, not just
// today — finding a past or future guest by any of these is the actual
// point. Branch isolation still applies, though: a restricted user's
// search stays scoped to their own branch, same as the plain list route
// above — an unrestricted caller (Owner/GM/floating staff) keeps
// searching the whole tenant.
router.get(
  "/reservations/search",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.reservations.view"),
  asyncHandler(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (!q) {
      res.json([]);
      return;
    }
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const reservations = await withTenant(tenantId, (tx) =>
      tx.reservation.findMany({
        where: {
          ...(propertyId ? { propertyId } : {}),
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

// WP-8A1 (D-A02) — the restricted operational view Housekeeping (and a
// maintenance manager planning OOO repairs) actually needs: which room
// has which stay, in what state, on which dates. Deliberately carries NO
// guest data at all — no name, phone, email, ID type/number — and no
// payments, so holding `housekeeping` never implies full reservation
// access. Property-scoped exactly like the full list (a restricted user
// is forced to their own branch by attachPropertyContext). Registered
// before /reservations/:id so the literal path is never read as an id.
router.get(
  "/reservations/operational-summary",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("accommodation.reservations.view", "housekeeping", "housekeeping_assign", "maintenance_manage"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const rows = await withTenant(tenantId, (tx) =>
      tx.reservation.findMany({
        where: {
          ...(propertyId ? { propertyId } : {}),
          status: { in: ["CONFIRMED", "CHECKING_IN", "CHECKED_IN"] },
        },
        select: { id: true, propertyId: true, roomId: true, status: true, checkIn: true, checkOut: true },
        orderBy: { checkIn: "asc" },
      }),
    );
    res.json(rows);
  }),
);

// ID number is deliberately optional — not every guest carries one, and
// check-in must never be blocked on it. idType is still required whenever
// an idNumber is actually given (a number with no stated type isn't
// useful), enforced via .refine below rather than making both
// independently optional and silently allowing a mismatched pair.
const registrationSchema = z
  .object({
    idType: z.enum(["NATIONAL_ID", "PASSPORT", "DRIVING_LICENSE", "OTHER"]).optional(),
    idNumber: z.string().min(1).optional(),
  })
  .refine((v) => !v.idNumber || v.idType, { message: "Select an ID type to go with the ID number.", path: ["idType"] });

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
  requirePermission("accommodation.reservations.view"),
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
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    // Branch isolation — this route had no property check at all (tenant
    // RLS only), so a branch-restricted user could pull another branch's
    // billing/payment detail for any reservation id in the same tenant
    // just by guessing/enumerating ids. Same object-level guard as
    // GET /reservations/:id above.
    const reservation = await withTenant(tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { propertyId: true } }),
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
    try {
      const folio = await getReservationFolio(tenantId, req.params.id);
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

const addChargeSchema = z.object({
  description: z.string().min(1),
  amount: z.coerce.number().positive(),
});

// Front Desk's manual/incidental charge — see ReservationCharge's schema
// comment. Same branch-isolation guard as the folio route right above,
// since this is the same "does this reservation id even belong to the
// caller's branch" concern.
router.post(
  "/reservations/:id/charges",
  requireAuth,
  attachPropertyContext,
  requirePermission("payments"),
  asyncHandler(async (req, res) => {
    const parsed = addChargeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenantId = req.auth!.tenantId;
    const reservation = await withTenant(tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { propertyId: true } }),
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
    const staffId = await resolveStaffIdForUser(tenantId, req.auth!.userId);
    const charge = await addReservationCharge(tenantId, req.params.id, {
      description: parsed.data.description,
      amount: parsed.data.amount,
      staffId,
    });
    res.status(201).json(charge);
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
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    // Branch isolation — same gap as the folio route above: a
    // branch-restricted user must not be able to activate/reset another
    // branch's guest portal by id.
    const reservationForScope = await withTenant(req.auth!.tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { propertyId: true } }),
    );
    if (!reservationForScope) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    try {
      assertPropertyContextMatch(reservationForScope.propertyId, req.propertyContext?.propertyId);
    } catch {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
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

// WP-8A1 (PF-10c) — this route ran property context only implicitly (via
// gateRouter) and neither the handler nor deactivateGuestPortal compared
// the reservation's property to it, so a branch-restricted user could
// switch off another branch's guest's portal login by reservation id.
// attachPropertyContext is now explicit here (not left to the gate
// wrapper) and the service enforces the object-level match.
router.post(
  "/reservations/:id/deactivate-portal",
  requireAuth,
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const result = await deactivateGuestPortal(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
      res.json(result);
    } catch (error) {
      if (error instanceof ReservationNotFoundError || isNotFoundError(error) || error instanceof PropertyMismatchError) {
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
      // WP-5 (R11-A) — a room that isn't READY blocks the whole check-in;
      // this is a domain-level 409, the same convention as every other
      // "valid request, current state doesn't allow it" case above, not a
      // 400 (nothing about the request itself is malformed) or a 500.
      if (error instanceof RoomNotReadyForCheckInError) {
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
      // WP-5 (R11-B) — a positive outstanding balance blocks checkout; same
      // domain-level 409 convention as every other blocked-by-current-
      // state case on this route.
      if (error instanceof OutstandingBalanceError) {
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

// Change the dates of a booking / extend or shorten a stay under way. The occupancy ledger refuses any clash (409 with the
// conflicts named); a booking with an agreed price cannot be re-dated here (REPRICE_REQUIRED). Same gate as the other desk actions.
const amendSchema = z
  .object({ checkIn: z.coerce.date().optional(), checkOut: z.coerce.date().optional() })
  .refine((v) => v.checkIn !== undefined || v.checkOut !== undefined, { message: "Give a new check-in and/or check-out date." });
router.patch(
  "/reservations/:id/amend",
  requireAuth,
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    const parsed = amendSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", code: "INVALID_REQUEST", details: parsed.error.flatten() });
      return;
    }
    try {
      res.json(await amendReservation(req.auth!.tenantId, req.params.id, parsed.data, req.propertyContext?.propertyId, req.auth!.userId));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Reservation not found" });
        return;
      }
      if (error instanceof ReservationNotAmendableError) {
        res.status(409).json({ error: error.message, code: error.code });
        return;
      }
      if (error instanceof InvalidStayDatesError) {
        res.status(400).json({ error: error.message, code: "INVALID_DATE_RANGE" });
        return;
      }
      if (error instanceof UnitNotAvailableError) {
        res.status(409).json({ error: error.message, code: "UNIT_NOT_AVAILABLE", conflicts: error.conflicts });
        return;
      }
      if (error instanceof RoomLockError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// A cancellation made by mistake, restored back to CONFIRMED. Can fail
// with the same 409 a brand-new booking would if another guest has since
// taken the room for overlapping dates — restoring re-enters the same
// room/date range the exclusion constraint guards.
router.patch(
  "/reservations/:id/restore",
  requireAuth,
  attachPropertyContext,
  requirePermission("reservations"),
  asyncHandler(async (req, res) => {
    try {
      const reservation = await restoreReservation(req.auth!.tenantId, req.params.id, req.propertyContext?.propertyId);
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
      if (error instanceof RoomNotAvailableError || error instanceof RoomLockError) {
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
