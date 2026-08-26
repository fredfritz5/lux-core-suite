import { PoolBookingStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidPoolBookingTransition } from "./poolBookingStateMachine.js";
import { recordGenericPayment } from "../payments/paymentService.js";

// Phase D3 — Pool & Recreation's own Order model: a flat cart of
// activity slots and/or cabana rentals, closer to Bar/Coffee Shop's
// shape than Spa's single appointment (see schema.prisma's PoolBooking
// comment for why loungers/equipment are out of this first slice).

export class ItemPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`One of the selected activities or cabanas does not belong to property ${propertyId}`);
  }
}

export class InvalidBookingItemError extends Error {}

export class BookingNotCompletedForPaymentError extends Error {
  constructor() {
    super("Only a COMPLETED booking can be paid.");
  }
}

export function listBookings(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.poolBooking.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        items: {
          include: {
            activity: { select: { id: true, name: true } },
            cabana: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreatePoolBookingInput {
  guestName?: string;
  staffId?: string;
  notes?: string;
  items: { kind: "ACTIVITY" | "CABANA"; activityId?: string; cabanaId?: string; quantity: number }[];
}

export async function createBooking(tenantId: string, propertyId: string, input: CreatePoolBookingInput) {
  return withTenant(tenantId, async (tx) => {
    const itemsData = await Promise.all(
      input.items.map(async (item) => {
        if (item.kind === "ACTIVITY") {
          if (!item.activityId) throw new InvalidBookingItemError("An ACTIVITY item requires activityId.");
          const activity = await tx.poolActivity.findUniqueOrThrow({ where: { id: item.activityId }, select: { propertyId: true, price: true } });
          if (activity.propertyId !== propertyId) throw new ItemPropertyMismatchError(propertyId);
          return { tenantId, kind: item.kind, activityId: item.activityId, quantity: item.quantity, unitPrice: activity.price };
        }
        if (!item.cabanaId) throw new InvalidBookingItemError("A CABANA item requires cabanaId.");
        const cabana = await tx.poolCabana.findUniqueOrThrow({ where: { id: item.cabanaId }, select: { propertyId: true, price: true } });
        if (cabana.propertyId !== propertyId) throw new ItemPropertyMismatchError(propertyId);
        return { tenantId, kind: item.kind, cabanaId: item.cabanaId, quantity: item.quantity, unitPrice: cabana.price };
      }),
    );

    return tx.poolBooking.create({
      data: {
        tenantId,
        propertyId,
        guestName: input.guestName,
        staffId: input.staffId,
        notes: input.notes,
        items: { create: itemsData },
      },
      include: { items: { include: { activity: true, cabana: true } } },
    });
  });
}

async function transitionBooking(tenantId: string, bookingId: string, to: PoolBookingStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.poolBooking.findUniqueOrThrow({ where: { id: bookingId } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    assertValidPoolBookingTransition(booking.status, to);
    return tx.poolBooking.update({ where: { id: bookingId }, data: { status: to } });
  });
}

export const completeBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "COMPLETED", contextPropertyId);

export const cancelBooking = (tenantId: string, bookingId: string, contextPropertyId?: string) =>
  transitionBooking(tenantId, bookingId, "CANCELLED", contextPropertyId);

export async function payBooking(tenantId: string, bookingId: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.poolBooking.findUniqueOrThrow({ where: { id: bookingId }, include: { items: true } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    if (booking.status !== "COMPLETED") throw new BookingNotCompletedForPaymentError();

    const amount = booking.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);

    await recordGenericPayment(tenantId, {
      propertyId: booking.propertyId,
      businessUnitId: "pool_recreation",
      amount,
      method: input.method,
      referenceType: "pool_booking",
      referenceId: booking.id,
    });

    return tx.poolBooking.update({ where: { id: bookingId }, data: { status: "PAID" } });
  });
}
