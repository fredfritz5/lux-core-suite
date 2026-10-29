// Reusable timezone arithmetic for the whole backend. Every Business Unit that needs "what local date/time is it at this
// property" must call this module instead of doing its own getUTC*/setHours maths.
//
// Rules:
//   * Time zones are IANA identifiers (Africa/Nairobi, Europe/London, America/New_York ...), never fixed offsets: offsets
//     change with daylight saving, so a stored offset is wrong half the year in many regions.
//   * An INSTANT (a JS Date, UTC underneath) is what gets stored. A "local calendar date" is derived from an instant plus
//     a zone, as a plain 'YYYY-MM-DD' string (no time, no zone, so it cannot drift when passed around).
//   * A local day is not always 24 hours (23 or 25 across daylight-saving changes, and some zones skip or repeat midnight).
//     Day boundaries are therefore FOUND from the zone rules, never computed as "date + 24h".
//   * Nothing here assumes a country. There is no default zone.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
// Looks like an IANA id (Area/Location[/Sub]) or UTC; the real check is that the runtime's tz database accepts it.
const IANA_SHAPE = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/;

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    formatters.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(timeZone: unknown): timeZone is string {
  if (typeof timeZone !== "string" || timeZone.length === 0 || timeZone.length > 64) return false;
  if (timeZone !== "UTC" && !IANA_SHAPE.test(timeZone)) return false; // rejects "+03:00", "EAT", "GMT+3" style inputs
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

export function assertTimeZone(timeZone: unknown): string {
  if (!isValidTimeZone(timeZone)) throw new RangeError(`Not a valid IANA time zone: ${String(timeZone)}`);
  return timeZone;
}

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function localParts(instant: Date, timeZone: string): LocalParts {
  const parts = formatterFor(assertTimeZone(timeZone)).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") };
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

// 'YYYY-MM-DD' — the local calendar date at this instant in this zone.
export function localDateString(instant: Date, timeZone: string): string {
  const p = localParts(instant, timeZone);
  return `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`;
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

// Pure calendar arithmetic on 'YYYY-MM-DD' (no zone involved, so no daylight-saving effect).
export function addDays(date: string, days: number): string {
  if (!isCalendarDate(date)) throw new RangeError(`Not a calendar date: ${date}`);
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  const f = from.split("-").map(Number);
  const t = to.split("-").map(Number);
  return Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(f[0], f[1] - 1, f[2])) / 86_400_000);
}

const dateKey = (p: { year: number; month: number; day: number }) => p.year * 10_000 + p.month * 100 + p.day;
const MIN = 60_000;

// The first instant at which the local calendar date in `timeZone` is `date` (or later, if that date does not exist in the
// zone - a whole skipped day). For a zone that skips midnight on a daylight-saving change (e.g. 00:00 -> 01:00) the day
// therefore starts at 01:00, which is the first real moment of that date.
export function startOfLocalDay(date: string, timeZone: string): Date {
  if (!isCalendarDate(date)) throw new RangeError(`Not a calendar date: ${date}`);
  assertTimeZone(timeZone);
  const [y, m, d] = date.split("-").map(Number);
  const target = dateKey({ year: y, month: m, day: d });
  const anchor = Date.UTC(y, m - 1, d); // UTC midnight of that date; local midnight is within [-14h, +12h] of it
  // Coarse scan (15 minutes) from well before to well after, taking the first instant on/after the target date.
  let found = -1;
  for (let t = anchor - 15 * 60 * MIN; t <= anchor + 15 * 60 * MIN; t += 15 * MIN) {
    if (dateKey(localParts(new Date(t), timeZone)) >= target) {
      found = t;
      break;
    }
  }
  if (found < 0) throw new RangeError(`Could not locate the start of ${date} in ${timeZone}`);
  // Refine to the exact minute (zone changes happen on minute boundaries).
  let t = found;
  for (let i = 0; i < 15 && dateKey(localParts(new Date(t - MIN), timeZone)) >= target; i++) t -= MIN;
  return new Date(t);
}

export interface LocalDayBounds {
  date: string;
  start: Date; // inclusive
  end: Date; // exclusive: the start of the next local date
  hours: number; // 24 normally; 23/25 across daylight-saving changes
}

export function localDayBounds(date: string, timeZone: string): LocalDayBounds {
  const start = startOfLocalDay(date, timeZone);
  const end = startOfLocalDay(addDays(date, 1), timeZone);
  return { date, start, end, hours: (end.getTime() - start.getTime()) / (60 * MIN) };
}
