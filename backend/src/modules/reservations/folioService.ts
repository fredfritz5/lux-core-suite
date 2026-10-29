import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { facilityBookingAmount, nightsBetween } from "../../shared/billing/charges.js";
import { getEffectiveAccommodationCharge } from "./roomRate.js";

// The real "outstanding bill" a front desk checkout needs — room charge
// plus every department's real charges against this exact stay, minus
// what's already been paid. Built from data that actually exists, not
// guessed: kitchen/bar/coffee shop/transportation/laundry charges are
// only counted when they're genuinely linked to this reservation (set
// automatically from whichever stay currently occupies the room — see
// each BU's own roomId->reservationId auto-resolve). Facility bookings
// have no direct reservation link (they're tied to the guest, not a
// specific stay), so they're correlated by the same guest whose booking
// falls within this stay's date range — the closest honest
// approximation available without a schema change to Facility itself.
// WP-5 (2026-09-27) — existingTx is opt-in, same withTenant convention
// every other composable write in this codebase already uses (see
// installUnit/grantSystemAccess). checkOutReservation needs this exact
// canonical formula evaluated inside its OWN transaction — not a second,
// separately-committed read moments earlier — so the balance it gates on
// is read from the same connection/transaction as the reservation status
// write that follows it, rather than two independently-committed steps
// with a gap between them. The route's own call (no tx) is unaffected —
// existingTx is optional and opens its own transaction exactly as before
// when omitted.
export async function getReservationFolio(tenantId: string, reservationId: string, existingTx?: Prisma.TransactionClient) {
  return withTenant(
    tenantId,
    async (tx) => {
    const reservation = await tx.reservation.findUniqueOrThrow({
      where: { id: reservationId },
      include: {
        room: { include: { roomType: true } },
        guest: true,
        payments: { where: { status: "COMPLETED" } },
        accommodationRateLines: { orderBy: { createdAt: "asc" } },
      },
    });

    const nights = nightsBetween(reservation.checkIn, reservation.checkOut);
    // WP-7 — the reservation's own historical booked rate, never the
    // room type's live catalog price (see roomRate.ts).
    // A3b reservations use immutable, accepted date-period lines. Existing
    // Hotel/Lodge reservations retain the legacy bookedRoomRate snapshot
    // (or its pre-WP-7 fallback) without any guessed historical backfill.
    const roomCharge = getEffectiveAccommodationCharge(reservation, reservation.room.roomType, nights);

    const kitchenOrders = await tx.kitchenOrder.findMany({
      // Phase 3 (POS lifecycle) — VOIDED excluded alongside CANCELLED, same
      // reasoning as accountingService.getRevenueByDepartment's identical
      // fix: a voided order was genuinely reversed and must never appear
      // as a real charge on the guest's folio either.
      where: { reservationId, status: { notIn: ["CANCELLED", "VOIDED"] } },
      include: { items: { include: { options: true } } },
    });
    // Priced from each item's own unitPrice/option snapshots — taken at the
    // moment the order was placed — never from the menu's current live
    // price, so a later menu price change never silently re-prices a past
    // order's folio.
    const kitchenLineItems = kitchenOrders.map((order) => ({
      id: order.id,
      label: `Kitchen order (${order.items.length} item${order.items.length === 1 ? "" : "s"})`,
      amount: order.items.reduce((sum, item) => {
        if (item.voidedAt) return sum;
        const optionsTotal = item.options.reduce((s, o) => s + Number(o.priceDelta), 0);
        return sum + (Number(item.unitPrice) + optionsTotal) * item.quantity;
      }, 0),
    }));

    // EPIC 1 gap-closure — Bar/Coffee Shop/Transportation all gained
    // roomId->reservationId room-charge support (mirroring Kitchen's own
    // mechanism) but this folio never actually surfaced their charges —
    // the guest's bill silently excluded them, even though the pay
    // functions correctly refused to let them be paid directly. Same
    // exclusion convention as kitchenOrders: a voided order/line was
    // genuinely reversed and must never appear as a real charge.
    const barOrders = await tx.barOrder.findMany({
      where: { reservationId, status: { notIn: ["CANCELLED", "VOIDED"] } },
      include: { items: { include: { modifiers: true } } },
    });
    const barLineItems = barOrders.map((order) => ({
      id: order.id,
      label: `Bar order (${order.items.length} item${order.items.length === 1 ? "" : "s"})`,
      amount: order.items.reduce((sum, item) => {
        if (item.voidedAt) return sum;
        const modifiersTotal = item.modifiers.reduce((s, m) => s + Number(m.priceDelta), 0);
        return sum + (Number(item.unitPrice) + modifiersTotal) * item.quantity;
      }, 0),
    }));

    const coffeeShopOrders = await tx.coffeeShopOrder.findMany({
      where: { reservationId, status: { notIn: ["CANCELLED", "VOIDED"] } },
      include: { items: { include: { modifiers: true } } },
    });
    const coffeeShopLineItems = coffeeShopOrders.map((order) => ({
      id: order.id,
      label: `Coffee Shop order (${order.items.length} item${order.items.length === 1 ? "" : "s"})`,
      amount: order.items.reduce((sum, item) => {
        if (item.voidedAt) return sum;
        const modifiersTotal = item.modifiers.reduce((s, m) => s + Number(m.priceDelta), 0);
        return sum + (Number(item.unitPrice) + modifiersTotal) * item.quantity;
      }, 0),
    }));

    const transferBookings = await tx.transferBooking.findMany({
      where: { reservationId, status: { notIn: ["CANCELLED"] } },
      include: { service: { select: { name: true } } },
    });
    const transferLineItems = transferBookings.map((b) => ({
      id: b.id,
      label: `Transfer: ${b.service?.name ?? "Trip"}`,
      amount: Number(b.price),
    }));

    // EPIC 1 gap-closure — sourced from the real LaundryOrder production
    // pipeline now (the old LaundryRequest module is retired; its table
    // is left untouched but is no longer written to, so it would only
    // ever surface stale historical charges here). Every line has a real
    // catalog price snapshot, so there's no "unpriced" case anymore —
    // unlike the old free-text/nullable-price LaundryRequest.
    //
    // Two guest-billing rules layered on top of that (2026-09-18):
    // 1. A room type can mark laundry as already included in its price
    //    (RoomType.includesLaundry) — the guest ordered a real service and
    //    it's still fulfilled, just never turned into a folio charge.
    // 2. Otherwise, a request only becomes a charge once it's actually
    //    been handed back (COLLECTED/DELIVERED) — an in-progress order
    //    (REQUESTED..READY) doesn't yet belong on the bill, since the
    //    guest hasn't received the finished service (and could still, in
    //    principle, have it cancelled before that point).
    const laundryIncluded = reservation.room.roomType.includesLaundry;
    const laundryOrders = laundryIncluded
      ? []
      : await tx.laundryOrder.findMany({
          where: { reservationId, status: { in: ["COLLECTED", "DELIVERED"] } },
          include: { items: { include: { service: { select: { name: true } } } } },
        });
    const laundryLineItems = laundryOrders.map((order) => ({
      id: order.id,
      label: `Laundry order (${order.items.length} item${order.items.length === 1 ? "" : "s"})`,
      amount: order.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0),
    }));

    // EPIC1 Phase 7 gap-closure — Spa/Gym (Personal Training)/Conference &
    // Events/Pool & Recreation all gained roomId->reservationId room-charge
    // support (mirroring Kitchen/Bar/Coffee Shop/Laundry/Transportation's
    // existing mechanism), but this folio never surfaced their charges —
    // exactly the same bug class the comment above already documents for
    // Bar/Coffee Shop/Transportation. Same VOIDED/CANCELLED exclusion
    // convention as every other line above.
    const spaAppointments = await tx.spaAppointment.findMany({
      where: { reservationId, status: { notIn: ["CANCELLED", "NO_SHOW"] } },
      select: { id: true, price: true, treatment: { select: { name: true } } },
    });
    const spaLineItems = spaAppointments.map((a) => ({
      id: a.id,
      label: `Spa: ${a.treatment.name}`,
      amount: Number(a.price),
    }));

    const gymPtAppointments = await tx.gymPersonalTrainingAppointment.findMany({
      where: { reservationId, status: { notIn: ["CANCELLED", "NO_SHOW"] } },
      select: { id: true, price: true },
    });
    const gymPtLineItems = gymPtAppointments.map((a) => ({
      id: a.id,
      label: "Gym: Personal training session",
      amount: Number(a.price),
    }));

    const conferenceBookings = await tx.conferenceBooking.findMany({
      where: { reservationId, status: { notIn: ["CANCELLED"] } },
      select: { id: true, quotedPrice: true, venue: { select: { name: true } } },
    });
    const conferenceLineItems = conferenceBookings.map((b) => ({
      id: b.id,
      label: `Conference & Events: ${b.venue.name}`,
      amount: Number(b.quotedPrice),
    }));

    const poolBookings = await tx.poolBooking.findMany({
      where: { reservationId, status: { notIn: ["CANCELLED"] } },
      include: { items: true },
    });
    const poolLineItems = poolBookings.map((b) => ({
      id: b.id,
      label: `Pool & Recreation (${b.items.length} item${b.items.length === 1 ? "" : "s"})`,
      amount: b.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0),
    }));

    const facilityBookings = await tx.facilityBooking.findMany({
      where: {
        guestId: reservation.guestId,
        status: "CONFIRMED",
        startsAt: { gte: reservation.checkIn, lt: reservation.checkOut },
      },
      include: { facility: true },
    });
    const facilityLineItems = facilityBookings.map((b) => ({
      id: b.id,
      label: b.facility.name,
      amount: facilityBookingAmount(
        { pricingMode: b.facility.pricingMode, basePrice: Number(b.facility.basePrice) },
        b,
      ),
    }));

    // Front Desk's own manual/incidental charge escape hatch — see
    // ReservationCharge's schema comment. Always genuinely due (no
    // status to gate on, unlike a BU order that can be cancelled/voided).
    const incidentalCharges = await tx.reservationCharge.findMany({ where: { reservationId } });
    const otherLineItems = incidentalCharges.map((c) => ({
      id: c.id,
      label: c.description,
      amount: Number(c.amount),
    }));

    const charges = {
      room: { label: `Room (${nights} night${nights === 1 ? "" : "s"})`, amount: roomCharge },
      kitchen: kitchenLineItems,
      bar: barLineItems,
      coffeeShop: coffeeShopLineItems,
      transportation: transferLineItems,
      laundry: laundryLineItems,
      spa: spaLineItems,
      gymPersonalTraining: gymPtLineItems,
      conferenceEvents: conferenceLineItems,
      poolRecreation: poolLineItems,
      facilities: facilityLineItems,
      other: otherLineItems,
    };

    const totalCharges =
      roomCharge +
      kitchenLineItems.reduce((s, i) => s + i.amount, 0) +
      barLineItems.reduce((s, i) => s + i.amount, 0) +
      coffeeShopLineItems.reduce((s, i) => s + i.amount, 0) +
      transferLineItems.reduce((s, i) => s + i.amount, 0) +
      laundryLineItems.reduce((s, i) => s + i.amount, 0) +
      spaLineItems.reduce((s, i) => s + i.amount, 0) +
      gymPtLineItems.reduce((s, i) => s + i.amount, 0) +
      conferenceLineItems.reduce((s, i) => s + i.amount, 0) +
      poolLineItems.reduce((s, i) => s + i.amount, 0) +
      facilityLineItems.reduce((s, i) => s + i.amount, 0) +
      otherLineItems.reduce((s, i) => s + i.amount, 0);

    const totalPaid = reservation.payments.reduce((sum, p) => sum + Number(p.amount), 0);

    return {
      reservationId,
      charges,
      totalCharges: Math.round(totalCharges * 100) / 100,
      totalPaid: Math.round(totalPaid * 100) / 100,
      outstanding: Math.round((totalCharges - totalPaid) * 100) / 100,
      // Always 0 now — every LaundryOrder line is a real catalog price
      // snapshot (see laundry_order_items.unitPrice), unlike the old
      // LaundryRequest's nullable free-text price. Field kept (not
      // removed) so existing frontend consumers of this shape don't
      // need a breaking change; it's simply never non-zero anymore.
      unpricedLaundryCount: 0,
    };
    },
    existingTx,
  );
}

// The Front Desk "charge the guest's room" escape hatch — see
// ReservationCharge's schema comment for why this exists alongside every
// Business Unit's own order model instead of forcing one through a BU.
export async function addReservationCharge(
  tenantId: string,
  reservationId: string,
  input: { description: string; amount: number; staffId?: string },
) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await tx.reservation.findUniqueOrThrow({
      where: { id: reservationId },
      select: { propertyId: true },
    });
    return tx.reservationCharge.create({
      data: {
        tenantId,
        reservationId,
        propertyId: reservation.propertyId,
        description: input.description,
        amount: input.amount,
        addedByStaffId: input.staffId,
      },
    });
  });
}
