import { ConferenceBookingStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidConferenceBookingTransition } from "./conferenceBookingStateMachine.js";
import { recordGenericPayment } from "../payments/paymentService.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Tax/service-charge rates come from Conference & Events' own settings
// page (dashboard.conference-events.settings.tsx) via the same generic
// BusinessUnitInstallation.settings bag every unit uses — see
// barOrderService.getBarOrderBalance's identical fix for the full
// reasoning (Restaurant gap-closure, applied here for parity).
async function applyTaxAndServiceCharge(tenantId: string, subtotal: number): Promise<number> {
  const settings = (await getConfig(tenantId, "conference_events")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxAmount = round2(subtotal * (taxRatePercent / 100));
  const serviceChargeAmount = round2(subtotal * (serviceChargePercent / 100));
  return round2(subtotal + taxAmount + serviceChargeAmount);
}

// Phase D3 — Conference & Events' own Order model: a venue booking, not
// a cart (see schema.prisma's ConferenceBooking comment). Unlike every
// other unit, price is never a catalog snapshot — ConferenceVenue has no
// price field, so quotedPrice is staff-entered at booking time.

export class VenuePropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected venue or seating configuration does not belong to property ${propertyId}`);
  }
}

export class SeatingConfigurationVenueMismatchError extends Error {
  constructor() {
    super("That seating configuration does not belong to the selected venue.");
  }
}

export class BookingNotCompletedForPaymentError extends Error {
  constructor() {
    super("Only a COMPLETED booking can be paid.");
  }
}

export function listBookings(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.conferenceBooking.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        venue: { select: { id: true, name: true } },
        seatingConfiguration: { select: { id: true, name: true } },
        guest: { select: { id: true, name: true, phone: true } },
      },
      orderBy: { startTime: "desc" },
    }),
  );
}

interface CreateConferenceBookingInput {
  venueId: string;
  seatingConfigurationId?: string;
  clientName: string;
  guestId?: string;
  staffId?: string;
  startTime: string;
  endTime: string;
  quotedPrice: number;
  notes?: string;
}

export async function createBooking(tenantId: string, propertyId: string, input: CreateConferenceBookingInput) {
  return withTenant(tenantId, async (tx) => {
    const venue = await tx.conferenceVenue.findUniqueOrThrow({ where: { id: input.venueId }, select: { propertyId: true } });
    if (venue.propertyId !== propertyId) throw new VenuePropertyMismatchError(propertyId);

    if (input.seatingConfigurationId) {
      const config = await tx.conferenceSeatingConfiguration.findUniqueOrThrow({
        where: { id: input.seatingConfigurationId },
        select: { propertyId: true, venueId: true },
      });
      if (config.propertyId !== propertyId) throw new VenuePropertyMismatchError(propertyId);
      if (config.venueId !== input.venueId) throw new SeatingConfigurationVenueMismatchError();
    }

    return tx.conferenceBooking.create({
      data: {
        tenantId,
        propertyId,
        venueId: input.venueId,
        seatingConfigurationId: input.seatingConfigurationId,
        clientName: input.clientName,
        guestId: input.guestId,
        staffId: input.staffId,
        startTime: new Date(input.startTime),
        endTime: new Date(input.endTime),
        quotedPrice: input.quotedPrice,
        notes: input.notes,
      },
      include: { venue: true, seatingConfiguration: true, guest: true },
    });
  });
}

async function transitionBooking(tenantId: string, bookingId: string, to: ConferenceBookingStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.conferenceBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    assertValidConferenceBookingTransition(booking.status, to);
    return tx.conferenceBooking.update({ where: { id: bookingId }, data: { status: to } });
  });
}

// EPIC 1 gap-closure — INQUIRY→QUOTED, carrying real quote information
// (quotedPrice is already staff-entered at creation; this is the step
// that actually sends it to the client and records when/how long it's
// valid for) rather than a bare status flip.
export async function sendQuote(
  tenantId: string,
  bookingId: string,
  input: { quotedPrice?: number; quoteValidUntil?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.conferenceBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    assertValidConferenceBookingTransition(booking.status, "QUOTED");
    return tx.conferenceBooking.update({
      where: { id: bookingId },
      data: {
        status: "QUOTED",
        quotedPrice: input.quotedPrice ?? undefined,
        quoteSentAt: new Date(),
        quoteValidUntil: input.quoteValidUntil ? new Date(input.quoteValidUntil) : undefined,
      },
    });
  });
}

export const markTentative = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "TENTATIVE", contextPropertyId);

export const confirmBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "CONFIRMED", contextPropertyId);

export const startBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "IN_PROGRESS", contextPropertyId);

export const completeBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "COMPLETED", contextPropertyId);

export const cancelBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "CANCELLED", contextPropertyId);

export async function payBooking(tenantId: string, bookingId: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.conferenceBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    if (booking.status !== "COMPLETED") throw new BookingNotCompletedForPaymentError();

    await recordGenericPayment(tenantId, {
      propertyId: booking.propertyId,
      businessUnitId: "conference_events",
      amount: await applyTaxAndServiceCharge(tenantId, Number(booking.quotedPrice)),
      method: input.method,
      referenceType: "conference_booking",
      referenceId: booking.id,
    });

    return tx.conferenceBooking.update({ where: { id: bookingId }, data: { status: "PAID" } });
  });
}
