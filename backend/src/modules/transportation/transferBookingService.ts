import { TransferBookingStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidTransferBookingTransition } from "./transferBookingStateMachine.js";
import { recordGenericPayment } from "../payments/paymentService.js";

// Phase D3 — Transportation's own Order model: a scheduled trip booking
// (see schema.prisma's TransferBooking comment). Deliberately does not
// touch Vehicle.status — see that comment for why this stays a manual
// dispatcher action this phase.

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
  staffId?: string;
  scheduledTime: string;
  notes?: string;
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
        staffId: input.staffId,
        scheduledTime: new Date(input.scheduledTime),
        // Price snapshot at booking time, same convention as every other
        // unit's line-item price snapshot.
        price: service.price,
        notes: input.notes,
      },
      include: { service: true, vehicle: true, driver: true, pickupLocation: true, dropoffLocation: true },
    });
  });
}

async function transitionBooking(tenantId: string, bookingId: string, to: TransferBookingStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.transferBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    assertValidTransferBookingTransition(booking.status, to);
    return tx.transferBooking.update({ where: { id: bookingId }, data: { status: to } });
  });
}

export const confirmBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "CONFIRMED", contextPropertyId);

export const startTrip = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "EN_ROUTE", contextPropertyId);

export const completeTrip = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "COMPLETED", contextPropertyId);

export const cancelBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "CANCELLED", contextPropertyId);

export async function payBooking(tenantId: string, bookingId: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.transferBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    if (booking.status !== "COMPLETED") throw new BookingNotCompletedForPaymentError();

    await recordGenericPayment(tenantId, {
      propertyId: booking.propertyId,
      businessUnitId: "transportation",
      amount: Number(booking.price),
      method: input.method,
      referenceType: "transfer_booking",
      referenceId: booking.id,
    });

    return tx.transferBooking.update({ where: { id: bookingId }, data: { status: "PAID" } });
  });
}
