import { withTenant } from "../../shared/db/tenantContext.js";
import { facilityBookingAmount, nightsBetween } from "../../shared/billing/charges.js";

export async function listExpenses(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.expense.findMany({ where: propertyId ? { propertyId } : undefined, orderBy: { createdAt: "desc" } }),
  );
}

export async function createExpense(
  tenantId: string,
  input: {
    propertyId: string;
    category: "SUPPLIES" | "UTILITIES" | "PAYROLL" | "MAINTENANCE" | "OTHER";
    description: string;
    amount: number;
  },
) {
  return withTenant(tenantId, (tx) => tx.expense.create({ data: { tenantId, ...input } }));
}

// Payment has no propertyId of its own — it's always tied to a reservation,
// which has one — so property-scoping revenue means filtering through that
// relation rather than a direct column.
export async function getAccountingSummary(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [revenue, expenses] = await Promise.all([
      tx.payment.aggregate({
        _sum: { amount: true },
        where: { status: "COMPLETED", ...(propertyId ? { reservation: { propertyId } } : {}) },
      }),
      tx.expense.aggregate({
        _sum: { amount: true },
        where: propertyId ? { propertyId } : undefined,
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
    const [reservations, kitchenOrders, laundryRequests, facilityBookings] = await Promise.all([
      // Only stays that actually happened (or are happening) generate real
      // room revenue — a CONFIRMED future booking hasn't been "earned" yet.
      tx.reservation.findMany({
        where: {
          status: { in: ["CHECKED_IN", "CHECKED_OUT"] },
          ...(propertyId ? { propertyId } : {}),
        },
        include: { room: { include: { roomType: true } } },
      }),
      tx.kitchenOrder.findMany({
        where: { status: { not: "CANCELLED" }, ...(propertyId ? { propertyId } : {}) },
        include: { items: { include: { options: true } } },
      }),
      tx.laundryRequest.findMany({
        where: { price: { not: null }, ...(propertyId ? { propertyId } : {}) },
      }),
      tx.facilityBooking.findMany({
        where: { status: "CONFIRMED", facility: propertyId ? { propertyId } : undefined },
        include: { facility: true },
      }),
    ]);

    const room = reservations.reduce(
      (sum, r) => sum + nightsBetween(r.checkIn, r.checkOut) * Number(r.room.roomType.basePrice),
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
    const laundry = laundryRequests.reduce((sum, r) => sum + Number(r.price), 0);
    const facilities = facilityBookings.reduce(
      (sum, b) =>
        sum +
        facilityBookingAmount({ pricingMode: b.facility.pricingMode, basePrice: Number(b.facility.basePrice) }, b),
      0,
    );

    const round = (n: number) => Math.round(n * 100) / 100;

    return {
      room: round(room),
      kitchen: round(kitchen),
      laundry: round(laundry),
      facilities: round(facilities),
      total: round(room + kitchen + laundry + facilities),
    };
  });
}
