import type { Prisma, AccommodationOperatingModel } from "@prisma/client";
import { todayUtcDate } from "./stayDates.js";

// P2 Package 1 — "does anything already commit this inventory from today
// onward?" Used to refuse configuration changes that would strand an
// existing commitment (disabling a model, deactivating a building).
//
// Since commit 2 (A3a) this reads the canonical occupancy source, the
// unified ledger (unit_occupancy): reservation stays, holds, blocks and
// (from A5) tenancies alike. Before A3a it read reservations directly; the
// ledger contains a blocking row for every blocking reservation (verified by
// the backfill check and hc_occupancy_consistency_report), so the answer for
// reservations is unchanged.

export interface FutureCommitment {
  kind: string;
  roomId: string;
  startDate: Date;
  endDate: Date | null;
  // Model the commitment was sold under. Reservation stays carry no model
  // yet (Reservation.operatingModel arrives with rate plans in A3b/A4) and
  // are reported as null = "hospitality stay, model not recorded".
  operatingModel: AccommodationOperatingModel | null;
}

export async function findFutureCommitments(
  tx: Prisma.TransactionClient,
  where: { propertyId?: string; roomIds?: string[] },
  from: Date = todayUtcDate(),
): Promise<FutureCommitment[]> {
  const rows = await tx.unitOccupancy.findMany({
    where: {
      ...(where.propertyId ? { propertyId: where.propertyId } : {}),
      // Unit-level questions include component rows (a whole-parent stay
      // occupies its components); property-level questions count each
      // commitment once (its direct row).
      ...(where.roomIds ? { roomId: { in: where.roomIds } } : { componentOf: null }),
      blocking: true,
      OR: [{ endDate: null }, { endDate: { gt: from } }],
    },
    orderBy: { startDate: "asc" },
  });
  // A hold past its expiry no longer commits anything (it is released by
  // the next writer or the sweeper); do not let it block configuration.
  const holdIds = rows.filter((r) => r.kind === "HOLD").map((r) => r.sourceId);
  const expired = new Set(
    holdIds.length
      ? (await tx.inventoryHold.findMany({ where: { id: { in: holdIds }, expiresAt: { lte: new Date() } }, select: { id: true } })).map((h) => h.id)
      : [],
  );
  return rows
    .filter((r) => !(r.kind === "HOLD" && expired.has(r.sourceId)))
    .map((r) => ({ kind: r.kind, roomId: r.roomId, startDate: r.startDate, endDate: r.endDate, operatingModel: r.operatingModel }));
}
