import type { Prisma } from "@prisma/client";

// WP-7 (2026-09-28) — the single choke point every financial calculation
// over an *existing* reservation's room charge must go through. Never
// inline `reservation.bookedRoomRate ?? roomType.basePrice` anywhere
// else — see the WP-7 report's own "do not scatter the fallback"
// section for why: a second, independently-written copy of this
// fallback is exactly how the two would eventually drift apart.
//
// bookedRoomRate is the trusted, server-derived snapshot taken once, at
// booking time, by createReservation (reservationService.ts) — never
// client-suppliable. It is only ever null for a reservation created
// before this field existed; for those legacy rows there is no
// immutable historical evidence anywhere in this schema to reconstruct
// the real agreed rate from (see the report's legacy-data section), so
// this falls back to the room type's *current* basePrice — the exact
// same value every calculation already used for these rows before this
// change. A legacy reservation's accuracy is therefore never made
// worse by WP-7; only reservations booked from here on gain the real,
// drift-proof guarantee.
export function getEffectiveRoomRate(
  reservation: { bookedRoomRate: Prisma.Decimal | null },
  roomType: { basePrice: Prisma.Decimal },
): number {
  return Number(reservation.bookedRoomRate ?? roomType.basePrice);
}
