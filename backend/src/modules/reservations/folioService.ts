import { withTenant } from "../../shared/db/tenantContext.js";
import { facilityBookingAmount, nightsBetween } from "../../shared/billing/charges.js";

// The real "outstanding bill" a front desk checkout needs — room charge
// plus every department's real charges against this exact stay, minus
// what's already been paid. Built from data that actually exists, not
// guessed: kitchen/laundry charges are only counted when they're
// genuinely linked to this reservation (see kitchenService/laundryService
// — set automatically from whichever stay currently occupies the room),
// and an unpriced laundry request is honestly excluded, not treated as
// free. Facility bookings have no direct reservation link (they're tied
// to the guest, not a specific stay), so they're correlated by the same
// guest whose booking falls within this stay's date range — the closest
// honest approximation available without a schema change to Facility
// itself.
export async function getReservationFolio(tenantId: string, reservationId: string) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await tx.reservation.findUniqueOrThrow({
      where: { id: reservationId },
      include: {
        room: { include: { roomType: true } },
        guest: true,
        payments: { where: { status: "COMPLETED" } },
      },
    });

    const nights = nightsBetween(reservation.checkIn, reservation.checkOut);
    const roomCharge = Number(reservation.room.roomType.basePrice) * nights;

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
        const optionsTotal = item.options.reduce((s, o) => s + Number(o.priceDelta), 0);
        return sum + (Number(item.unitPrice) + optionsTotal) * item.quantity;
      }, 0),
    }));

    const laundryRequests = await tx.laundryRequest.findMany({ where: { reservationId } });
    const laundryLineItems = laundryRequests
      .filter((r) => r.price !== null)
      .map((r) => ({ id: r.id, label: `Laundry: ${r.itemsDescription}`, amount: Number(r.price) }));
    const laundryUnpriced = laundryRequests.filter((r) => r.price === null).length;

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

    const charges = {
      room: { label: `Room (${nights} night${nights === 1 ? "" : "s"})`, amount: roomCharge },
      kitchen: kitchenLineItems,
      laundry: laundryLineItems,
      facilities: facilityLineItems,
    };

    const totalCharges =
      roomCharge +
      kitchenLineItems.reduce((s, i) => s + i.amount, 0) +
      laundryLineItems.reduce((s, i) => s + i.amount, 0) +
      facilityLineItems.reduce((s, i) => s + i.amount, 0);

    const totalPaid = reservation.payments.reduce((sum, p) => sum + Number(p.amount), 0);

    return {
      reservationId,
      charges,
      totalCharges: Math.round(totalCharges * 100) / 100,
      totalPaid: Math.round(totalPaid * 100) / 100,
      outstanding: Math.round((totalCharges - totalPaid) * 100) / 100,
      // Honest flag, not a silently-wrong total — the UI should say
      // "N laundry item(s) not yet priced" rather than implying the bill
      // is complete when it isn't.
      unpricedLaundryCount: laundryUnpriced,
    };
  });
}
