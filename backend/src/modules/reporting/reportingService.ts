import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";

interface RevenueByDayRow {
  day: Date;
  revenue: Prisma.Decimal | null;
  rooms: bigint;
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
          ...(propertyId ? { reservation: { propertyId } } : {}),
        },
      }),
      propertyId
        ? tx.$queryRaw<RevenueByDayRow[]>`
            SELECT
              date_trunc('day', p."createdAt") AS day,
              SUM(p."amount") AS revenue,
              COUNT(DISTINCT r."roomId") AS rooms
            FROM "payments" p
            JOIN "reservations" r ON r."id" = p."reservationId"
            WHERE p."status" = 'COMPLETED'
              AND p."createdAt" >= NOW() - INTERVAL '7 days'
              AND r."propertyId" = ${propertyId}
            GROUP BY 1
            ORDER BY 1
          `
        : tx.$queryRaw<RevenueByDayRow[]>`
            SELECT
              date_trunc('day', p."createdAt") AS day,
              SUM(p."amount") AS revenue,
              COUNT(DISTINCT r."roomId") AS rooms
            FROM "payments" p
            JOIN "reservations" r ON r."id" = p."reservationId"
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
