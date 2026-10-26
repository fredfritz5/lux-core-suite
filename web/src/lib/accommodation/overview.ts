import type { ReservationStatus } from "@/lib/api/types";

// AC-S3 — the numbers on the Accommodation Overview, as a pure function (unit-tested in tests/accommodation/overview.test.ts).
// Input is the guest-free operational summary the server already provides: status and stay dates only.

export interface StayRow {
  status: ReservationStatus;
  checkIn: string; // ISO date or timestamp; only the date part (YYYY-MM-DD) is used
  checkOut: string;
}

export interface TodaysMovements {
  arrivals: number; // due to arrive today and not yet checked in
  departures: number; // checked in and due to leave today
  inHouse: number; // checked in right now
  overdueCheckOuts: number; // checked in, but the departure date has already passed
}

const day = (value: string) => value.slice(0, 10);

// The browser's own calendar date as YYYY-MM-DD (not UTC), so "today" is the hotel's today.
export function localDateIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function todaysMovements(rows: readonly StayRow[], today: string): TodaysMovements {
  const result: TodaysMovements = { arrivals: 0, departures: 0, inHouse: 0, overdueCheckOuts: 0 };
  for (const row of rows) {
    if (row.status === "CONFIRMED" || row.status === "CHECKING_IN") {
      if (day(row.checkIn) === today) result.arrivals += 1;
    } else if (row.status === "CHECKED_IN") {
      result.inHouse += 1;
      if (day(row.checkOut) === today) result.departures += 1;
      else if (day(row.checkOut) < today) result.overdueCheckOuts += 1;
    }
  }
  return result;
}

// The room price of a booking as the list shows it: the accepted or agreed price lines when the booking has them,
// otherwise the room type's price for each night.
export function roomTotal(reservation: { room?: { roomType?: { basePrice?: string | number } | null } | null; accommodationRateLines?: { amount: string | number }[] }, nights: number): number {
  const lines = reservation.accommodationRateLines;
  if (lines && lines.length > 0) return lines.reduce((sum, line) => sum + Number(line.amount), 0);
  return Number(reservation.room?.roomType?.basePrice ?? 0) * nights;
}
