import { PoolBookingStatus, type Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidPoolBookingTransition } from "./poolBookingStateMachine.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Tax/service-charge rates come from Pool & Recreation's own settings
// page (dashboard.pool-recreation.settings.tsx) via the same generic
// BusinessUnitInstallation.settings bag every unit uses — see
// barOrderService.getBarOrderBalance's identical fix for the full
// reasoning (Restaurant gap-closure, applied here for parity).
async function applyTaxAndServiceCharge(tenantId: string, subtotal: number): Promise<number> {
  const settings = (await getConfig(tenantId, "pool_recreation")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxAmount = round2(subtotal * (taxRatePercent / 100));
  const serviceChargeAmount = round2(subtotal * (serviceChargePercent / 100));
  return round2(subtotal + taxAmount + serviceChargeAmount);
}

// Phase D3 — Pool & Recreation's own Order model: a flat cart of
// activity slots, cabana rentals, and (EPIC 1 gap-closure) equipment
// rentals, closer to Bar/Coffee Shop's shape than Spa's single
// appointment.

export class ItemPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`One of the selected activities, cabanas, or equipment does not belong to property ${propertyId}`);
  }
}

export class InvalidBookingItemError extends Error {}

export class ActivityFullError extends Error {
  constructor() {
    super("This activity session is fully booked for that time.");
  }
}

export class BookingNotCompletedForPaymentError extends Error {
  constructor() {
    super("Only a COMPLETED booking can be paid.");
  }
}

export class RoomPropertyMismatchError extends Error {
  constructor(roomId: string, propertyId: string) {
    super(`Room ${roomId} does not belong to property ${propertyId}`);
  }
}

// EPIC1 Phase 7 gap-closure — same refusal Bar/Coffee Shop/Laundry/
// Transportation apply to a reservation-linked order: a room-charged
// booking rides the guest's folio, settled at checkout, not paid here
// directly.
export class BookingNotPayableError extends Error {
  constructor() {
    super("This booking is billed to the guest's room and settles at checkout.");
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
            equipmentItem: { select: { id: true, name: true } },
          },
        },
        guest: { select: { id: true, name: true, phone: true } },
        room: { select: { id: true, label: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreatePoolBookingItemInput {
  kind: "ACTIVITY" | "CABANA" | "EQUIPMENT";
  activityId?: string;
  cabanaId?: string;
  equipmentItemId?: string;
  quantity: number;
  scheduledTime?: string;
}

interface CreatePoolBookingInput {
  guestName?: string;
  guestId?: string;
  staffId?: string;
  notes?: string;
  items: CreatePoolBookingItemInput[];
  // EPIC1 Phase 7 gap-closure — bill this booking to a hotel guest's
  // room, mirroring createBarOrder's roomId param exactly.
  roomId?: string;
}

export async function createBooking(tenantId: string, propertyId: string, input: CreatePoolBookingInput) {
  return withTenant(tenantId, async (tx) => {
    if (input.roomId) {
      const room = await tx.room.findUniqueOrThrow({ where: { id: input.roomId }, select: { propertyId: true } });
      if (room.propertyId !== propertyId) throw new RoomPropertyMismatchError(input.roomId, propertyId);
    }
    const currentStay = input.roomId
      ? await tx.reservation.findFirst({ where: { roomId: input.roomId, status: "CHECKED_IN" }, orderBy: { checkIn: "desc" } })
      : null;

    const itemsData = await Promise.all(
      input.items.map(async (item) => {
        if (item.kind === "ACTIVITY") {
          if (!item.activityId) throw new InvalidBookingItemError("An ACTIVITY item requires activityId.");
          const activity = await tx.poolActivity.findUniqueOrThrow({
            where: { id: item.activityId },
            select: { propertyId: true, price: true, capacity: true, durationMinutes: true },
          });
          if (activity.propertyId !== propertyId) throw new ItemPropertyMismatchError(propertyId);

          let scheduledTime: Date | undefined;
          let endsAt: Date | undefined;
          if (item.scheduledTime) {
            scheduledTime = new Date(item.scheduledTime);
            endsAt = new Date(scheduledTime.getTime() + (activity.durationMinutes ?? 60) * 60000);

            // Capacity check inside the same transaction — application-
            // level (not a DB EXCLUDE constraint): a capacity-N resource
            // doesn't fit the 1-resource EXCLUDE pattern Spa/Gym-PT use.
            if (activity.capacity != null) {
              const overlapping = await tx.poolBookingItem.findMany({
                where: {
                  activityId: item.activityId,
                  kind: "ACTIVITY",
                  scheduledTime: { not: null },
                  booking: { status: { not: "CANCELLED" } },
                  AND: [{ scheduledTime: { lt: endsAt } }, { endsAt: { gt: scheduledTime } }],
                },
                select: { quantity: true },
              });
              const bookedCount = overlapping.reduce((sum, i) => sum + i.quantity, 0);
              if (bookedCount + item.quantity > activity.capacity) throw new ActivityFullError();
            }
          }

          return {
            tenantId,
            kind: item.kind,
            activityId: item.activityId,
            quantity: item.quantity,
            unitPrice: activity.price,
            scheduledTime,
            endsAt,
          };
        }
        if (item.kind === "CABANA") {
          if (!item.cabanaId) throw new InvalidBookingItemError("A CABANA item requires cabanaId.");
          const cabana = await tx.poolCabana.findUniqueOrThrow({ where: { id: item.cabanaId }, select: { propertyId: true, price: true } });
          if (cabana.propertyId !== propertyId) throw new ItemPropertyMismatchError(propertyId);
          return { tenantId, kind: item.kind, cabanaId: item.cabanaId, quantity: item.quantity, unitPrice: cabana.price };
        }
        if (!item.equipmentItemId) throw new InvalidBookingItemError("An EQUIPMENT item requires equipmentItemId.");
        const equipment = await tx.poolEquipmentItem.findUniqueOrThrow({ where: { id: item.equipmentItemId }, select: { propertyId: true, rentalPrice: true } });
        if (equipment.propertyId !== propertyId) throw new ItemPropertyMismatchError(propertyId);
        return { tenantId, kind: item.kind, equipmentItemId: item.equipmentItemId, quantity: item.quantity, unitPrice: equipment.rentalPrice };
      }),
    );

    return tx.poolBooking.create({
      data: {
        tenantId,
        propertyId,
        guestName: input.guestName,
        guestId: input.guestId,
        staffId: input.staffId,
        notes: input.notes,
        roomId: input.roomId,
        reservationId: currentStay?.id,
        items: { create: itemsData },
      },
      include: { items: { include: { activity: true, cabana: true, equipmentItem: true } }, guest: true },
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

function computeBookingAmount(items: { unitPrice: Prisma.Decimal; quantity: number }[]): number {
  return items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
}

export async function payBooking(tenantId: string, bookingId: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  // Read + validate inside a short transaction; the CARD branch below
  // makes a slow external HTTP call to Razzo Pay (initiateGatewayPayment)
  // and must not hold a Prisma interactive transaction open for that —
  // same split payBarOrder/payKitchenOrder already use.
  const { booking, amount } = await withTenant(tenantId, async (tx) => {
    const booking = await tx.poolBooking.findUniqueOrThrow({ where: { id: bookingId }, include: { items: true } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    if (booking.status !== "COMPLETED") throw new BookingNotCompletedForPaymentError();
    if (booking.reservationId) throw new BookingNotPayableError();
    const amount = await applyTaxAndServiceCharge(tenantId, computeBookingAmount(booking.items));
    return { booking, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId: booking.propertyId,
      businessUnitId: "pool_recreation",
      referenceType: "pool_booking",
      referenceId: booking.id,
      amount,
      method: "CARD",
      transactionDesc: "Pool & Recreation booking",
    });
    // Stays COMPLETED (unpaid) until the gateway webhook arrives —
    // settlePoolBookingIfPaid flips it to PAID there, via the registry,
    // exactly like the CASH branch below flips it inline.
    return { ...booking, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  return withTenant(tenantId, async (tx) => {
    await recordGenericPayment(tenantId, {
      propertyId: booking.propertyId,
      businessUnitId: "pool_recreation",
      amount,
      method: "CASH",
      referenceType: "pool_booking",
      referenceId: booking.id,
    });

    return tx.poolBooking.update({ where: { id: bookingId }, data: { status: "PAID" } });
  });
}

export class MpesaPhoneRequiredError extends Error {
  constructor() {
    super("A phone number and callback URL are required for M-Pesa.");
  }
}

// EPIC 1 gap-closure — M-Pesa, matching precedent by shape: Pool is a
// cart-shaped BU (PoolBooking/PoolBookingItem) like Kitchen/Bar/Coffee
// Shop, all of which have M-Pesa; single-item-shaped BUs (Spa/
// Conference/Gym membership+PT/Transportation) don't.
export async function initiateMpesaPaymentForBooking(
  tenantId: string,
  bookingId: string,
  // callbackBaseUrl is now vestigial — Razzo Pay (2026-09-15) has its own
  // configured webhook, not a per-call callback URL — but the field stays
  // on this input type because poolBookingRoutes.ts (outside this pass's
  // scope) still passes it in; it's simply not forwarded below anymore.
  input: { phoneNumber: string; callbackBaseUrl: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.poolBooking.findUniqueOrThrow({ where: { id: bookingId }, include: { items: true } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    if (booking.status !== "COMPLETED") throw new BookingNotCompletedForPaymentError();
    if (booking.reservationId) throw new BookingNotPayableError();
    if (!input.phoneNumber || !input.callbackBaseUrl) throw new MpesaPhoneRequiredError();

    const amount = await applyTaxAndServiceCharge(tenantId, computeBookingAmount(booking.items));

    return initiateGatewayPayment({
      tenantId,
      propertyId: booking.propertyId,
      businessUnitId: "pool_recreation",
      referenceType: "pool_booking",
      referenceId: booking.id,
      amount,
      method: "MPESA",
      phoneNumber: input.phoneNumber,
      transactionDesc: "Pool & Recreation booking",
    });
  });
}

// Invoked by the M-Pesa callback (via orderSettlementRegistry) once the
// STK push completes — idempotent and defensive, same shape as
// settleCoffeeShopOrderIfFullyPaid/settleBarOrderIfFullyPaid.
export async function settlePoolBookingIfPaid(tx: Prisma.TransactionClient, _tenantId: string, bookingId: string): Promise<void> {
  const booking = await tx.poolBooking.findUnique({ where: { id: bookingId } });
  if (!booking || booking.status !== "COMPLETED") return;
  await tx.poolBooking.update({ where: { id: bookingId }, data: { status: "PAID" } });
}

registerOrderSettlementHandler("pool_booking", settlePoolBookingIfPaid);
