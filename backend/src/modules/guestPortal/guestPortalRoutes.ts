import { Router } from "express";
import { z } from "zod";
import { GuestServiceCategory } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireGuestAuth } from "../guestAuth/guestAuthMiddleware.js";
import { requireGuestBusinessUnitActive } from "../guestAuth/guestPortalAccessMiddleware.js";
import { getActiveReservation, getRelevantReservation, NoActiveStayError } from "../guestAuth/activeReservation.js";
import { getReservationFolio } from "../reservations/folioService.js";
import { cancelReservation, checkOutReservation } from "../reservations/reservationService.js";
import { InvalidStatusTransitionError } from "../reservations/reservationStateMachine.js";
import { createFacilityBooking, FacilityNotAvailableError } from "../facilities/facilityService.js";
import { FacilityLockError } from "../../shared/redis/roomLock.js";
import { PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { listMenuItems, createKitchenOrder, InvalidMenuItemOptionsError } from "../kitchen/kitchenService.js";
import { listDrinks } from "../bar/barDrinkService.js";
import { createBarOrder, InvalidDrinkVariantError, InvalidBarModifierError, InvalidBarComboSelectionError } from "../bar/barOrderService.js";
import { listMenuItems as listCoffeeShopMenuItems } from "../coffeeShop/coffeeShopMenuService.js";
import {
  createCoffeeShopOrder,
  InvalidMenuItemVariantError as InvalidCoffeeShopVariantError,
  InvalidModifierSelectionError as InvalidCoffeeShopModifierError,
  InvalidComboSelectionError as InvalidCoffeeShopComboSelectionError,
} from "../coffeeShop/coffeeShopOrderService.js";
import { listServices as listLaundryServices } from "../laundryServices/laundryServiceService.js";
import { createOrder as createLaundryOrder, ItemPropertyMismatchError as LaundryItemPropertyMismatchError } from "../laundryServices/laundryOrderService.js";
import { listTreatments } from "../spa/spaTreatmentService.js";
import { createSpaAppointment, TherapistOrRoomPropertyMismatchError, AppointmentOverlapError } from "../spa/spaAppointmentService.js";
import { listVenues } from "../conferenceEvents/conferenceEventsService.js";
import { createBooking as createConferenceBooking, VenuePropertyMismatchError } from "../conferenceEvents/conferenceBookingService.js";
import { listPlans as listGymPlans } from "../gym/gymService.js";
import { listTrainers as listGymTrainers } from "../gym/gymTrainerService.js";
import { requestMembership, ParentPropertyMismatchError as GymParentPropertyMismatchError } from "../gym/gymMemberService.js";
import { listClasses as listGymClasses, bookClass, ClassFullError } from "../gym/gymClassService.js";
import { listServices as listTransferServices } from "../transportation/transportationServiceService.js";
import {
  createBooking as createTransferBooking,
  BookingResourcePropertyMismatchError,
} from "../transportation/transferBookingService.js";
import { listActivities as listPoolActivities } from "../poolRecreation/poolActivityService.js";
import { listCabanas as listPoolCabanas, listEquipment as listPoolEquipment } from "../poolRecreation/poolRentalService.js";
import {
  createBooking as createPoolBooking,
  ItemPropertyMismatchError as PoolItemPropertyMismatchError,
  InvalidBookingItemError as InvalidPoolBookingItemError,
  ActivityFullError,
} from "../poolRecreation/poolBookingService.js";
import {
  createGuestServiceRequest,
  listMyGuestServiceRequests,
} from "../guestServices/guestServiceRequestService.js";
import { toSafeGuest } from "../guests/guestService.js";
import { initiateMpesaPayment, classifyReservationPaymentError } from "../payments/paymentService.js";
import { listActiveForNav } from "../businessUnits/businessUnitService.js";
import { listMyNotifications, markMyNotificationRead, NotificationNotFoundError } from "../notifications/notificationService.js";

const router = Router();

// This whole router — including GET/POST /guest/facility-bookings and
// GET /guest/business-units, which don't themselves need a Reservation —
// is the existing "your stay" Guest Self-Service Portal surface, gated
// behind Accommodation being installed and ACTIVE. The already-separate,
// already-unauthenticated POST /public/facility-bookings path is
// untouched, so no real capability is removed by gating this one.
//
// The gate itself (requireGuestAuth + requireGuestPortalAccess) is applied
// where this router is mounted in server.ts, via gateRouterPaths — NOT as
// a `router.use(...)` here. A bare `.use()` has no path filter, so it
// would run for every request that reaches this router's position in
// server.ts's middleware chain, including staff routes mounted afterward
// (permissions, roles, media, CMS, ...) — those use a different cookie
// (hc_session, not hc_guest_session), so requireGuestAuth would always see
// "no guest session" and 401 them outright. See shared/http/scopedGate.ts
// for the full story (found via the identical bug on the staff side).
//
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
        .json({ error: "This reservation can no longer be cancelled online. Please contact the property." });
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

// Self-service checkout — reuses the exact same checkOutReservation staff
// already relies on (same synchronous room-status transition, same event
// published), just gated by an extra guard staff don't need: a guest can
// only do this themselves once their balance is actually settled. Front
// desk can still check someone out with an outstanding balance (a human
// judgment call, e.g. "bill to company"); a guest clicking a button on
// their own phone cannot make that call for the property.
router.patch(
  "/guest/reservations/:id/checkout",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const reservation = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { guestId: true, status: true } }),
    );
    if (!reservation || reservation.guestId !== req.guestAuth!.guestId) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    if (reservation.status !== "CHECKED_IN") {
      res.status(400).json({ error: "This reservation isn't currently checked in." });
      return;
    }
    const folio = await getReservationFolio(req.guestAuth!.tenantId, req.params.id);
    if (folio.outstanding > 0) {
      res.status(400).json({ error: "Please settle your outstanding balance before checking out." });
      return;
    }
    try {
      const updated = await checkOutReservation(req.guestAuth!.tenantId, req.params.id);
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

const guestMpesaPaymentSchema = z.object({
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX"),
  amount: z.coerce.number().positive(),
});

// Same initiateMpesaPayment staff already uses from the Payments page —
// this is just that same STK push flow, fed from the guest's own session
// instead of a staff member typing on their behalf.
router.post(
  "/guest/reservations/:id/pay/mpesa",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const parsed = guestMpesaPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const reservation = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { guestId: true } }),
    );
    if (!reservation || reservation.guestId !== req.guestAuth!.guestId) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    try {
      const payment = await initiateMpesaPayment({
        tenantId: req.guestAuth!.tenantId,
        reservationId: req.params.id,
        phoneNumber: parsed.data.phoneNumber,
        amount: parsed.data.amount,
      });
      res.status(202).json(payment);
    } catch (error) {
      // WP-8A1 — reservation state/amount guards (shared payment service).
      const mapped = classifyReservationPaymentError(error);
      if (mapped) {
        res.status(mapped.status).json({ error: mapped.message });
        return;
      }
      throw error;
    }
  }),
);

const guestCardPaymentSchema = z.object({
  amount: z.coerce.number().positive(),
});

// The M-Pesa route above only ever reaches Razzo Pay's own M-Pesa
// integration, which — as of 2026-09 — is a debug stub on their side
// (no live Daraja credentials configured server-side by them yet), so
// no real STK push is ever sent no matter what we do here. CARD goes
// through their real, live Pesapal integration instead, so this is the
// one path that actually settles a guest's bill today; it returns a
// checkoutUrl for the frontend to send the guest to (a hosted page,
// same as every Business Unit's own CARD flow), rather than resolving
// synchronously like M-Pesa's STK prompt does.
router.post(
  "/guest/reservations/:id/pay/card",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const parsed = guestCardPaymentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const reservation = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.reservation.findUnique({ where: { id: req.params.id }, select: { guestId: true } }),
    );
    if (!reservation || reservation.guestId !== req.guestAuth!.guestId) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    try {
      const payment = await initiateMpesaPayment({
        tenantId: req.guestAuth!.tenantId,
        reservationId: req.params.id,
        amount: parsed.data.amount,
        method: "CARD",
      });
      res.status(202).json(payment);
    } catch (error) {
      // WP-8A1 — reservation state/amount guards (shared payment service).
      const mapped = classifyReservationPaymentError(error);
      if (mapped) {
        res.status(mapped.status).json({ error: mapped.message });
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
    try {
      // Gap-closure — every other guest business-unit route derives
      // propertyId from the guest's own active reservation and passes it
      // through as a context check (see /guest/spa/appointments et al.
      // above); this route used to skip that entirely, so a logged-in
      // guest at a multi-property tenant could book a Facility at any
      // branch, not just the one they're actually staying at.
      // createFacilityBooking already accepts contextPropertyId and
      // asserts it against the facility's own propertyId — it was simply
      // never passed from here.
      const booking = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createFacilityBooking({
          tenantId: req.guestAuth!.tenantId,
          facilityId: parsed.data.facilityId,
          guest: { name: guest.name, phone: guest.phone ?? undefined, email: guest.email ?? undefined },
          startsAt: parsed.data.startsAt,
          endsAt: parsed.data.endsAt,
          contextPropertyId: reservation.propertyId,
        });
      });
      res.status(201).json({ ...booking, guest: toSafeGuest(booking.guest) });
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Facility not found" });
        return;
      }
      if (error instanceof FacilityNotAvailableError || error instanceof FacilityLockError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// ---------------------------------------------------------------------
// Room Service — reuses the exact same createKitchenOrder/listMenuItems
// staff-side already relies on, just fed from the guest's own active
// reservation instead of a staff-provided roomId/guestName. Orders placed
// here show up on the kitchen's existing staff dashboard automatically —
// same table, no separate guest-order queue was needed.
//
// Phase 2 (Restaurant audit) — gated with requireGuestBusinessUnitActive
// ("restaurant") on top of the router-wide requireGuestPortalAccess, same
// as restaurantGuestRoutes.ts's own read-only menu already was. Without
// this, a guest could keep placing Room Service orders through a stay
// even after Restaurant was switched off/uninstalled at that property —
// only Accommodation being active was ever checked before.
// ---------------------------------------------------------------------

router.get(
  "/guest/menu",
  requireGuestAuth,
  requireGuestBusinessUnitActive("restaurant"),
  asyncHandler(async (req, res) => {
    try {
      const items = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listMenuItems(req.guestAuth!.tenantId, reservation.propertyId);
      });
      // listMenuItems is shared with the staff-facing Kitchen dashboard,
      // which needs every item regardless of status — a guest must only
      // ever see what's actually orderable and meant to be guest-visible,
      // same rule restaurantMenuService.listGuestVisibleMenu already
      // enforces for the read-only dining menu (isActive/isGuestVisible
      // were previously never checked here, only `available` was, and
      // only client-side).
      const guestVisible = items.filter((item) => item.isActive && item.isGuestVisible && item.available);
      res.json(guestVisible);
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestKitchenOrderSchema = z.object({
  items: z
    .array(
      z.object({
        menuItemId: z.string(),
        quantity: z.number().int().positive(),
        optionIds: z.array(z.string()).optional(),
      }),
    )
    .min(1),
  notes: z.string().optional(),
});

router.post(
  "/guest/kitchen-orders",
  requireGuestAuth,
  requireGuestBusinessUnitActive("restaurant"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestKitchenOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createKitchenOrder(req.guestAuth!.tenantId, {
          propertyId: reservation.propertyId,
          roomId: reservation.roomId,
          reservationId: reservation.id,
          guestName: guest.name,
          notes: parsed.data.notes,
          items: parsed.data.items,
        });
      });
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof NoActiveStayError || error instanceof InvalidMenuItemOptionsError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/kitchen-orders",
  requireGuestAuth,
  requireGuestBusinessUnitActive("restaurant"),
  asyncHandler(async (req, res) => {
    const orders = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.kitchenOrder.findMany({
        where: { reservation: { guestId: req.guestAuth!.guestId } },
        include: { items: { include: { menuItem: true, options: true } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(orders);
  }),
);

// ---------------------------------------------------------------------
// Bar — EPIC 1 gap-closure. Same reuse pattern as Room Service above:
// createBarOrder already existed for staff (Stage 2's roomId/
// reservationId room-charge addition), this just supplies it with the
// guest's own active room/stay instead of a staff-provided one. Gated on
// requireGuestBusinessUnitActive("bar") — a guest at a property with no
// Bar installed/active never reaches this.
// ---------------------------------------------------------------------

router.get(
  "/guest/bar/drinks",
  requireGuestAuth,
  requireGuestBusinessUnitActive("bar"),
  asyncHandler(async (req, res) => {
    try {
      const drinks = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listDrinks(req.guestAuth!.tenantId, undefined, reservation.propertyId);
      });
      // Bar has no isGuestVisible flag of its own (unlike MenuItem) — a
      // guest sees exactly what staff can currently sell: active and
      // available.
      const guestVisible = drinks.filter((d) => d.isActive && d.isAvailable);
      res.json(guestVisible);
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestBarOrderSchema = z.object({
  items: z
    .array(
      z.object({
        drinkId: z.string(),
        variantId: z.string().optional(),
        modifierIds: z.array(z.string()).optional(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
  notes: z.string().optional(),
});

router.post(
  "/guest/bar/orders",
  requireGuestAuth,
  requireGuestBusinessUnitActive("bar"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestBarOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createBarOrder(req.guestAuth!.tenantId, reservation.propertyId, {
          roomId: reservation.roomId,
          reservationId: reservation.id,
          guestName: guest.name,
          notes: parsed.data.notes,
          items: parsed.data.items,
        });
      });
      res.status(201).json(order);
    } catch (error) {
      if (
        error instanceof NoActiveStayError ||
        error instanceof InvalidDrinkVariantError ||
        error instanceof InvalidBarModifierError ||
        error instanceof InvalidBarComboSelectionError
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/bar/orders",
  requireGuestAuth,
  requireGuestBusinessUnitActive("bar"),
  asyncHandler(async (req, res) => {
    const orders = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.barOrder.findMany({
        where: { reservation: { guestId: req.guestAuth!.guestId } },
        include: { items: { include: { drink: true, modifiers: true } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(orders);
  }),
);

// ---------------------------------------------------------------------
// Coffee Shop — EPIC 1 gap-closure. Same reuse pattern as Bar/Room
// Service above.
// ---------------------------------------------------------------------

router.get(
  "/guest/coffee-shop/menu",
  requireGuestAuth,
  requireGuestBusinessUnitActive("coffee_shop"),
  asyncHandler(async (req, res) => {
    try {
      const items = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listCoffeeShopMenuItems(req.guestAuth!.tenantId, undefined, reservation.propertyId);
      });
      const guestVisible = items.filter((item) => item.isActive && item.isAvailable);
      res.json(guestVisible);
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestCoffeeShopOrderSchema = z.object({
  items: z
    .array(
      z.object({
        menuItemId: z.string(),
        variantId: z.string().optional(),
        modifierIds: z.array(z.string()).optional(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
  notes: z.string().optional(),
});

router.post(
  "/guest/coffee-shop/orders",
  requireGuestAuth,
  requireGuestBusinessUnitActive("coffee_shop"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestCoffeeShopOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createCoffeeShopOrder(req.guestAuth!.tenantId, reservation.propertyId, {
          roomId: reservation.roomId,
          reservationId: reservation.id,
          guestName: guest.name,
          notes: parsed.data.notes,
          items: parsed.data.items,
        });
      });
      res.status(201).json(order);
    } catch (error) {
      if (
        error instanceof NoActiveStayError ||
        error instanceof InvalidCoffeeShopVariantError ||
        error instanceof InvalidCoffeeShopModifierError ||
        error instanceof InvalidCoffeeShopComboSelectionError
      ) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/coffee-shop/orders",
  requireGuestAuth,
  requireGuestBusinessUnitActive("coffee_shop"),
  asyncHandler(async (req, res) => {
    const orders = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.coffeeShopOrder.findMany({
        where: { reservation: { guestId: req.guestAuth!.guestId } },
        include: { items: { include: { menuItem: true, modifiers: true } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(orders);
  }),
);

// ---------------------------------------------------------------------
// Spa & Wellness — EPIC 1 gap-closure. Same reuse pattern as Bar/Coffee
// Shop above, with one real difference: a spa booking doesn't collect
// payment at booking time (createSpaAppointment doesn't take a method) —
// the guest reserves a time slot, pays at the spa counter/on completion,
// same as a staff-created walk-in booking. No roomId/room-charge wiring
// here: SpaAppointment.roomId means the treatment room, not the guest's
// hotel room — Spa has no room-charge integration (unlike Bar/Coffee
// Shop/Kitchen), so this guest flow only ever creates a BOOKED
// appointment against the guest's own identity.
// ---------------------------------------------------------------------

router.get(
  "/guest/spa/treatments",
  requireGuestAuth,
  requireGuestBusinessUnitActive("spa"),
  asyncHandler(async (req, res) => {
    try {
      const treatments = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listTreatments(req.guestAuth!.tenantId, undefined, reservation.propertyId);
      });
      const guestVisible = treatments.filter((t) => t.isActive);
      res.json(guestVisible);
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestSpaAppointmentSchema = z.object({
  treatmentId: z.string().min(1),
  therapistId: z.string().min(1).optional(),
  startTime: z.string().min(1),
  specialRequests: z.string().optional(),
});

router.post(
  "/guest/spa/appointments",
  requireGuestAuth,
  requireGuestBusinessUnitActive("spa"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestSpaAppointmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const appointment = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createSpaAppointment(req.guestAuth!.tenantId, reservation.propertyId, {
          treatmentId: parsed.data.treatmentId,
          therapistId: parsed.data.therapistId,
          startTime: parsed.data.startTime,
          specialRequests: parsed.data.specialRequests,
          guestId: guest.id,
          guestName: guest.name,
        });
      });
      res.status(201).json(appointment);
    } catch (error) {
      if (error instanceof NoActiveStayError || error instanceof TherapistOrRoomPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof AppointmentOverlapError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/spa/appointments",
  requireGuestAuth,
  requireGuestBusinessUnitActive("spa"),
  asyncHandler(async (req, res) => {
    const appointments = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.spaAppointment.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { treatment: true, therapist: { select: { id: true, name: true } }, room: { select: { id: true, name: true } } },
        orderBy: { startTime: "desc" },
      }),
    );
    res.json(appointments);
  }),
);

// ---------------------------------------------------------------------
// Conference & Events — EPIC 1 gap-closure. A hotel guest can self-submit
// a meeting/event enquiry; unlike Bar/Coffee Shop/Spa this never
// auto-prices or auto-confirms — it lands at INQUIRY (quotedPrice 0,
// a placeholder until staff actually quotes it) same as any other
// enquiry, and staff runs it through sendQuote/markTentative/confirm
// exactly like a phone/walk-in enquiry would be.
// ---------------------------------------------------------------------

router.get(
  "/guest/conference/venues",
  requireGuestAuth,
  requireGuestBusinessUnitActive("conference_events"),
  asyncHandler(async (req, res) => {
    try {
      const venues = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listVenues(req.guestAuth!.tenantId, reservation.propertyId);
      });
      res.json(venues.filter((v) => v.isActive));
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestConferenceEnquirySchema = z.object({
  venueId: z.string().min(1),
  seatingConfigurationId: z.string().min(1).optional(),
  startTime: z.string().min(1),
  endTime: z.string().min(1),
  notes: z.string().optional(),
});

router.post(
  "/guest/conference/enquiries",
  requireGuestAuth,
  requireGuestBusinessUnitActive("conference_events"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestConferenceEnquirySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const booking = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createConferenceBooking(req.guestAuth!.tenantId, reservation.propertyId, {
          venueId: parsed.data.venueId,
          seatingConfigurationId: parsed.data.seatingConfigurationId,
          clientName: guest.name,
          guestId: guest.id,
          startTime: parsed.data.startTime,
          endTime: parsed.data.endTime,
          // Not yet priced — a real INQUIRY, quoted by staff via
          // sendQuote once they've assessed the request.
          quotedPrice: 0,
          notes: parsed.data.notes,
        });
      });
      res.status(201).json(booking);
    } catch (error) {
      if (error instanceof NoActiveStayError || error instanceof VenuePropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/conference/bookings",
  requireGuestAuth,
  requireGuestBusinessUnitActive("conference_events"),
  asyncHandler(async (req, res) => {
    const bookings = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.conferenceBooking.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { venue: { select: { id: true, name: true } }, seatingConfiguration: { select: { id: true, name: true } } },
        orderBy: { startTime: "desc" },
      }),
    );
    res.json(bookings);
  }),
);

// ---------------------------------------------------------------------
// Gym & Fitness — EPIC 1 gap-closure. Membership plans/trainers are
// browsable; a guest can self-submit a membership request (lands at
// PENDING — no payment collected here, same reasoning as Conference's
// enquiry — staff activates it in person via activateMembership once the
// guest actually shows up and pays) and self-book into an existing
// class (subject to the same capacity check staff bookings go through).
// ---------------------------------------------------------------------

router.get(
  "/guest/gym/membership-plans",
  requireGuestAuth,
  requireGuestBusinessUnitActive("gym"),
  asyncHandler(async (req, res) => {
    try {
      const plans = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listGymPlans(req.guestAuth!.tenantId, reservation.propertyId);
      });
      res.json(plans.filter((p) => p.isActive));
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/gym/trainers",
  requireGuestAuth,
  requireGuestBusinessUnitActive("gym"),
  asyncHandler(async (req, res) => {
    try {
      const trainers = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listGymTrainers(req.guestAuth!.tenantId, reservation.propertyId);
      });
      res.json(trainers.filter((t) => t.isActive));
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestMembershipRequestSchema = z.object({
  planId: z.string().min(1),
  startDate: z.string().min(1),
  endDate: z.string().min(1),
});

router.post(
  "/guest/gym/membership-requests",
  requireGuestAuth,
  requireGuestBusinessUnitActive("gym"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestMembershipRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const member = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return requestMembership(req.guestAuth!.tenantId, reservation.propertyId, {
          planId: parsed.data.planId,
          fullName: guest.name,
          phone: guest.phone ?? undefined,
          guestId: guest.id,
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
        });
      });
      res.status(201).json(member);
    } catch (error) {
      if (error instanceof NoActiveStayError || error instanceof GymParentPropertyMismatchError) {
        res.status(400).json({ error: error instanceof Error ? error.message : "That plan does not belong to the current property." });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/gym/my-membership",
  requireGuestAuth,
  requireGuestBusinessUnitActive("gym"),
  asyncHandler(async (req, res) => {
    const members = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.gymMember.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { plan: { select: { id: true, name: true, price: true } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(members);
  }),
);

router.get(
  "/guest/gym/classes",
  requireGuestAuth,
  requireGuestBusinessUnitActive("gym"),
  asyncHandler(async (req, res) => {
    try {
      const classes = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listGymClasses(req.guestAuth!.tenantId, reservation.propertyId);
      });
      const now = new Date();
      const upcoming = classes.filter((c) => c.isActive && new Date(c.startTime) > now);
      res.json(upcoming);
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const bookGuestClassSchema = z.object({});

router.post(
  "/guest/gym/classes/:id/book",
  requireGuestAuth,
  requireGuestBusinessUnitActive("gym"),
  asyncHandler(async (req, res) => {
    const parsed = bookGuestClassSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const booking = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return bookClass(req.guestAuth!.tenantId, req.params.id, { guestId: guest.id, guestName: guest.name }, reservation.propertyId);
      });
      res.status(201).json(booking);
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof ClassFullError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/gym/my-bookings",
  requireGuestAuth,
  requireGuestBusinessUnitActive("gym"),
  asyncHandler(async (req, res) => {
    const bookings = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.gymClassBooking.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { class: { select: { id: true, name: true, startTime: true, endTime: true } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(bookings);
  }),
);

// ---------------------------------------------------------------------
// Airport Transfers & Transportation — EPIC 1 gap-closure. A guest can
// self-book a transfer, charged to their room by default (same
// roomId->reservationId auto-resolve every other guest-ordering BU
// uses) — lands at REQUESTED, dispatch runs it through the real
// lifecycle from there exactly like a phone-in booking would.
// ---------------------------------------------------------------------

router.get(
  "/guest/transportation/services",
  requireGuestAuth,
  requireGuestBusinessUnitActive("transportation"),
  asyncHandler(async (req, res) => {
    try {
      const services = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listTransferServices(req.guestAuth!.tenantId, undefined, reservation.propertyId);
      });
      res.json(services.filter((s) => s.isActive && s.isAvailable));
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestTransferBookingSchema = z.object({
  serviceId: z.string().min(1),
  pickupLocationId: z.string().min(1).optional(),
  dropoffLocationId: z.string().min(1).optional(),
  scheduledTime: z.string().min(1),
  notes: z.string().optional(),
});

router.post(
  "/guest/transportation/bookings",
  requireGuestAuth,
  requireGuestBusinessUnitActive("transportation"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestTransferBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const booking = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createTransferBooking(req.guestAuth!.tenantId, reservation.propertyId, {
          serviceId: parsed.data.serviceId,
          pickupLocationId: parsed.data.pickupLocationId,
          dropoffLocationId: parsed.data.dropoffLocationId,
          guestName: guest.name,
          guestId: guest.id,
          scheduledTime: parsed.data.scheduledTime,
          notes: parsed.data.notes,
          roomId: reservation.roomId,
        });
      });
      res.status(201).json(booking);
    } catch (error) {
      if (error instanceof NoActiveStayError || error instanceof BookingResourcePropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/transportation/bookings",
  requireGuestAuth,
  requireGuestBusinessUnitActive("transportation"),
  asyncHandler(async (req, res) => {
    const bookings = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.transferBooking.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { service: { select: { id: true, name: true } }, pickupLocation: true, dropoffLocation: true },
        orderBy: { scheduledTime: "desc" },
      }),
    );
    res.json(bookings);
  }),
);

// ---------------------------------------------------------------------
// Pool & Recreation — EPIC 1 gap-closure. A guest can browse the
// combined activities+cabanas+equipment catalog and submit a mixed cart
// in one booking, same createBooking function staff use — capacity
// checks apply identically.
// ---------------------------------------------------------------------

router.get(
  "/guest/pool/catalog",
  requireGuestAuth,
  requireGuestBusinessUnitActive("pool_recreation"),
  asyncHandler(async (req, res) => {
    try {
      const catalog = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const [activities, cabanas, equipment] = await Promise.all([
          listPoolActivities(req.guestAuth!.tenantId, undefined, reservation.propertyId),
          listPoolCabanas(req.guestAuth!.tenantId, undefined, reservation.propertyId),
          listPoolEquipment(req.guestAuth!.tenantId, undefined, reservation.propertyId),
        ]);
        return { activities, cabanas, equipment };
      });
      res.json({
        activities: catalog.activities.filter((a) => a.isActive && a.isAvailable),
        cabanas: catalog.cabanas.filter((c) => c.isActive),
        equipment: catalog.equipment.filter((e) => e.isActive),
      });
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestPoolBookingSchema = z.object({
  notes: z.string().optional(),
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
  "/guest/pool/bookings",
  requireGuestAuth,
  requireGuestBusinessUnitActive("pool_recreation"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestPoolBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const booking = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createPoolBooking(req.guestAuth!.tenantId, reservation.propertyId, {
          guestName: guest.name,
          guestId: guest.id,
          notes: parsed.data.notes,
          items: parsed.data.items,
        });
      });
      res.status(201).json(booking);
    } catch (error) {
      if (error instanceof NoActiveStayError || error instanceof PoolItemPropertyMismatchError || error instanceof InvalidPoolBookingItemError) {
        res.status(400).json({ error: error.message });
        return;
      }
      if (error instanceof ActivityFullError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/pool/bookings",
  requireGuestAuth,
  requireGuestBusinessUnitActive("pool_recreation"),
  asyncHandler(async (req, res) => {
    const bookings = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.poolBooking.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: {
          items: { include: { activity: true, cabana: true, equipmentItem: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(bookings);
  }),
);

// ---------------------------------------------------------------------
// Laundry Services — EPIC 1 gap-closure, full rework. Retires the old
// ungated /guest/laundry-requests routes (LaundryRequest is left
// untouched in the database — historical data only, no longer
// reachable). A guest selects services + quantities directly (the new
// catalog has real prices, unlike the old free-text itemsDescription)
// and it's auto-billed to their room — createOrder lands it at
// REQUESTED, staff receives it into the real production pipeline via
// receiveOrder.
// ---------------------------------------------------------------------

router.get(
  "/guest/laundry-services/catalog",
  requireGuestAuth,
  requireGuestBusinessUnitActive("laundry_services"),
  asyncHandler(async (req, res) => {
    try {
      const services = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        return listLaundryServices(req.guestAuth!.tenantId, undefined, reservation.propertyId);
      });
      res.json(services.filter((s) => s.isActive && s.isAvailable));
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

const createGuestLaundryOrderSchema = z.object({
  notes: z.string().optional(),
  items: z
    .array(
      z.object({
        serviceId: z.string().min(1),
        quantity: z.coerce.number().int().positive(),
      }),
    )
    .min(1),
});

router.post(
  "/guest/laundry-services/orders",
  requireGuestAuth,
  requireGuestBusinessUnitActive("laundry_services"),
  asyncHandler(async (req, res) => {
    const parsed = createGuestLaundryOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const order = await withTenant(req.guestAuth!.tenantId, async (tx) => {
        const reservation = await getActiveReservation(tx, req.guestAuth!.guestId);
        const guest = await tx.guest.findUniqueOrThrow({ where: { id: req.guestAuth!.guestId } });
        return createLaundryOrder(req.guestAuth!.tenantId, reservation.propertyId, {
          guestName: guest.name,
          guestId: guest.id,
          notes: parsed.data.notes,
          items: parsed.data.items,
          roomId: reservation.roomId,
        });
      });
      res.status(201).json(order);
    } catch (error) {
      if (error instanceof NoActiveStayError || error instanceof LaundryItemPropertyMismatchError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/laundry-services/orders",
  requireGuestAuth,
  requireGuestBusinessUnitActive("laundry_services"),
  asyncHandler(async (req, res) => {
    const orders = await withTenant(req.guestAuth!.tenantId, (tx) =>
      tx.laundryOrder.findMany({
        where: { guestId: req.guestAuth!.guestId },
        include: { items: { include: { service: { select: { id: true, name: true } } } } },
        orderBy: { createdAt: "desc" },
      }),
    );
    res.json(orders);
  }),
);

// ---------------------------------------------------------------------
// Housekeeping + Concierge requests — the one genuinely new model here
// (GuestServiceRequest), covering both categories.
// ---------------------------------------------------------------------

const createGuestServiceRequestSchema = z.object({
  category: z.nativeEnum(GuestServiceCategory),
  type: z.string().min(1),
  details: z.string().optional(),
});

router.post(
  "/guest/service-requests",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const parsed = createGuestServiceRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const request = await createGuestServiceRequest(req.guestAuth!.tenantId, req.guestAuth!.guestId, parsed.data);
      res.status(201).json(request);
    } catch (error) {
      if (error instanceof NoActiveStayError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/guest/service-requests",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const category =
      typeof req.query.category === "string" ? (req.query.category as GuestServiceCategory) : undefined;
    const requests = await listMyGuestServiceRequests(req.guestAuth!.tenantId, req.guestAuth!.guestId, category);
    res.json(requests);
  }),
);

// Phase 6.3 (guest-facing in-app notifications, 2026-08-31) — not gated
// to any single Business Unit (a request completion, a future booking
// reminder, anything notifyGuest ever writes with a guestId could show
// up here), same reasoning as GET /guest/business-units above. No
// requireGuestBusinessUnitActive check needed since this is purely
// reading the guest's own already-created notification rows, not
// touching any BU's operational data.
router.get(
  "/guest/notifications",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const notifications = await listMyNotifications(req.guestAuth!.tenantId, req.guestAuth!.guestId);
    res.json(notifications);
  }),
);

router.post(
  "/guest/notifications/:id/read",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    try {
      await markMyNotificationRead(req.guestAuth!.tenantId, req.guestAuth!.guestId, req.params.id);
      res.status(204).end();
    } catch (error) {
      if (error instanceof NotificationNotFoundError) {
        res.status(404).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

// The Customer Portal Engine's guest-facing counterpart to
// GET /my-business-units (staff-only, gated by the staff session) — a
// guest has their own separate session (req.guestAuth, not req.auth), so
// it needs its own route rather than reusing that one. Drives which
// Business-Unit-contributed sections (e.g. Accommodation's "Your Room")
// the portal home shows; see account.index.tsx.
//
// EPIC1 Phase 9 gap-closure — this used to call listActiveForNav with no
// propertyId at all, showing every Business Unit installed ANYWHERE in
// the tenant rather than just the guest's own branch — the one route in
// this entire file that didn't follow the getActiveReservation ->
// reservation.propertyId pattern every other route here already uses
// (see e.g. GET /guest/menu-items, GET /guest/spa/treatments). A guest
// at a branch with no Spa installed would see (and be able to click
// into) a Spa portal section that 400s the moment they use it. Uses the
// broader getRelevantReservation (not getActiveReservation) since this
// route must still render the portal home before check-in or after
// checkout, not only while physically on property.
router.get(
  "/guest/business-units",
  requireGuestAuth,
  asyncHandler(async (req, res) => {
    const units = await withTenant(req.guestAuth!.tenantId, async (tx) => {
      const reservation = await getRelevantReservation(tx, req.guestAuth!.guestId);
      return listActiveForNav(req.guestAuth!.tenantId, reservation?.propertyId);
    });
    res.json(units.map(({ routers: _routers, ...metadata }) => metadata));
  }),
);

export default router;
