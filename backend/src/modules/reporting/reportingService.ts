import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";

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
