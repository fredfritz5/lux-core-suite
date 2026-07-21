import { withTenant } from "../../shared/db/tenantContext.js";

function nightsBetween(checkIn: Date, checkOut: Date): number {
  const ms = checkOut.getTime() - checkIn.getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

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
      where: { reservationId, status: { not: "CANCELLED" } },
      include: { items: { include: { menuItem: true } } },
    });
    const kitchenLineItems = kitchenOrders.map((order) => ({
      id: order.id,
      label: `Kitchen order (${order.items.length} item${order.items.length === 1 ? "" : "s"})`,
      amount: order.items.reduce((sum, item) => sum + Number(item.menuItem.price) * item.quantity, 0),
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
    const facilityLineItems = facilityBookings.map((b) => {
      const hours = Math.max(1, (b.endsAt.getTime() - b.startsAt.getTime()) / (1000 * 60 * 60));
      const amount = b.facility.pricingMode === "HOURLY" ? Number(b.facility.basePrice) * hours : Number(b.facility.basePrice);
      return { id: b.id, label: b.facility.name, amount };
    });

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
