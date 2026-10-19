import type { Prisma, AccommodationOperatingModel } from "@prisma/client";
import { todayUtcDate } from "./stayDates.js";

// P2 Package 1 — "does anything already commit this inventory from today
// onward?" Used to refuse configuration changes that would strand an
// existing commitment (disabling a model, deactivating a building).
//
// Commit 1 (before the unified occupancy ledger exists): the only
// commitment record is the Reservation, so this reads reservations in the
// statuses the existing no_overlapping_reservations constraint treats as
// occupying (CONFIRMED / CHECKING_IN / CHECKED_IN) whose stay has not ended.

export interface FutureCommitment {
  kind: string;
  roomId: string;
  startDate: Date;
  endDate: Date | null;
  // Model the commitment was sold under. Reservations carry no model yet
  // (Reservation.operatingModel arrives with rate plans in A3b/A4), so
  // reservation stays are reported as null = "hospitality stay, model not
  // recorded".
  operatingModel: AccommodationOperatingModel | null;
}

const BLOCKING_RESERVATION_STATUSES = ["CONFIRMED", "CHECKING_IN", "CHECKED_IN"] as const;

export async function findFutureCommitments(
  tx: Prisma.TransactionClient,
  where: { propertyId?: string; roomIds?: string[] },
  from: Date = todayUtcDate(),
): Promise<FutureCommitment[]> {
  const reservations = await tx.reservation.findMany({
    where: {
      ...(where.propertyId ? { propertyId: where.propertyId } : {}),
      ...(where.roomIds ? { roomId: { in: where.roomIds } } : {}),
      status: { in: [...BLOCKING_RESERVATION_STATUSES] },
      checkOut: { gt: from },
    },
    select: { roomId: true, checkIn: true, checkOut: true },
    orderBy: { checkIn: "asc" },
  });
  return reservations.map((r) => ({
    kind: "RESERVATION_STAY",
    roomId: r.roomId,
    startDate: r.checkIn,
    endDate: r.checkOut,
    operatingModel: null,
  }));
}
