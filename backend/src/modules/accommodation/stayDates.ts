// P2 Package 1 — shared date handling for accommodation stays and
// commitments. Every stay/commitment period is a half-open range of
// calendar dates [start, end): the start night is included, the end date is
// the departure day and is NOT occupied. That is exactly the "[)" semantics
// of the existing no_overlapping_reservations constraint, so a guest can
// check out of a unit on the same day the next guest checks in (same-day
// turnover).
//
// Reservation.checkIn/checkOut are Postgres DATE columns: Prisma stores the
// UTC calendar date of the JS Date it is given. All comparisons here are
// therefore made on the UTC calendar date, never on the time of day, so
// validation agrees with what is actually stored.

const DAY_MS = 24 * 60 * 60 * 1000;

export function toUtcDateOnly(value: Date): Date {
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
}

export function todayUtcDate(now: Date = new Date()): Date {
  return toUtcDateOnly(now);
}

export function addDays(date: Date, days: number): Date {
  return new Date(toUtcDateOnly(date).getTime() + days * DAY_MS);
}

export function formatDate(date: Date): string {
  return toUtcDateOnly(date).toISOString().slice(0, 10);
}

export function nightsBetweenDates(start: Date, end: Date): number {
  return Math.round((toUtcDateOnly(end).getTime() - toUtcDateOnly(start).getTime()) / DAY_MS);
}

// INV-03 — a stay must cover at least one night: checkOut strictly after
// checkIn (calendar dates). A zero-night range (checkOut = checkIn) used to
// be stored as an EMPTY Postgres daterange, which overlaps nothing and so
// silently bypassed the exclusion constraint while still being billed one
// night; an inverted range reached Postgres daterange() and failed with a
// 500. Both are now a validation error in every booking path, and a CHECK
// constraint in the database (migration 20261019110000).
export class InvalidStayDatesError extends Error {
  constructor(message = "Check-out must be at least one night after check-in.") {
    super(message);
  }
}

export function assertValidStayDates(checkIn: Date, checkOut: Date): { checkIn: Date; checkOut: Date; nights: number } {
  if (!(checkIn instanceof Date) || Number.isNaN(checkIn.getTime())) throw new InvalidStayDatesError("Check-in date is invalid.");
  if (!(checkOut instanceof Date) || Number.isNaN(checkOut.getTime())) throw new InvalidStayDatesError("Check-out date is invalid.");
  const start = toUtcDateOnly(checkIn);
  const end = toUtcDateOnly(checkOut);
  const nights = nightsBetweenDates(start, end);
  if (nights < 1) throw new InvalidStayDatesError();
  return { checkIn: start, checkOut: end, nights };
}

// Commitments that may be open-ended (an inventory block with no known end,
// a future periodic tenancy): end null = unbounded.
export function assertValidCommitmentRange(start: Date, end: Date | null | undefined): { start: Date; end: Date | null } {
  if (!(start instanceof Date) || Number.isNaN(start.getTime())) throw new InvalidStayDatesError("Start date is invalid.");
  const s = toUtcDateOnly(start);
  if (end === null || end === undefined) return { start: s, end: null };
  if (!(end instanceof Date) || Number.isNaN(end.getTime())) throw new InvalidStayDatesError("End date is invalid.");
  const e = toUtcDateOnly(end);
  if (nightsBetweenDates(s, e) < 1) throw new InvalidStayDatesError("The end date must be at least one day after the start date.");
  return { start: s, end: e };
}

// Half-open overlap test on calendar dates; null end = unbounded.
export function rangesOverlap(aStart: Date, aEnd: Date | null, bStart: Date, bEnd: Date | null): boolean {
  const as = toUtcDateOnly(aStart).getTime();
  const bs = toUtcDateOnly(bStart).getTime();
  const ae = aEnd ? toUtcDateOnly(aEnd).getTime() : Number.POSITIVE_INFINITY;
  const be = bEnd ? toUtcDateOnly(bEnd).getTime() : Number.POSITIVE_INFINITY;
  return as < be && bs < ae;
}
