import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { nightsBetween } from "../../shared/billing/charges.js";
import { getEffectiveAccommodationRevenue } from "../reservations/roomRate.js";

interface RevenueByDayRow {
  day: Date;
  revenue: Prisma.Decimal | null;
  rooms: bigint;
}

interface OtaChannelRow {
  channelId: string;
  platform: string;
  roomLabel: string;
  commissionRatePercent: Prisma.Decimal | null;
  totalReservations: bigint;
  cancelled: bigint;
  noShow: bigint;
  revenue: Prisma.Decimal | null;
}

// Per-channel performance: revenue actually collected against bookings
// that came through each OTA connection, the commission that revenue
// implies (only once the owner has entered that channel's rate — see
// Channel.commissionRatePercent), and how often those bookings fall
// through. Grouped by channel (not just by platform) since a property
// can have several rooms each connected to the same OTA, and commission
// rates/negotiated terms can differ per listing.
// propertyId, when given, scopes the report to one property's rooms —
// previously missing entirely (every other report in this module
// supports it; this one silently blended every property's OTA
// performance together for a multi-property tenant).
export async function getOtaChannelReport(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const propertyFilter = propertyId ? Prisma.sql`AND r."propertyId" = ${propertyId}` : Prisma.empty;
    const rows = await tx.$queryRaw<OtaChannelRow[]>`
      SELECT
        c.id AS "channelId",
        c.platform::text AS platform,
        r.label AS "roomLabel",
        c."commissionRatePercent" AS "commissionRatePercent",
        COUNT(DISTINCT res.id) AS "totalReservations",
        COUNT(DISTINCT res.id) FILTER (WHERE res.status = 'CANCELLED') AS cancelled,
        COUNT(DISTINCT res.id) FILTER (WHERE res.status = 'NO_SHOW') AS "noShow",
        COALESCE(SUM(p.amount) FILTER (WHERE p.status = 'COMPLETED'), 0) AS revenue
      FROM "channels" c
      JOIN "rooms" r ON r.id = c."roomId"
      LEFT JOIN "reservations" res ON res."channelId" = c.id
      LEFT JOIN "payments" p ON p."reservationId" = res.id
      WHERE true ${propertyFilter}
      GROUP BY c.id, c.platform, r.label, c."commissionRatePercent"
      ORDER BY revenue DESC
    `;

    return rows.map((row) => {
      const revenue = Number(row.revenue ?? 0);
      const rate = row.commissionRatePercent !== null ? Number(row.commissionRatePercent) : null;
      const commission = rate !== null ? Math.round(revenue * (rate / 100) * 100) / 100 : null;
      const totalReservations = Number(row.totalReservations);
      const cancelled = Number(row.cancelled);
      const noShow = Number(row.noShow);
      const fallenThrough = cancelled + noShow;

      return {
        channelId: row.channelId,
        platform: row.platform,
        roomLabel: row.roomLabel,
        commissionRatePercent: rate,
        totalReservations,
        cancelled,
        noShow,
        cancellationRate: totalReservations > 0 ? Math.round((fallenThrough / totalReservations) * 1000) / 10 : 0,
        revenue,
        commission,
        netRevenue: commission !== null ? Math.round((revenue - commission) * 100) / 100 : null,
      };
    });
  });
}

// EPIC 1 gap-closure — Restaurant had no report functions at all beyond
// the Overview dashboard's "today" widgets; this is the first real
// Business-Unit-specific report in reportingService.ts, with a
// caller-supplied date range (every existing report in this file uses a
// fixed window instead). Computed from the same KitchenOrder/
// KitchenOrderItem/Payment data every other Restaurant screen already
// reads — nothing stored redundantly, same discipline as
// restaurantService.getDashboardStats.
export async function getRestaurantSalesReport(
  tenantId: string,
  filters: { propertyId?: string; from: Date; to: Date },
) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;
    const orderWhere = { tenantId, propertyId, createdAt: { gte: from, lt: to } };

    const [orders, payments] = await Promise.all([
      tx.kitchenOrder.findMany({
        where: orderWhere,
        include: {
          items: { include: { menuItem: { select: { name: true, categoryId: true, category: { select: { name: true } } } } } },
          restaurantTable: { select: { id: true, name: true } },
        },
      }),
      tx.payment.findMany({
        where: { tenantId, propertyId, businessUnitId: "restaurant", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } },
      }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalDiscounts = completedPayments.reduce((sum, p) => sum + Number(p.discountAmount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const cancelledCount = orders.filter((o) => o.status === "CANCELLED").length;
    const voidedCount = orders.filter((o) => o.status === "VOIDED").length;
    const voidedLineCount = orders.reduce((sum, o) => sum + o.items.filter((i) => i.voidedAt).length, 0);
    const activeOrders = orders.filter((o) => o.status !== "CANCELLED" && o.status !== "VOIDED");

    const salesByCategory = new Map<string, number>();
    const salesByItem = new Map<string, number>();
    const salesByTable = new Map<string, { label: string; amount: number; orders: number }>();
    for (const order of activeOrders) {
      let orderTotal = 0;
      for (const item of order.items) {
        if (item.voidedAt) continue;
        const lineTotal = Number(item.unitPrice) * item.quantity;
        orderTotal += lineTotal;
        const categoryName = item.menuItem?.category?.name ?? "Uncategorized";
        salesByCategory.set(categoryName, (salesByCategory.get(categoryName) ?? 0) + lineTotal);
        const itemName = item.menuItem?.name ?? item.comboName ?? "Item";
        salesByItem.set(itemName, (salesByItem.get(itemName) ?? 0) + lineTotal);
      }
      if (order.restaurantTable) {
        const existing = salesByTable.get(order.restaurantTable.id) ?? { label: order.restaurantTable.name, amount: 0, orders: 0 };
        existing.amount += orderTotal;
        existing.orders += 1;
        salesByTable.set(order.restaurantTable.id, existing);
      }
    }

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalDiscounts: Math.round(totalDiscounts * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      ordersCount: orders.length,
      activeOrdersCount: activeOrders.length,
      cancelledCount,
      voidedCount,
      voidedLineCount,
      averageOrderValue: activeOrders.length > 0 ? Math.round((totalSales / activeOrders.length) * 100) / 100 : 0,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      topItems: [...salesByItem.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 10),
      salesByCategory: [...salesByCategory.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByTable: [...salesByTable.values()]
        .map((t) => ({ ...t, amount: Math.round(t.amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// EPIC 1 gap-closure — Bar's first dedicated report, mirroring
// getRestaurantSalesReport exactly (drink/category/table in place of
// menu item/category/table).
export async function getBarSalesReport(tenantId: string, filters: { propertyId?: string; from: Date; to: Date }) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;
    const orderWhere = { tenantId, propertyId, createdAt: { gte: from, lt: to } };

    const [orders, payments] = await Promise.all([
      tx.barOrder.findMany({
        where: orderWhere,
        include: {
          items: { include: { drink: { select: { name: true, categoryId: true, category: { select: { name: true } } } }, modifiers: true } },
          table: { select: { id: true, name: true } },
        },
      }),
      tx.payment.findMany({ where: { tenantId, propertyId, businessUnitId: "bar", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalDiscounts = completedPayments.reduce((sum, p) => sum + Number(p.discountAmount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const cancelledCount = orders.filter((o) => o.status === "CANCELLED").length;
    const voidedCount = orders.filter((o) => o.status === "VOIDED").length;
    const voidedLineCount = orders.reduce((sum, o) => sum + o.items.filter((i) => i.voidedAt).length, 0);
    const activeOrders = orders.filter((o) => o.status !== "CANCELLED" && o.status !== "VOIDED");

    const salesByCategory = new Map<string, number>();
    const salesByDrink = new Map<string, number>();
    const salesByTable = new Map<string, { label: string; amount: number; orders: number }>();
    for (const order of activeOrders) {
      let orderTotal = 0;
      for (const item of order.items) {
        if (item.voidedAt) continue;
        const modifiersTotal = item.modifiers.reduce((s, m) => s + Number(m.priceDelta), 0);
        const lineTotal = (Number(item.unitPrice) + modifiersTotal) * item.quantity;
        orderTotal += lineTotal;
        const categoryName = item.drink?.category?.name ?? "Uncategorized";
        salesByCategory.set(categoryName, (salesByCategory.get(categoryName) ?? 0) + lineTotal);
        const drinkName = item.drink?.name ?? item.comboName ?? "Item";
        salesByDrink.set(drinkName, (salesByDrink.get(drinkName) ?? 0) + lineTotal);
      }
      if (order.table) {
        const existing = salesByTable.get(order.table.id) ?? { label: order.table.name, amount: 0, orders: 0 };
        existing.amount += orderTotal;
        existing.orders += 1;
        salesByTable.set(order.table.id, existing);
      }
    }

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalDiscounts: Math.round(totalDiscounts * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      ordersCount: orders.length,
      activeOrdersCount: activeOrders.length,
      cancelledCount,
      voidedCount,
      voidedLineCount,
      averageOrderValue: activeOrders.length > 0 ? Math.round((totalSales / activeOrders.length) * 100) / 100 : 0,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      topItems: [...salesByDrink.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 10),
      salesByCategory: [...salesByCategory.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByTable: [...salesByTable.values()]
        .map((t) => ({ ...t, amount: Math.round(t.amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// EPIC 1 gap-closure — Coffee Shop's first dedicated report, mirroring
// getBarSalesReport exactly (menu item/category/counter in place of
// drink/category/table).
export async function getCoffeeShopSalesReport(tenantId: string, filters: { propertyId?: string; from: Date; to: Date }) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;
    const orderWhere = { tenantId, propertyId, createdAt: { gte: from, lt: to } };

    const [orders, payments] = await Promise.all([
      tx.coffeeShopOrder.findMany({
        where: orderWhere,
        include: {
          items: { include: { menuItem: { select: { name: true, categoryId: true, category: { select: { name: true } } } }, modifiers: true } },
          counter: { select: { id: true, name: true } },
        },
      }),
      tx.payment.findMany({ where: { tenantId, propertyId, businessUnitId: "coffee_shop", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalDiscounts = completedPayments.reduce((sum, p) => sum + Number(p.discountAmount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const cancelledCount = orders.filter((o) => o.status === "CANCELLED").length;
    const voidedCount = orders.filter((o) => o.status === "VOIDED").length;
    const voidedLineCount = orders.reduce((sum, o) => sum + o.items.filter((i) => i.voidedAt).length, 0);
    const activeOrders = orders.filter((o) => o.status !== "CANCELLED" && o.status !== "VOIDED");

    const salesByCategory = new Map<string, number>();
    const salesByItem = new Map<string, number>();
    const salesByCounter = new Map<string, { label: string; amount: number; orders: number }>();
    for (const order of activeOrders) {
      let orderTotal = 0;
      for (const item of order.items) {
        if (item.voidedAt) continue;
        const modifiersTotal = item.modifiers.reduce((s, m) => s + Number(m.priceDelta), 0);
        const lineTotal = (Number(item.unitPrice) + modifiersTotal) * item.quantity;
        orderTotal += lineTotal;
        const categoryName = item.menuItem?.category?.name ?? "Uncategorized";
        salesByCategory.set(categoryName, (salesByCategory.get(categoryName) ?? 0) + lineTotal);
        const itemName = item.menuItem?.name ?? item.comboName ?? "Item";
        salesByItem.set(itemName, (salesByItem.get(itemName) ?? 0) + lineTotal);
      }
      if (order.counter) {
        const existing = salesByCounter.get(order.counter.id) ?? { label: order.counter.name, amount: 0, orders: 0 };
        existing.amount += orderTotal;
        existing.orders += 1;
        salesByCounter.set(order.counter.id, existing);
      }
    }

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalDiscounts: Math.round(totalDiscounts * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      ordersCount: orders.length,
      activeOrdersCount: activeOrders.length,
      cancelledCount,
      voidedCount,
      voidedLineCount,
      averageOrderValue: activeOrders.length > 0 ? Math.round((totalSales / activeOrders.length) * 100) / 100 : 0,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      topItems: [...salesByItem.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount)
        .slice(0, 10),
      salesByCategory: [...salesByCategory.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByTable: [...salesByCounter.values()]
        .map((t) => ({ ...t, amount: Math.round(t.amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// EPIC 1 gap-closure — Spa's first dedicated report. Unlike Restaurant/
// Bar/Coffee Shop (one cart-shaped order type), Spa has three distinct
// transaction shapes (appointment, package purchase, retail sale) that
// only share the Payment table (referenceType/businessUnitId="spa") as
// their common ground — so totals/paymentMethods/refunds are computed
// from Payment directly, and the itemized breakdowns (by treatment,
// therapist, package, product) are computed from each source table.
export async function getSpaSalesReport(tenantId: string, filters: { propertyId?: string; from: Date; to: Date }) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;

    const [payments, appointments, packagePurchases, retailSales] = await Promise.all([
      tx.payment.findMany({ where: { tenantId, propertyId, businessUnitId: "spa", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } } }),
      tx.spaAppointment.findMany({
        where: { tenantId, propertyId, createdAt: { gte: from, lt: to } },
        include: { treatment: { select: { name: true } }, therapist: { select: { name: true } } },
      }),
      tx.spaPackagePurchase.findMany({ where: { tenantId, propertyId, purchasedAt: { gte: from, lt: to } }, include: { package: { select: { name: true, price: true } } } }),
      tx.spaRetailSale.findMany({ where: { tenantId, propertyId, createdAt: { gte: from, lt: to } }, include: { inventoryItem: { select: { name: true } } } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalDiscounts = completedPayments.reduce((sum, p) => sum + Number(p.discountAmount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const paidAppointments = appointments.filter((a) => a.status === "PAID");
    const cancelledCount = appointments.filter((a) => a.status === "CANCELLED" && !a.voidedAt).length;
    const noShowCount = appointments.filter((a) => a.status === "NO_SHOW").length;
    const voidedCount = appointments.filter((a) => a.voidedAt).length;

    const salesByTreatment = new Map<string, number>();
    const salesByTherapist = new Map<string, number>();
    for (const appt of paidAppointments) {
      const amount = Number(appt.price);
      const treatmentName = appt.treatment?.name ?? "Treatment";
      salesByTreatment.set(treatmentName, (salesByTreatment.get(treatmentName) ?? 0) + amount);
      const therapistName = appt.therapist?.name ?? "Unassigned";
      salesByTherapist.set(therapistName, (salesByTherapist.get(therapistName) ?? 0) + amount);
    }

    const salesByPackage = new Map<string, { amount: number; count: number }>();
    for (const purchase of packagePurchases) {
      const name = purchase.package?.name ?? "Package";
      const existing = salesByPackage.get(name) ?? { amount: 0, count: 0 };
      existing.amount += Number(purchase.package?.price ?? 0);
      existing.count += 1;
      salesByPackage.set(name, existing);
    }

    const salesByProduct = new Map<string, { amount: number; quantity: number }>();
    for (const sale of retailSales) {
      const name = sale.inventoryItem?.name ?? "Product";
      const existing = salesByProduct.get(name) ?? { amount: 0, quantity: 0 };
      existing.amount += Number(sale.unitPrice) * Number(sale.quantity);
      existing.quantity += Number(sale.quantity);
      salesByProduct.set(name, existing);
    }

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalDiscounts: Math.round(totalDiscounts * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      appointmentsCount: appointments.length,
      paidAppointmentsCount: paidAppointments.length,
      cancelledCount,
      noShowCount,
      voidedCount,
      packagesSoldCount: packagePurchases.length,
      retailSalesCount: retailSales.length,
      averageAppointmentValue: paidAppointments.length > 0 ? Math.round((salesByTreatment.size > 0 ? [...salesByTreatment.values()].reduce((a, b) => a + b, 0) : 0) / paidAppointments.length * 100) / 100 : 0,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      salesByTreatment: [...salesByTreatment.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByTherapist: [...salesByTherapist.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByPackage: [...salesByPackage.entries()]
        .map(([name, v]) => ({ name, amount: Math.round(v.amount * 100) / 100, count: v.count }))
        .sort((a, b) => b.amount - a.amount),
      salesByProduct: [...salesByProduct.entries()]
        .map(([name, v]) => ({ name, amount: Math.round(v.amount * 100) / 100, quantity: v.quantity }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// EPIC 1 gap-closure — Conference & Events' first dedicated report.
// Single-booking shape (like Spa's appointments, not a cart), and the
// enquiry→quote→tentative→confirm pipeline is itself a first-class
// metric here — a hotel's events team cares as much about conversion
// through that funnel as about revenue.
export async function getConferenceEventsReport(tenantId: string, filters: { propertyId?: string; from: Date; to: Date }) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;

    const [bookings, payments] = await Promise.all([
      tx.conferenceBooking.findMany({
        where: { tenantId, propertyId, createdAt: { gte: from, lt: to } },
        include: { venue: { select: { id: true, name: true } } },
      }),
      tx.payment.findMany({ where: { tenantId, propertyId, businessUnitId: "conference_events", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const countByStatus: Record<string, number> = {};
    for (const b of bookings) countByStatus[b.status] = (countByStatus[b.status] ?? 0) + 1;

    const salesByVenue = new Map<string, number>();
    for (const b of bookings) {
      if (b.status !== "PAID") continue;
      const name = b.venue?.name ?? "Venue";
      salesByVenue.set(name, (salesByVenue.get(name) ?? 0) + Number(b.quotedPrice));
    }

    const enquiriesCount = bookings.length;
    const paidCount = countByStatus["PAID"] ?? 0;
    const cancelledCount = countByStatus["CANCELLED"] ?? 0;

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      enquiriesCount,
      paidCount,
      cancelledCount,
      // Of every enquiry that came in, what fraction became a paid
      // booking — the funnel Conference's brief specifically asked for.
      conversionRate: enquiriesCount > 0 ? Math.round((paidCount / enquiriesCount) * 1000) / 10 : 0,
      countByStatus,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      salesByVenue: [...salesByVenue.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// EPIC 1 gap-closure — Gym & Fitness' first dedicated report. Four
// distinct transaction types sharing only Payment (membership sale,
// class attendance has no direct revenue of its own, PT appointment,
// retail sale) — same multi-transaction-type shape as Spa's report.
export async function getGymSalesReport(tenantId: string, filters: { propertyId?: string; from: Date; to: Date }) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;

    const [payments, members, ptAppointments, retailSales, classBookings] = await Promise.all([
      tx.payment.findMany({ where: { tenantId, propertyId, businessUnitId: "gym", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } } }),
      tx.gymMember.findMany({ where: { tenantId, propertyId, createdAt: { gte: from, lt: to } }, include: { plan: { select: { name: true, price: true } } } }),
      tx.gymPersonalTrainingAppointment.findMany({
        where: { tenantId, propertyId, createdAt: { gte: from, lt: to } },
        include: { trainer: { select: { name: true } } },
      }),
      tx.gymRetailSale.findMany({ where: { tenantId, propertyId, createdAt: { gte: from, lt: to } }, include: { inventoryItem: { select: { name: true } } } }),
      tx.gymClassBooking.findMany({ where: { tenantId, propertyId, createdAt: { gte: from, lt: to } } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const activeMembers = members.filter((m) => m.status === "ACTIVE").length;
    const pendingMembers = members.filter((m) => m.status === "PENDING").length;

    const salesByPlan = new Map<string, { amount: number; count: number }>();
    for (const m of members) {
      if (m.status === "PENDING" || m.status === "CANCELLED") continue;
      const name = m.plan?.name ?? "Plan";
      const existing = salesByPlan.get(name) ?? { amount: 0, count: 0 };
      existing.amount += Number(m.plan?.price ?? 0);
      existing.count += 1;
      salesByPlan.set(name, existing);
    }

    const paidPtAppointments = ptAppointments.filter((a) => a.status === "PAID");
    const salesByTrainer = new Map<string, number>();
    for (const a of paidPtAppointments) {
      const name = a.trainer?.name ?? "Trainer";
      salesByTrainer.set(name, (salesByTrainer.get(name) ?? 0) + Number(a.price));
    }

    const salesByProduct = new Map<string, { amount: number; quantity: number }>();
    for (const sale of retailSales) {
      const name = sale.inventoryItem?.name ?? "Product";
      const existing = salesByProduct.get(name) ?? { amount: 0, quantity: 0 };
      existing.amount += Number(sale.unitPrice) * Number(sale.quantity);
      existing.quantity += Number(sale.quantity);
      salesByProduct.set(name, existing);
    }

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      activeMembers,
      pendingMembers,
      newMembersCount: members.length,
      paidPtAppointmentsCount: paidPtAppointments.length,
      retailSalesCount: retailSales.length,
      classBookingsCount: classBookings.length,
      classAttendedCount: classBookings.filter((b) => b.status === "ATTENDED").length,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      salesByPlan: [...salesByPlan.entries()]
        .map(([name, v]) => ({ name, amount: Math.round(v.amount * 100) / 100, count: v.count }))
        .sort((a, b) => b.amount - a.amount),
      salesByTrainer: [...salesByTrainer.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByProduct: [...salesByProduct.entries()]
        .map(([name, v]) => ({ name, amount: Math.round(v.amount * 100) / 100, quantity: v.quantity }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// EPIC 1 gap-closure — Airport Transfers & Transportation's first
// dedicated report. Single-booking shape, like Conference/Spa.
export async function getTransportationSalesReport(tenantId: string, filters: { propertyId?: string; from: Date; to: Date }) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;

    const [bookings, payments] = await Promise.all([
      tx.transferBooking.findMany({
        where: { tenantId, propertyId, createdAt: { gte: from, lt: to } },
        include: { service: { select: { id: true, name: true } }, driver: { select: { id: true, name: true } } },
      }),
      tx.payment.findMany({ where: { tenantId, propertyId, businessUnitId: "transportation", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const countByStatus: Record<string, number> = {};
    for (const b of bookings) countByStatus[b.status] = (countByStatus[b.status] ?? 0) + 1;

    const paidBookings = bookings.filter((b) => b.status === "PAID");
    const roomChargeCount = bookings.filter((b) => b.reservationId).length;

    const salesByService = new Map<string, number>();
    const salesByDriver = new Map<string, number>();
    for (const b of paidBookings) {
      const amount = Number(b.price);
      const serviceName = b.service?.name ?? "Service";
      salesByService.set(serviceName, (salesByService.get(serviceName) ?? 0) + amount);
      if (b.driver) salesByDriver.set(b.driver.name, (salesByDriver.get(b.driver.name) ?? 0) + amount);
    }

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      bookingsCount: bookings.length,
      paidCount: paidBookings.length,
      cancelledCount: countByStatus["CANCELLED"] ?? 0,
      roomChargeCount,
      countByStatus,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      salesByService: [...salesByService.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByDriver: [...salesByDriver.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// EPIC 1 gap-closure — Pool & Recreation's first dedicated report.
// Cart-shaped, like Bar/Coffee Shop — reuses that report's pattern with
// resource-type breakdowns instead of by-table.
export async function getPoolRecreationSalesReport(tenantId: string, filters: { propertyId?: string; from: Date; to: Date }) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;
    const orderWhere = { tenantId, propertyId, createdAt: { gte: from, lt: to } };

    const [bookings, payments] = await Promise.all([
      tx.poolBooking.findMany({
        where: orderWhere,
        include: {
          items: {
            include: {
              activity: { select: { id: true, name: true } },
              cabana: { select: { id: true, name: true } },
              equipmentItem: { select: { id: true, name: true } },
            },
          },
        },
      }),
      tx.payment.findMany({ where: { tenantId, propertyId, businessUnitId: "pool_recreation", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const cancelledCount = bookings.filter((b) => b.status === "CANCELLED").length;
    const activeBookings = bookings.filter((b) => b.status !== "CANCELLED");

    const salesByActivity = new Map<string, number>();
    const salesByCabana = new Map<string, number>();
    const salesByEquipment = new Map<string, number>();
    for (const booking of activeBookings) {
      for (const item of booking.items) {
        const lineTotal = Number(item.unitPrice) * item.quantity;
        if (item.kind === "ACTIVITY") {
          const name = item.activity?.name ?? "Activity";
          salesByActivity.set(name, (salesByActivity.get(name) ?? 0) + lineTotal);
        } else if (item.kind === "CABANA") {
          const name = item.cabana?.name ?? "Cabana";
          salesByCabana.set(name, (salesByCabana.get(name) ?? 0) + lineTotal);
        } else {
          const name = item.equipmentItem?.name ?? "Equipment";
          salesByEquipment.set(name, (salesByEquipment.get(name) ?? 0) + lineTotal);
        }
      }
    }

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      bookingsCount: bookings.length,
      activeBookingsCount: activeBookings.length,
      cancelledCount,
      averageBookingValue: activeBookings.length > 0 ? Math.round((totalSales / activeBookings.length) * 100) / 100 : 0,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      salesByActivity: [...salesByActivity.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByCabana: [...salesByCabana.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesByEquipment: [...salesByEquipment.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// EPIC 1 gap-closure — Laundry Services' first dedicated report.
// Cart-shaped, like Bar/Coffee Shop/Pool.
export async function getLaundryServicesSalesReport(tenantId: string, filters: { propertyId?: string; from: Date; to: Date }) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;

    const [orders, payments] = await Promise.all([
      tx.laundryOrder.findMany({
        where: { tenantId, propertyId, createdAt: { gte: from, lt: to } },
        include: { items: { include: { service: { select: { id: true, name: true } } } } },
      }),
      tx.payment.findMany({ where: { tenantId, propertyId, businessUnitId: "laundry_services", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const countByStatus: Record<string, number> = {};
    for (const o of orders) countByStatus[o.status] = (countByStatus[o.status] ?? 0) + 1;

    const cancelledCount = countByStatus["CANCELLED"] ?? 0;
    const roomChargeCount = orders.filter((o) => o.reservationId).length;
    const activeOrders = orders.filter((o) => o.status !== "CANCELLED");

    const salesByService = new Map<string, number>();
    for (const order of activeOrders) {
      for (const item of order.items) {
        const name = item.service?.name ?? "Service";
        salesByService.set(name, (salesByService.get(name) ?? 0) + Number(item.unitPrice) * item.quantity);
      }
    }

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      ordersCount: orders.length,
      activeOrdersCount: activeOrders.length,
      cancelledCount,
      roomChargeCount,
      countByStatus,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      salesByService: [...salesByService.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

export async function getDashboardReport(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const now = new Date();
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const [
      totalRooms,
      occupiedRooms,
      todayRevenue,
      revenueByDayRaw,
      bookingSourceRows,
      reservationStatusRows,
      staffActivityRows,
    ] = await Promise.all([
      tx.room.count({ where: propertyId ? { propertyId } : undefined }),
      tx.room.count({ where: { status: "OCCUPIED", ...(propertyId ? { propertyId } : {}) } }),
      tx.payment.aggregate({
        _sum: { amount: true },
        where: {
          status: "COMPLETED",
          createdAt: { gte: startOfToday, lt: startOfTomorrow },
          // Phase D2 — filtered on Payment's own propertyId directly (every
          // Payment has one, reservation or not, since the D3 Payment
          // generalization), not through the optional reservation relation.
          // The old `reservation: { propertyId }` filter silently dropped
          // every non-Accommodation sale (Bar, and now Kitchen walk-in
          // orders) from this number whenever a specific property was
          // selected — found in the Phase 2 Restaurant audit.
          ...(propertyId ? { propertyId } : {}),
        },
      }),
      propertyId
        ? tx.$queryRaw<RevenueByDayRow[]>`
            SELECT
              date_trunc('day', p."createdAt") AS day,
              SUM(p."amount") AS revenue,
              COUNT(DISTINCT r."roomId") AS rooms
            FROM "payments" p
            LEFT JOIN "reservations" r ON r."id" = p."reservationId"
            WHERE p."status" = 'COMPLETED'
              AND p."createdAt" >= NOW() - INTERVAL '7 days'
              AND p."propertyId" = ${propertyId}
            GROUP BY 1
            ORDER BY 1
          `
        : tx.$queryRaw<RevenueByDayRow[]>`
            SELECT
              date_trunc('day', p."createdAt") AS day,
              SUM(p."amount") AS revenue,
              COUNT(DISTINCT r."roomId") AS rooms
            FROM "payments" p
            LEFT JOIN "reservations" r ON r."id" = p."reservationId"
            WHERE p."status" = 'COMPLETED'
              AND p."createdAt" >= NOW() - INTERVAL '7 days'
            GROUP BY 1
            ORDER BY 1
          `,
      tx.reservation.groupBy({
        by: ["source"],
        _count: { _all: true },
        where: propertyId ? { propertyId } : undefined,
      }),
      // Cancellation analysis window: every reservation CREATED in the
      // last 30 days, regardless of its stay dates — this measures how
      // often a booking someone made recently fell through, not how many
      // upcoming stays are at risk.
      tx.reservation.groupBy({
        by: ["status"],
        _count: { _all: true },
        where: { createdAt: { gte: thirtyDaysAgo }, ...(propertyId ? { propertyId } : {}) },
      }),
      tx.staffActivityLog.groupBy({
        by: ["userId", "action"],
        _count: { _all: true },
        where: { createdAt: { gte: thirtyDaysAgo }, ...(propertyId ? { propertyId } : {}) },
      }),
    ]);

    const occupancy = totalRooms > 0 ? (occupiedRooms / totalRooms) * 100 : 0;
    const revenueToday = Number(todayRevenue._sum.amount ?? 0);
    const adr = occupiedRooms > 0 ? revenueToday / occupiedRooms : 0;
    const revpar = totalRooms > 0 ? revenueToday / totalRooms : 0;

    const totalReservations30d = reservationStatusRows.reduce((sum, row) => sum + row._count._all, 0);
    const cancelled30d = reservationStatusRows.find((r) => r.status === "CANCELLED")?._count._all ?? 0;
    const noShow30d = reservationStatusRows.find((r) => r.status === "NO_SHOW")?._count._all ?? 0;

    const staffIds = [...new Set(staffActivityRows.map((r) => r.userId))];
    const staffUsers = staffIds.length
      ? await tx.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, email: true, role: true } })
      : [];
    const staffProductivity = staffUsers.map((user) => {
      const roomsCleaned =
        staffActivityRows.find((r) => r.userId === user.id && r.action === "room.cleaned")?._count._all ?? 0;
      const checkInsHandled =
        staffActivityRows.find((r) => r.userId === user.id && r.action === "reservation.checked_in")?._count
          ._all ?? 0;
      return { userId: user.id, email: user.email, role: user.role, roomsCleaned, checkInsHandled };
    });

    return {
      occupancy: Math.round(occupancy * 10) / 10,
      adr: Math.round(adr * 100) / 100,
      revpar: Math.round(revpar * 100) / 100,
      revenueToday,
      totalRooms,
      occupiedRooms,
      cancellationAnalysis: {
        totalReservations: totalReservations30d,
        cancelled: cancelled30d,
        noShow: noShow30d,
        cancellationRate: totalReservations30d > 0 ? Math.round((cancelled30d / totalReservations30d) * 1000) / 10 : 0,
        noShowRate: totalReservations30d > 0 ? Math.round((noShow30d / totalReservations30d) * 1000) / 10 : 0,
      },
      staffProductivity,
      revenueByDay: revenueByDayRaw.map((row) => ({
        day: row.day,
        revenue: Number(row.revenue ?? 0),
        rooms: Number(row.rooms),
      })),
      bookingSources: bookingSourceRows.map((row) => ({
        source: row.source,
        count: row._count._all,
      })),
    };
  });
}

// EPIC1 gap-closure (user feedback, 2026-08-30) — Accommodation's first
// dedicated, date-range Reports page (getDashboardReport above is a
// fixed "today"/"last 30 days" Overview widget, not a caller-chosen
// range). Same shape and discipline as getRestaurantSalesReport: revenue/
// discounts/refunds/payment methods read off Payment (businessUnitId =
// "accommodation"), everything else off Reservation directly — nothing
// stored redundantly. Room-type/source breakdowns and occupancy/ADR/
// RevPAR are accrual (CHECKED_IN/CHECKED_OUT reservations that overlap
// the range, same philosophy as accountingService.getRevenueByDepartment),
// not the cash-basis Payment total, so the two are expected to differ —
// shown as separate numbers rather than forced to agree.
export async function getAccommodationSalesReport(
  tenantId: string,
  filters: { propertyId?: string; from: Date; to: Date },
) {
  return withTenant(tenantId, async (tx) => {
    const { propertyId, from, to } = filters;

    const [payments, reservations, rooms] = await Promise.all([
      tx.payment.findMany({
        where: { tenantId, propertyId, businessUnitId: "accommodation", createdAt: { gte: from, lt: to }, status: { in: ["COMPLETED", "REFUNDED"] } },
      }),
      tx.reservation.findMany({
        where: { tenantId, propertyId, createdAt: { gte: from, lt: to } },
        include: { room: { include: { roomType: true } }, accommodationRateLines: true },
      }),
      tx.room.findMany({ where: { tenantId, propertyId } }),
    ]);

    const completedPayments = payments.filter((p) => p.status === "COMPLETED");
    const totalSales = completedPayments.reduce((sum, p) => sum + Number(p.amount), 0);
    const totalDiscounts = completedPayments.reduce((sum, p) => sum + Number(p.discountAmount), 0);
    const totalRefunds = payments.filter((p) => p.status === "REFUNDED").reduce((sum, p) => sum + Number(p.amount), 0);

    const paymentMethodTotals = new Map<string, number>();
    for (const p of completedPayments) paymentMethodTotals.set(p.method, (paymentMethodTotals.get(p.method) ?? 0) + Number(p.amount));

    const cancelledCount = reservations.filter((r) => r.status === "CANCELLED").length;
    const noShowCount = reservations.filter((r) => r.status === "NO_SHOW").length;
    const earnedReservations = reservations.filter((r) => r.status === "CHECKED_IN" || r.status === "CHECKED_OUT");

    const salesByRoomType = new Map<string, number>();
    const salesBySource = new Map<string, number>();
    let nightsSold = 0;
    let earnedRevenue = 0;
    for (const r of earnedReservations) {
      const nights = nightsBetween(r.checkIn, r.checkOut);
      // WP-7 — same historical-accuracy reasoning as accountingService's
      // getRevenueByDepartment: a sales/earned-revenue report must not
      // shift after the fact when catalog pricing changes.
      const amount = getEffectiveAccommodationRevenue(r, r.room.roomType, nights);
      nightsSold += nights;
      earnedRevenue += amount;
      const typeName = r.room.roomType.name;
      salesByRoomType.set(typeName, (salesByRoomType.get(typeName) ?? 0) + amount);
      salesBySource.set(r.source, (salesBySource.get(r.source) ?? 0) + amount);
    }

    const daysInRange = Math.max(1, Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000)));
    const availableRoomNights = rooms.length * daysInRange;
    const occupancy = availableRoomNights > 0 ? (nightsSold / availableRoomNights) * 100 : 0;
    const adr = nightsSold > 0 ? earnedRevenue / nightsSold : 0;
    const revpar = availableRoomNights > 0 ? earnedRevenue / availableRoomNights : 0;

    return {
      from,
      to,
      totalSales: Math.round(totalSales * 100) / 100,
      totalDiscounts: Math.round(totalDiscounts * 100) / 100,
      totalRefunds: Math.round(totalRefunds * 100) / 100,
      bookingsCount: reservations.length,
      earnedReservationsCount: earnedReservations.length,
      cancelledCount,
      noShowCount,
      nightsSold,
      occupancy: Math.round(occupancy * 10) / 10,
      adr: Math.round(adr * 100) / 100,
      revpar: Math.round(revpar * 100) / 100,
      paymentMethods: [...paymentMethodTotals.entries()].map(([method, amount]) => ({ method, amount: Math.round(amount * 100) / 100 })),
      salesByRoomType: [...salesByRoomType.entries()]
        .map(([name, amount]) => ({ name, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      salesBySource: [...salesBySource.entries()]
        .map(([source, amount]) => ({ source, amount: Math.round(amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
    };
  });
}

// ---------------------------------------------------------------------
// P1 — Management summary (Owner portfolio, GM and Branch Manager
// workspaces).
//
// THE AUTHORITATIVE MANAGEMENT REVENUE FIGURE for P1 workspaces, chosen
// deliberately and labelled as such in every UI that shows it:
//
//   "Collected" = SUM(Payment.amount) WHERE status = COMPLETED, grouped by
//   Payment.propertyId and Payment.businessUnitId (both NOT NULL since the
//   D3 payment generalization), windowed by Payment.createdAt in UTC.
//
// Why this one: it is the only basis that (a) covers every Business Unit
// through one table, (b) is already what Master POS totals and the unit
// "totals by business unit" endpoint use, and (c) cannot double count.
// What it is NOT (and the UI says so):
//   - not accrual revenue (a room night is counted when paid, not when
//     stayed; unpaid folio balances are absent);
//   - not net of later refunds by date (a refunded payment leaves
//     COMPLETED status and disappears from every window; refunds are shown
//     separately);
//   - "today" is the UTC calendar day of the payment record (no business
//     date exists yet — GAP-RP01), and a gateway payment is dated when it
//     was initiated, not when it settled.
// Known unreconciled figures elsewhere in the product (not fixed here,
// still registered as DEF-04 / GAP-F10): the Accommodation dashboard's
// ADR/RevPAR divide ALL units' collections by rooms, and the Accommodation
// sales report uses a different (stay-based) basis.
//
// Scope comes only from the validated property context: a restricted user
// is forced to their own branch by attachPropertyContext; undefined (all
// branches) is reachable only by a bypass role (Owner).
export interface MoneyWindow {
  total: number;
  count: number;
}

export interface ManagementSummaryUnitRow {
  businessUnitId: string;
  today: MoneyWindow;
  last7Days: MoneyWindow;
  last30Days: MoneyWindow;
}

export interface ManagementSummaryPropertyRow {
  propertyId: string;
  today: MoneyWindow;
  last7Days: MoneyWindow;
  last30Days: MoneyWindow;
  pendingPayments: number;
  refundedLast30Days: MoneyWindow;
  byBusinessUnit: ManagementSummaryUnitRow[];
}

const EMPTY_WINDOW = (): MoneyWindow => ({ total: 0, count: 0 });

export async function getManagementSummary(tenantId: string, propertyId?: string) {
  const now = new Date();
  const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const sevenDaysAgo = new Date(startOfToday.getTime() - 6 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(startOfToday.getTime() - 29 * 24 * 60 * 60 * 1000);
  const scope = propertyId ? { propertyId } : {};

  return withTenant(tenantId, async (tx) => {
    const group = (from: Date) =>
      tx.payment.groupBy({
        by: ["propertyId", "businessUnitId"],
        where: { ...scope, status: "COMPLETED", createdAt: { gte: from, lte: now } },
        _sum: { amount: true },
        _count: { _all: true },
      });
    const [today, last7, last30, pending, refunded] = await Promise.all([
      group(startOfToday),
      group(sevenDaysAgo),
      group(thirtyDaysAgo),
      tx.payment.groupBy({ by: ["propertyId"], where: { ...scope, status: "PENDING" }, _count: { _all: true } }),
      tx.payment.groupBy({
        by: ["propertyId"],
        where: { ...scope, status: "REFUNDED", createdAt: { gte: thirtyDaysAgo, lte: now } },
        _sum: { amount: true },
        _count: { _all: true },
      }),
    ]);

    const properties = new Map<string, ManagementSummaryPropertyRow>();
    const propertyRow = (id: string) => {
      let row = properties.get(id);
      if (!row) {
        row = {
          propertyId: id,
          today: EMPTY_WINDOW(),
          last7Days: EMPTY_WINDOW(),
          last30Days: EMPTY_WINDOW(),
          pendingPayments: 0,
          refundedLast30Days: EMPTY_WINDOW(),
          byBusinessUnit: [],
        };
        properties.set(id, row);
      }
      return row;
    };
    const unitRow = (row: ManagementSummaryPropertyRow, unitId: string) => {
      let unit = row.byBusinessUnit.find((u) => u.businessUnitId === unitId);
      if (!unit) {
        unit = { businessUnitId: unitId, today: EMPTY_WINDOW(), last7Days: EMPTY_WINDOW(), last30Days: EMPTY_WINDOW() };
        row.byBusinessUnit.push(unit);
      }
      return unit;
    };
    const apply = (rows: typeof today, key: "today" | "last7Days" | "last30Days") => {
      for (const g of rows) {
        const amount = Number(g._sum.amount ?? 0);
        const count = g._count._all;
        const row = propertyRow(g.propertyId);
        row[key].total += amount;
        row[key].count += count;
        const unit = unitRow(row, g.businessUnitId);
        unit[key].total += amount;
        unit[key].count += count;
      }
    };
    apply(today, "today");
    apply(last7, "last7Days");
    apply(last30, "last30Days");
    for (const g of pending) propertyRow(g.propertyId).pendingPayments = g._count._all;
    for (const g of refunded) {
      const row = propertyRow(g.propertyId);
      row.refundedLast30Days = { total: Number(g._sum.amount ?? 0), count: g._count._all };
    }

    const rows = [...properties.values()];
    for (const row of rows) row.byBusinessUnit.sort((a, b) => b.last30Days.total - a.last30Days.total);
    const sum = (key: "today" | "last7Days" | "last30Days" | "refundedLast30Days"): MoneyWindow =>
      rows.reduce((acc, r) => ({ total: acc.total + r[key].total, count: acc.count + r[key].count }), EMPTY_WINDOW());

    return {
      basis: {
        metric: "completed_payments" as const,
        label: "Collected (completed payments)",
        description:
          "Sum of completed payments recorded at the branch, all Business Units, by payment record date (UTC). Cash basis: not accrual revenue; refunded payments are excluded and listed separately; card/M-Pesa payments are dated when started, not when settled.",
        timezone: "UTC",
      },
      generatedAt: now.toISOString(),
      scope: { propertyId: propertyId ?? null },
      windows: {
        today: { from: startOfToday.toISOString(), to: now.toISOString() },
        last7Days: { from: sevenDaysAgo.toISOString(), to: now.toISOString() },
        last30Days: { from: thirtyDaysAgo.toISOString(), to: now.toISOString() },
      },
      totals: {
        today: sum("today"),
        last7Days: sum("last7Days"),
        last30Days: sum("last30Days"),
        refundedLast30Days: sum("refundedLast30Days"),
        pendingPayments: rows.reduce((acc, r) => acc + r.pendingPayments, 0),
      },
      byProperty: rows,
    };
  });
}
