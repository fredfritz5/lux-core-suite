import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";

interface RevenueByDayRow {
  day: Date;
  revenue: Prisma.Decimal | null;
  rooms: bigint;
}

export async function getDashboardReport(tenantId: string) {
  return withTenant(tenantId, async (tx) => {
    const now = new Date();
    const startOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);

    const [totalRooms, occupiedRooms, todayRevenue, revenueByDayRaw, bookingSourceRows] =
      await Promise.all([
        tx.room.count(),
        tx.room.count({ where: { status: "OCCUPIED" } }),
        tx.payment.aggregate({
          _sum: { amount: true },
          where: { status: "COMPLETED", createdAt: { gte: startOfToday, lt: startOfTomorrow } },
        }),
        tx.$queryRaw<RevenueByDayRow[]>`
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
        tx.reservation.groupBy({ by: ["source"], _count: { _all: true } }),
      ]);

    const occupancy = totalRooms > 0 ? (occupiedRooms / totalRooms) * 100 : 0;
    const revenueToday = Number(todayRevenue._sum.amount ?? 0);
    const adr = occupiedRooms > 0 ? revenueToday / occupiedRooms : 0;
    const revpar = totalRooms > 0 ? revenueToday / totalRooms : 0;

    return {
      occupancy: Math.round(occupancy * 10) / 10,
      adr: Math.round(adr * 100) / 100,
      revpar: Math.round(revpar * 100) / 100,
      revenueToday,
      totalRooms,
      occupiedRooms,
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
