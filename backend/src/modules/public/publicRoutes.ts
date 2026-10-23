import { Router } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { withTenant } from "../../shared/db/tenantContext.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { publicTenantMiddleware } from "../../shared/http/publicTenant.js";
import {
  completeRegistration,
  createPublicReservation,
  findAvailableRoomIds,
  NoRoomsAvailableError,
  InvalidStayDatesError,
  ModelQuoteRequiredError,
} from "../reservations/reservationService.js";
import { RoomLockError, FacilityLockError } from "../../shared/redis/roomLock.js";
import { initiateMpesaPayment, classifyReservationPaymentError } from "../payments/paymentService.js";
import {
  checkFacilityAvailability,
  createFacilityBooking,
  FacilityNotAvailableError,
} from "../facilities/facilityService.js";
import { notifyStaff } from "../notifications/notificationService.js";
import { sendEmail } from "../../shared/email/email.js";
import { listMediaAssets } from "../media/mediaService.js";
import { MediaCategory, type Guest } from "@prisma/client";
import { getFooter, getHero, listFaqs, listPolicies } from "../cms/cmsService.js";
import { toSafeGuest } from "../guests/guestService.js";
import { acceptAccommodationQuote, AccommodationQuoteChangedError, AccommodationQuoteExpiredError, AccommodationUnitUnavailableError, createPublicAccommodationQuote, listPublicAccommodationRatePlans, RatePlanNotFoundError, SettlementCurrencyUnsupportedError, UnitNotEligibleForModelError } from "../accommodation/ratePlanService.js";
import { AccommodationPricingError } from "../accommodation/accommodationPricing.js";
import { AccommodationModelUnavailableError } from "../accommodation/ratePlanService.js";
import { getReservationFolio } from "../reservations/folioService.js";

// Same reasoning as reservationRoutes.ts's own copy of this — a Guest
// relation carries real login credentials that a booking response has no
// business exposing, and this is doubly true here since these routes are
// completely unauthenticated: anyone with a reservation id could otherwise
// pull another guest's passwordHash/reset token straight off this API.
function sanitizeReservation<T extends { guest: Guest }>(reservation: T): Omit<T, "guest"> & { guest: ReturnType<typeof toSafeGuest> } {
  return { ...reservation, guest: toSafeGuest(reservation.guest) };
}

const router = Router();

// This whole router is unauthenticated by design — a guest browsing or
// booking has no session. Every write here is bounded by a tight rate
// limit per IP, on top of the room-lock + exclusion-constraint protection
// that createReservation already guarantees regardless of caller.
const browseLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 300 });
const writeLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });

router.use("/public", publicTenantMiddleware);

router.get(
  "/public/properties",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const properties = await withTenant(req.publicTenantId!, (tx) =>
      tx.property.findMany({ orderBy: { createdAt: "asc" } }),
    );
    res.json(properties);
  }),
);

router.get(
  "/public/room-types",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const roomTypes = await withTenant(req.publicTenantId!, (tx) =>
      tx.roomType.findMany({ where: propertyId ? { propertyId } : undefined, orderBy: { basePrice: "asc" } }),
    );
    res.json(roomTypes);
  }),
);

const availabilitySchema = z.object({
  roomTypeId: z.string(),
  checkIn: z.coerce.date(),
  checkOut: z.coerce.date(),
});

router.get(
  "/public/availability",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const parsed = availabilitySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      // INV-04 — answered from the same ledger the booking constraint
      // enforces (see reservationService.findAvailableRoomIds).
      const availableRoomIds = await findAvailableRoomIds(
        req.publicTenantId!,
        parsed.data.roomTypeId,
        parsed.data.checkIn,
        parsed.data.checkOut,
      );
      res.json({ available: availableRoomIds.length > 0, roomsAvailable: availableRoomIds.length });
    } catch (error) {
      if (error instanceof InvalidStayDatesError) {
        res.status(400).json({ error: error.message, code: "INVALID_DATE_RANGE" });
        return;
      }
      throw error;
    }
  }),
);

router.get("/public/accommodation/rate-plans", browseLimiter, asyncHandler(async (req, res) => {
  const parsed = z.object({ propertyId: z.string().min(1), roomTypeId: z.string().min(1), checkIn: z.coerce.date(), checkOut: z.coerce.date() }).safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await listPublicAccommodationRatePlans({ tenantId: req.publicTenantId!, ...parsed.data }));
}));

router.post("/public/accommodation/quotes", writeLimiter, asyncHandler(async (req, res) => {
  const parsed = z.object({ propertyId: z.string().min(1), roomTypeId: z.string().min(1), ratePlanId: z.string().min(1), checkIn: z.coerce.date(), checkOut: z.coerce.date(), discountCode: z.string().trim().max(32).optional(), feeCodes: z.array(z.string().max(32)).max(20).optional() }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  try {
    const { roomId: _roomId, ...quote } = await createPublicAccommodationQuote({ tenantId: req.publicTenantId!, ...parsed.data });
    res.status(201).json(quote);
  } catch (error) {
    if (error instanceof RatePlanNotFoundError) { res.status(404).json({ error: error.message }); return; }
    if (error instanceof AccommodationUnitUnavailableError || error instanceof UnitNotEligibleForModelError || error instanceof AccommodationModelUnavailableError) { res.status(409).json({ error: error.message, code: "MODEL_NOT_AVAILABLE" }); return; }
    if (error instanceof AccommodationPricingError) { res.status(400).json({ error: error.message, code: error.code, details: error.details }); return; }
    throw error;
  }
}));

router.post("/public/accommodation/quotes/:id/confirm", writeLimiter, asyncHandler(async (req, res) => {
  const parsed = z.object({ propertyId: z.string().min(1), guest: z.object({ name: z.string().min(1), email: z.string().email(), phone: z.string().optional() }) }).safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  try {
      const result = await acceptAccommodationQuote({ tenantId: req.publicTenantId!, propertyId: parsed.data.propertyId, quoteId: req.params.id, guest: parsed.data.guest });
      res.status(result.created ? 201 : 200).json(sanitizeReservation(result.reservation as typeof result.reservation & { guest: Guest }));
  } catch (error) {
    if (error instanceof RatePlanNotFoundError) { res.status(404).json({ error: error.message }); return; }
    if (error instanceof AccommodationQuoteExpiredError || error instanceof AccommodationQuoteChangedError || error instanceof AccommodationUnitUnavailableError || error instanceof UnitNotEligibleForModelError || error instanceof AccommodationModelUnavailableError || error instanceof SettlementCurrencyUnsupportedError) { res.status(409).json({ error: error.message, code: error instanceof AccommodationQuoteExpiredError ? "QUOTE_EXPIRED" : "BOOKING_NOT_CONFIRMED" }); return; }
    throw error;
  }
}));

const createPublicReservationSchema = z.object({
  propertyId: z.string(),
  roomTypeId: z.string(),
  guest: z.object({
    name: z.string().min(1),
    phone: z.string().min(1).optional(),
    // Required, not optional — see the same field on the staff-facing
    // createReservationSchema in reservationRoutes.ts for why.
    email: z.string().email(),
  }),
  checkIn: z.coerce.date(),
  checkOut: z.coerce.date(),
});

router.post(
  "/public/reservations",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const parsed = createPublicReservationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const reservation = await createPublicReservation({
        tenantId: req.publicTenantId!,
        ...parsed.data,
      });
      res.status(201).json(sanitizeReservation(reservation));
    } catch (error) {
      if (error instanceof ModelQuoteRequiredError) {
        res.status(409).json({ error: "This accommodation model requires a model-specific quote. Please contact the property to complete this booking.", code: "MODEL_QUOTE_REQUIRED" });
        return;
      }
      // INV-03 — invalid ranges are a 400 here too (never a 500 or a
      // zero-night booking).
      if (error instanceof InvalidStayDatesError) {
        res.status(400).json({ error: error.message, code: "INVALID_DATE_RANGE" });
        return;
      }
      if (error instanceof NoRoomsAvailableError || error instanceof RoomLockError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/public/reservations/:id",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const reservation = await withTenant(req.publicTenantId!, (tx) =>
      tx.reservation.findUnique({
        where: { id: req.params.id },
        include: { guest: true, room: { include: { roomType: true } }, property: true },
      }),
    );
    if (!reservation) {
      res.status(404).json({ error: "Reservation not found" });
      return;
    }
    const folio = await getReservationFolio(req.publicTenantId!, reservation.id);
    res.json({ ...sanitizeReservation(reservation), folio: { totalCharges: folio.totalCharges, totalPaid: folio.totalPaid, outstanding: folio.outstanding } });
  }),
);

// ID number is optional here too, same reasoning as the staff-facing
// registrationSchema in reservationRoutes.ts — a guest with no ID
// shouldn't be blocked from completing pre-arrival registration.
const publicRegistrationSchema = z
  .object({
    idType: z.enum(["NATIONAL_ID", "PASSPORT", "DRIVING_LICENSE", "OTHER"]).optional(),
    idNumber: z.string().min(1).optional(),
  })
  .refine((v) => !v.idNumber || v.idType, { message: "Select an ID type to go with the ID number.", path: ["idType"] });

// The pre-arrival part of digital check-in: a guest fills this in themselves
// on their own confirmation page, before ever physically arriving — so
// front desk's actual check-in becomes a real one-click "express" action
// for anyone who already did this, instead of asking the same questions
// again at the desk. withTenant() (inside completeRegistration) already
// confirms this reservation actually belongs to the resolved tenant, so a
// guest can't touch another tenant's reservation by guessing an ID.
router.patch(
  "/public/reservations/:id/registration",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const parsed = publicRegistrationSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const reservation = await completeRegistration(req.publicTenantId!, req.params.id, parsed.data);
      res.json(reservation);
    } catch {
      res.status(404).json({ error: "Reservation not found" });
    }
  }),
);

const publicMpesaSchema = z.object({
  phoneNumber: z.string().regex(/^254\d{9}$/, "Phone number must be in format 2547XXXXXXXX"),
  amount: z.coerce.number().positive(),
});

router.post(
  "/public/reservations/:id/pay/mpesa",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const parsed = publicMpesaSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const payment = await initiateMpesaPayment({
        tenantId: req.publicTenantId!,
        reservationId: req.params.id,
        phoneNumber: parsed.data.phoneNumber,
        amount: parsed.data.amount,
        // WP-8B — unauthenticated booking site: audited as PUBLIC, no person.
        initiatedBy: { type: "PUBLIC", label: "public_booking_site" },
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

const publicCardSchema = z.object({ amount: z.coerce.number().positive() });

// CARD counterpart of the M-Pesa route above — see the guest portal's own
// /guest/reservations/:id/pay/card for why: Razzo Pay's M-Pesa integration
// is currently a debug stub on their side (no live Daraja credentials
// configured server-side by them), so it never sends a real STK push;
// CARD reaches their real, live Pesapal integration instead.
router.post(
  "/public/reservations/:id/pay/card",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const parsed = publicCardSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const payment = await initiateMpesaPayment({
        tenantId: req.publicTenantId!,
        reservationId: req.params.id,
        amount: parsed.data.amount,
        method: "CARD",
        initiatedBy: { type: "PUBLIC", label: "public_booking_site" },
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

// Only facilities of a type the tenant actually has enabled ever surface
// here — a facility created before its type was disabled again (or one
// left over from a downgraded plan) doesn't leak through to guests just
// because the row itself still exists.
router.get(
  "/public/facilities",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const facilities = await withTenant(req.publicTenantId!, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: req.publicTenantId! } });
      return tx.facility.findMany({
        where: { type: { in: tenant.enabledFacilityTypes }, ...(propertyId ? { propertyId } : {}) },
        orderBy: { createdAt: "asc" },
      });
    });
    res.json(facilities);
  }),
);

const facilityAvailabilitySchema = z.object({
  facilityId: z.string(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
});

router.get(
  "/public/facilities/availability",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const parsed = facilityAvailabilitySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const available = await checkFacilityAvailability(
      req.publicTenantId!,
      parsed.data.facilityId,
      parsed.data.startsAt,
      parsed.data.endsAt,
    );
    res.json({ available });
  }),
);

const createPublicFacilityBookingSchema = z.object({
  facilityId: z.string(),
  guest: z.object({
    name: z.string().min(1),
    phone: z.string().min(1).optional(),
    email: z.string().email().optional(),
  }),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
});

router.post(
  "/public/facility-bookings",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const parsed = createPublicFacilityBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    try {
      const booking = await createFacilityBooking({
        tenantId: req.publicTenantId!,
        facilityId: parsed.data.facilityId,
        guest: parsed.data.guest,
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

const contactSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().optional(),
  phone: z.string().min(1).optional(),
  message: z.string().min(1).max(2000),
});

// A guest enquiry from the "Contact" page — routed into the same staff
// notification feed every other real event uses (reservation created,
// payment completed, etc.), surfaced in the Front Desk/GM guest-requests
// queue alongside every other guest-initiated ask (see
// guestRequestsService.ts's "ENQUIRY" source), and emailed to the
// organization's own contact address so it doesn't rely on someone
// happening to check the in-app notification feed.
router.post(
  "/public/contact",
  writeLimiter,
  asyncHandler(async (req, res) => {
    const parsed = contactSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const { name, email, phone, message } = parsed.data;
    const contactLine = [email, phone].filter(Boolean).join(" · ") || "no contact details given";
    const tenantId = req.publicTenantId!;

    await notifyStaff(tenantId, {
      type: "guest.enquiry",
      title: `New enquiry from ${name}`,
      body: `${message}\n\nFrom: ${name} (${contactLine})`,
    });

    const tenant = await withTenant(tenantId, (tx) => tx.tenant.findUnique({ where: { id: tenantId }, select: { email: true, name: true } }));
    if (tenant?.email) {
      const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      await sendEmail({
        to: tenant.email,
        subject: `New enquiry from ${esc(name)}`,
        html: `<p>A new enquiry came in through ${esc(tenant.name)}'s website.</p>
          <p><strong>From:</strong> ${esc(name)} (${esc(contactLine)})</p>
          <p><strong>Message:</strong></p>
          <p>${esc(message).replace(/\n/g, "<br>")}</p>`,
      });
    }

    res.status(201).json({ ok: true });
  }),
);

// Photos are meant to be seen by anyone browsing the guest site — no
// auth here, same tenant-resolution-by-domain as everything else in
// this router.
router.get(
  "/public/media",
  browseLimiter,
  asyncHandler(async (req, res) => {
    const category = typeof req.query.category === "string" ? (req.query.category as MediaCategory) : undefined;
    const linkedToId = typeof req.query.linkedToId === "string" ? req.query.linkedToId : undefined;
    // WP-3 — listMediaAssets now takes a caller's branch scope, but a
    // public guest-site visitor has no staff branch identity to scope
    // to at all (they're not "in" any one property the way a logged-in
    // employee is) — the pre-existing, correct behavior here is full
    // tenant-wide visibility, the same as an unrestricted staff actor
    // with no property filter selected. This is not a gap WP-3 needed
    // to close: the security invariant is staff branch isolation, and
    // there is no staff identity on this unauthenticated route at all.
    const assets = await listMediaAssets(req.publicTenantId!, { category, linkedToId }, undefined, true);
    res.json(assets);
  }),
);

router.get(
  "/public/cms/hero",
  browseLimiter,
  asyncHandler(async (req, res) => {
    res.json(await getHero(req.publicTenantId!));
  }),
);

router.get(
  "/public/cms/policies",
  browseLimiter,
  asyncHandler(async (req, res) => {
    res.json(await listPolicies(req.publicTenantId!));
  }),
);

router.get(
  "/public/cms/faq",
  browseLimiter,
  asyncHandler(async (req, res) => {
    res.json(await listFaqs(req.publicTenantId!));
  }),
);

router.get(
  "/public/cms/footer",
  browseLimiter,
  asyncHandler(async (req, res) => {
    res.json(await getFooter(req.publicTenantId!));
  }),
);

export default router;
