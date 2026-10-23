import { withTenant } from "../../shared/db/tenantContext.js";
import { facilityBookingAmount, nightsBetween } from "../../shared/billing/charges.js";
import { getEffectiveAccommodationRevenue } from "../reservations/roomRate.js";

export async function listExpenses(tenantId: string, propertyId?: string, businessUnitId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.expense.findMany({
      where: { propertyId, businessUnitId },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export async function createExpense(
  tenantId: string,
  input: {
    propertyId: string;
    category: "SUPPLIES" | "UTILITIES" | "PAYROLL" | "MAINTENANCE" | "OTHER";
    description: string;
    amount: number;
    businessUnitId?: string;
  },
) {
  return withTenant(tenantId, (tx) => tx.expense.create({ data: { tenantId, ...input } }));
}

// Phase D3 — Payment now carries its own propertyId column directly
// (every payment has one, reservation-based or not), so this filters on
// that column rather than through the reservation relation. Fixed
// alongside the D3 workforce/POS pass: filtering through `reservation:
// { propertyId }` silently excluded every non-reservation payment (Bar,
// Coffee Shop, Spa, Conference & Events, Pool & Recreation,
// Transportation, Gym — reservationId is null on all of them) from any
// property-scoped view, the same class of bug already fixed in
// paymentRoutes.ts's GET /payments.
export async function getAccountingSummary(tenantId: string, propertyId?: string, businessUnitId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [revenue, expenses] = await Promise.all([
      tx.payment.aggregate({
        _sum: { amount: true },
        where: { status: "COMPLETED", propertyId, businessUnitId },
      }),
      tx.expense.aggregate({
        _sum: { amount: true },
        where: { propertyId, businessUnitId },
      }),
    ]);

    const totalRevenue = Number(revenue._sum.amount ?? 0);
    const totalExpenses = Number(expenses._sum.amount ?? 0);

    return {
      totalRevenue,
      totalExpenses,
      netIncome: totalRevenue - totalExpenses,
    };
  });
}

// "Revenue collected" (getAccountingSummary, above) is cash-basis — what's
// actually hit the till, regardless of which department it came from.
// This is the department breakdown a real GM needs alongside it: what was
// actually billed by each department, whether or not the guest has fully
// paid yet. The two totals are expected to differ (a guest mid-stay has
// been billed for tonight's room but may not have paid for it yet) — that's
// not a bug to reconcile away, it's cash-basis vs. accrual, shown honestly
// as two separate numbers rather than forced to agree.
export async function getRevenueByDepartment(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [
      reservations,
      kitchenOrders,
      laundryOrders,
      facilityBookings,
      barOrders,
      coffeeShopOrders,
      spaAppointments,
      conferenceBookings,
      poolBookings,
      transferBookings,
      gymMembers,
    ] = await Promise.all([
      // Only stays that actually happened (or are happening) generate real
      // room revenue — a CONFIRMED future booking hasn't been "earned" yet.
      tx.reservation.findMany({
        where: {
          status: { in: ["CHECKED_IN", "CHECKED_OUT"] },
          ...(propertyId ? { propertyId } : {}),
        },
        include: { room: { include: { roomType: true } }, accommodationRateLines: true },
      }),
      tx.kitchenOrder.findMany({
        // Phase 3 (POS lifecycle) — VOIDED excluded alongside CANCELLED: a
        // voided order was genuinely reversed (its Payment is refunded),
        // so it isn't real accrued revenue either, found live by this
        // pass's own E2E verification.
        where: { status: { notIn: ["CANCELLED", "VOIDED"] }, ...(propertyId ? { propertyId } : {}) },
        include: { items: { include: { options: true } } },
      }),
      // Gap-closure — this used to query the retired LaundryRequest model,
      // which no code writes to anymore (see folioService.ts's own
      // comment on the same retirement): every real Laundry Services sale
      // since that unit's rebuild onto LaundryOrder/LaundryOrderItem was
      // silently missing from this report. Same accrual philosophy and
      // CANCELLED-only exclusion as every other unit above.
      tx.laundryOrder.findMany({
        where: { status: { not: "CANCELLED" }, ...(propertyId ? { propertyId } : {}) },
        include: { items: true },
      }),
      tx.facilityBooking.findMany({
        where: { status: "CONFIRMED", facility: propertyId ? { propertyId } : undefined },
        include: { facility: true },
      }),
      // Phase D3 — the 7 catalog-only units that gained real Order/
      // booking models: same "earned, not necessarily paid yet" accrual
      // philosophy as kitchen/laundry/facilities above, so each queries
      // its own domain table (not the Payment ledger) and excludes only
      // CANCELLED (or, for Spa, also NO_SHOW — a no-show never received
      // the service, so nothing was earned) rather than requiring PAID.
      tx.barOrder.findMany({
        where: { status: { not: "CANCELLED" }, ...(propertyId ? { propertyId } : {}) },
        include: { items: true },
      }),
      tx.coffeeShopOrder.findMany({
        where: { status: { not: "CANCELLED" }, ...(propertyId ? { propertyId } : {}) },
        include: { items: { include: { modifiers: true } } },
      }),
      tx.spaAppointment.findMany({
        where: { status: { notIn: ["CANCELLED", "NO_SHOW"] }, ...(propertyId ? { propertyId } : {}) },
      }),
      tx.conferenceBooking.findMany({
        where: { status: { notIn: ["INQUIRY", "CANCELLED"] }, ...(propertyId ? { propertyId } : {}) },
      }),
      tx.poolBooking.findMany({
        where: { status: { not: "CANCELLED" }, ...(propertyId ? { propertyId } : {}) },
        include: { items: true },
      }),
      tx.transferBooking.findMany({
        where: { status: { not: "CANCELLED" }, ...(propertyId ? { propertyId } : {}) },
      }),
      // Every GymMember row represents an already-completed membership
      // sale (sellMembership creates the member and records payment in
      // one atomic step — see gymMemberService.ts), so unlike the other
      // units there's no in-flight/cancelled state to exclude.
      tx.gymMember.findMany({
        where: propertyId ? { propertyId } : undefined,
        include: { plan: { select: { price: true } } },
      }),
    ]);

    // WP-7 — historical earned revenue must use each reservation's own
    // booked rate, not the room type's live catalog price, or a past
    // month's revenue report would silently change whenever basePrice
    // is edited later (see roomRate.ts).
    const room = reservations.reduce(
      (sum, r) => sum + getEffectiveAccommodationRevenue(r, r.room.roomType, nightsBetween(r.checkIn, r.checkOut)),
      0,
    );
    const kitchen = kitchenOrders.reduce(
      (sum, order) =>
        sum +
        order.items.reduce((s, item) => {
          const optionsTotal = item.options.reduce((os, o) => os + Number(o.priceDelta), 0);
          return s + (Number(item.unitPrice) + optionsTotal) * item.quantity;
        }, 0),
      0,
    );
    const laundry = laundryOrders.reduce(
      (sum, order) => sum + order.items.reduce((s, item) => s + Number(item.unitPrice) * item.quantity, 0),
      0,
    );
    const facilities = facilityBookings.reduce(
      (sum, b) =>
        sum +
        facilityBookingAmount({ pricingMode: b.facility.pricingMode, basePrice: Number(b.facility.basePrice) }, b),
      0,
    );
    const bar = barOrders.reduce(
      (sum, order) => sum + order.items.reduce((s, item) => s + Number(item.unitPrice) * item.quantity, 0),
      0,
    );
    const coffeeShop = coffeeShopOrders.reduce(
      (sum, order) =>
        sum +
        order.items.reduce((s, item) => {
          const modifiersTotal = item.modifiers.reduce((ms, m) => ms + Number(m.priceDelta), 0);
          return s + (Number(item.unitPrice) + modifiersTotal) * item.quantity;
        }, 0),
      0,
    );
    const spa = spaAppointments.reduce((sum, a) => sum + Number(a.price), 0);
    const conferenceEvents = conferenceBookings.reduce((sum, b) => sum + Number(b.quotedPrice), 0);
    const poolRecreation = poolBookings.reduce(
      (sum, b) => sum + b.items.reduce((s, item) => s + Number(item.unitPrice) * item.quantity, 0),
      0,
    );
    const transportation = transferBookings.reduce((sum, b) => sum + Number(b.price), 0);
    const gym = gymMembers.reduce((sum, m) => sum + Number(m.plan.price), 0);

    const round = (n: number) => Math.round(n * 100) / 100;
    const total =
      room + kitchen + laundry + facilities + bar + coffeeShop + spa + conferenceEvents + poolRecreation + transportation + gym;
    // The Master POS direction (Phase 2 Restaurant audit, "Restaurant +
    // Bar + Coffee Shop") — the three F&B units already record every sale
    // through the same generalized Payment shape and are queried
    // consistently here, but nothing rolled them into one subtotal before
    // this. This is the cheap part (one SUM of numbers already computed
    // above); a real consolidated Master POS *view* across units is a
    // separate, larger piece of work this does not attempt.
    const foodAndBeverage = kitchen + bar + coffeeShop;

    return {
      room: round(room),
      kitchen: round(kitchen),
      laundry: round(laundry),
      facilities: round(facilities),
      bar: round(bar),
      coffeeShop: round(coffeeShop),
      spa: round(spa),
      conferenceEvents: round(conferenceEvents),
      poolRecreation: round(poolRecreation),
      transportation: round(transportation),
      gym: round(gym),
      foodAndBeverage: round(foodAndBeverage),
      total: round(total),
    };
  });
}
