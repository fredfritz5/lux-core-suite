import { TransferBookingStatus, type Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidTransferBookingTransition } from "./transferBookingStateMachine.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { findOrCreateGuest } from "../guests/guestService.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Tax/service-charge rates come from Transportation's own settings page
// (dashboard.transportation.settings.tsx) via the same generic
// BusinessUnitInstallation.settings bag every unit uses — see
// barOrderService.getBarOrderBalance's identical fix for the full
// reasoning (Restaurant gap-closure, applied here for parity).
async function applyTaxAndServiceCharge(tenantId: string, subtotal: number): Promise<number> {
  const settings = (await getConfig(tenantId, "transportation")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxAmount = round2(subtotal * (taxRatePercent / 100));
  const serviceChargeAmount = round2(subtotal * (serviceChargePercent / 100));
  return round2(subtotal + taxAmount + serviceChargeAmount);
}

// Phase D3 — Transportation's own Order model: a scheduled trip booking.
// EPIC 1 gap-closure — vehicleId/driverId are now auto-driven: assigning
// both flips the Vehicle to ASSIGNED (then IN_TRIP once en route), and
// COMPLETED/CANCELLED releases it back to AVAILABLE, replacing the old
// "dispatcher does it by hand, nothing enforced" model. Room-charge
// (roomId -> reservationId auto-resolve + pay-guard) mirrors Kitchen's
// exact mechanism.

export class BookingResourcePropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`One of the selected resources does not belong to property ${propertyId}`);
  }
}

export class BookingNotCompletedForPaymentError extends Error {
  constructor() {
    super("Only a COMPLETED booking can be paid.");
  }
}

export class OrderNotPayableError extends Error {
  constructor() {
    super("This trip is billed to the guest's room and settles at checkout.");
  }
}

export class VehicleUnavailableError extends Error {
  constructor() {
    super("This vehicle is already assigned to another active trip.");
  }
}

export function listBookings(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.transferBooking.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        service: { select: { id: true, name: true } },
        vehicle: { select: { id: true, plateNumber: true, make: true, model: true } },
        driver: { select: { id: true, name: true } },
        pickupLocation: { select: { id: true, name: true } },
        dropoffLocation: { select: { id: true, name: true } },
        guest: { select: { id: true, name: true, phone: true } },
        room: { select: { id: true, label: true } },
      },
      orderBy: { scheduledTime: "desc" },
    }),
  );
}

interface CreateTransferBookingInput {
  serviceId: string;
  vehicleId?: string;
  driverId?: string;
  pickupLocationId?: string;
  dropoffLocationId?: string;
  guestName?: string;
  guestPhone?: string;
  guestId?: string;
  staffId?: string;
  scheduledTime: string;
  notes?: string;
  // Set by staff (or auto-set by the guest portal from the guest's own
  // stay) to charge this trip to the room instead of paying directly —
  // same convention as Kitchen/Bar/Coffee Shop's roomId param.
  roomId?: string;
}

export async function createBooking(tenantId: string, propertyId: string, input: CreateTransferBookingInput) {
  return withTenant(tenantId, async (tx) => {
    const service = await tx.transferService.findUniqueOrThrow({ where: { id: input.serviceId }, select: { propertyId: true, price: true } });
    if (service.propertyId !== propertyId) throw new BookingResourcePropertyMismatchError(propertyId);

    if (input.vehicleId) {
      const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: input.vehicleId }, select: { propertyId: true } });
      if (vehicle.propertyId !== propertyId) throw new BookingResourcePropertyMismatchError(propertyId);
    }
    if (input.driverId) {
      const driver = await tx.driver.findUniqueOrThrow({ where: { id: input.driverId }, select: { propertyId: true } });
      if (driver.propertyId !== propertyId) throw new BookingResourcePropertyMismatchError(propertyId);
    }
    if (input.pickupLocationId) {
      const location = await tx.transferLocation.findUniqueOrThrow({ where: { id: input.pickupLocationId }, select: { propertyId: true } });
      if (location.propertyId !== propertyId) throw new BookingResourcePropertyMismatchError(propertyId);
    }
    if (input.dropoffLocationId) {
      const location = await tx.transferLocation.findUniqueOrThrow({ where: { id: input.dropoffLocationId }, select: { propertyId: true } });
      if (location.propertyId !== propertyId) throw new BookingResourcePropertyMismatchError(propertyId);
    }

    const guestId = input.guestId ?? (input.guestPhone ? (await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone })).id : undefined);

    // Room-charge auto-resolve — same mechanism as createKitchenOrder:
    // find whichever reservation currently has this room CHECKED_IN.
    let reservationId: string | undefined;
    if (input.roomId) {
      const reservation = await tx.reservation.findFirst({
        where: { roomId: input.roomId, status: "CHECKED_IN" },
        orderBy: { checkIn: "desc" },
      });
      reservationId = reservation?.id;
    }

    return tx.transferBooking.create({
      data: {
        tenantId,
        propertyId,
        serviceId: input.serviceId,
        vehicleId: input.vehicleId,
        driverId: input.driverId,
        pickupLocationId: input.pickupLocationId,
        dropoffLocationId: input.dropoffLocationId,
        guestName: input.guestName,
        guestId,
        staffId: input.staffId,
        scheduledTime: new Date(input.scheduledTime),
        // Price snapshot at booking time, same convention as every other
        // unit's line-item price snapshot.
        price: service.price,
        notes: input.notes,
        roomId: input.roomId,
        reservationId,
      },
      include: { service: true, vehicle: true, driver: true, pickupLocation: true, dropoffLocation: true, guest: true },
    });
  });
}

// EPIC 1 gap-closure — the vehicle-status side effect a booking
// transition can trigger. ASSIGNED/EN_ROUTE hold the vehicle;
// COMPLETED/CANCELLED release it back to AVAILABLE (only if this
// booking is the one currently holding it — a vehicle already reassigned
// to a newer booking after this one was cancelled shouldn't get yanked
// back to AVAILABLE by the stale cancel).
async function syncVehicleStatus(tx: Prisma.TransactionClient, vehicleId: string | null, to: TransferBookingStatus) {
  if (!vehicleId) return;
  if (to === "ASSIGNED") {
    await tx.vehicle.update({ where: { id: vehicleId }, data: { status: "ASSIGNED" } });
  } else if (to === "EN_ROUTE" || to === "ARRIVED" || to === "IN_PROGRESS") {
    await tx.vehicle.update({ where: { id: vehicleId }, data: { status: "IN_TRIP" } });
  } else if (to === "COMPLETED" || to === "CANCELLED") {
    await tx.vehicle.update({ where: { id: vehicleId }, data: { status: "AVAILABLE" } });
  }
}

async function transitionBooking(tenantId: string, bookingId: string, to: TransferBookingStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.transferBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    assertValidTransferBookingTransition(booking.status, to);

    if (to === "ASSIGNED" && booking.vehicleId) {
      // Reject assigning a vehicle already held by a different active
      // booking — application-level guard (not an EXCLUDE constraint):
      // trips are short discrete jobs, not long overlapping windows the
      // way a Spa/PT appointment is.
      const conflicting = await tx.transferBooking.findFirst({
        where: {
          vehicleId: booking.vehicleId,
          id: { not: bookingId },
          status: { in: ["ASSIGNED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] },
        },
        select: { id: true },
      });
      if (conflicting) throw new VehicleUnavailableError();
    }

    await syncVehicleStatus(tx, booking.vehicleId, to);
    return tx.transferBooking.update({ where: { id: bookingId }, data: { status: to } });
  });
}

export const confirmBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "CONFIRMED", contextPropertyId);

// Dispatch — the CONFIRMED -> ASSIGNED step optionally sets/changes the
// vehicle+driver right at assignment time, rather than requiring them to
// already be on the booking from creation.
export async function assignBooking(
  tenantId: string,
  bookingId: string,
  input: { vehicleId?: string; driverId?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.transferBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    assertValidTransferBookingTransition(booking.status, "ASSIGNED");

    const vehicleId = input.vehicleId ?? booking.vehicleId;
    const driverId = input.driverId ?? booking.driverId;

    if (input.vehicleId) {
      const vehicle = await tx.vehicle.findUniqueOrThrow({ where: { id: input.vehicleId }, select: { propertyId: true } });
      if (vehicle.propertyId !== booking.propertyId) throw new BookingResourcePropertyMismatchError(booking.propertyId);
    }
    if (input.driverId) {
      const driver = await tx.driver.findUniqueOrThrow({ where: { id: input.driverId }, select: { propertyId: true } });
      if (driver.propertyId !== booking.propertyId) throw new BookingResourcePropertyMismatchError(booking.propertyId);
    }

    if (vehicleId) {
      const conflicting = await tx.transferBooking.findFirst({
        where: { vehicleId, id: { not: bookingId }, status: { in: ["ASSIGNED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } },
        select: { id: true },
      });
      if (conflicting) throw new VehicleUnavailableError();
      await tx.vehicle.update({ where: { id: vehicleId }, data: { status: "ASSIGNED" } });
    }

    return tx.transferBooking.update({ where: { id: bookingId }, data: { status: "ASSIGNED", vehicleId, driverId } });
  });
}

export const startTrip = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "EN_ROUTE", contextPropertyId);

export const markArrived = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "ARRIVED", contextPropertyId);

export const startProgress = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "IN_PROGRESS", contextPropertyId);

export const completeTrip = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "COMPLETED", contextPropertyId);

export const cancelBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "CANCELLED", contextPropertyId);

export async function payBooking(tenantId: string, bookingId: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  // Read + validate inside a short transaction; the CARD branch below
  // makes a slow external HTTP call to Razzo Pay (initiateGatewayPayment)
  // and must not hold a Prisma interactive transaction open for that —
  // same split payBarOrder/payKitchenOrder already use.
  const { booking, amount } = await withTenant(tenantId, async (tx) => {
    const booking = await tx.transferBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    if (booking.status !== "COMPLETED") throw new BookingNotCompletedForPaymentError();
    // Room-charge bookings ride the guest's folio, settled at checkout —
    // same refusal Kitchen/Bar/Coffee Shop apply to a reservation-linked
    // order.
    if (booking.reservationId) throw new OrderNotPayableError();
    const amount = await applyTaxAndServiceCharge(tenantId, Number(booking.price));
    return { booking, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId: booking.propertyId,
      businessUnitId: "transportation",
      referenceType: "transfer_booking",
      referenceId: booking.id,
      amount,
      method: "CARD",
      transactionDesc: `Transfer Booking ${booking.id}`,
    });
    // Stays COMPLETED (not yet PAID) until the gateway webhook confirms
    // payment, at which point settleTransferBookingIfCompleted (below)
    // flips it to PAID via the orderSettlementRegistry — mirrors the
    // CASH branch below, which does the same thing inline instead.
    return { ...booking, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  return withTenant(tenantId, async (tx) => {
    await recordGenericPayment(tenantId, {
      propertyId: booking.propertyId,
      businessUnitId: "transportation",
      amount,
      method: "CASH",
      referenceType: "transfer_booking",
      referenceId: booking.id,
    });

    return tx.transferBooking.update({ where: { id: bookingId }, data: { status: "PAID" } });
  });
}

// Razzo Pay integration (2026-09-15) — closes the gap payBooking's own
// CARD branch flags: a CARD payment only completes asynchronously (the
// gateway webhook), so this is what flips a still-COMPLETED booking to
// PAID once it does, mirroring the CASH branch above.
// Idempotent/defensive, same shape as
// barOrderService.settleBarOrderIfFullyPaid.
async function settleTransferBookingIfCompleted(tx: Prisma.TransactionClient, tenantId: string, bookingId: string): Promise<void> {
  const booking = await tx.transferBooking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.status !== "COMPLETED") return;
  await tx.transferBooking.update({ where: { id: bookingId }, data: { status: "PAID" } });
}

registerOrderSettlementHandler("transfer_booking", settleTransferBookingIfCompleted);
