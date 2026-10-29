import { describe, it, expect } from "vitest";
import { addDays, daysBetween, isCalendarDate, isValidTimeZone, localDateString, localDayBounds, startOfLocalDay } from "../../shared/time/zonedTime.js";

// Pure unit tests (no database): the timezone arithmetic every Business Unit will share.
describe("zonedTime", () => {
  it("accepts IANA identifiers and rejects fixed offsets, abbreviations and junk", () => {
    for (const ok of ["Africa/Nairobi", "Europe/London", "America/New_York", "America/Argentina/Buenos_Aires", "Asia/Kolkata", "Pacific/Auckland", "UTC"]) expect(isValidTimeZone(ok), ok).toBe(true);
    for (const bad of ["", "+03:00", "EAT", "GMT+3", "Nairobi", "Africa/Nowhere", "Africa/Nairobi; DROP", 5, null, undefined, "a".repeat(80)]) expect(isValidTimeZone(bad), String(bad)).toBe(false);
  });

  it("the same instant is a different local date in different zones (nothing assumes Kenya)", () => {
    const instant = new Date("2026-10-30T22:30:00Z");
    expect(localDateString(instant, "Africa/Nairobi")).toBe("2026-10-31"); // UTC+3 -> 01:30 next day
    expect(localDateString(instant, "UTC")).toBe("2026-10-30");
    expect(localDateString(instant, "America/Los_Angeles")).toBe("2026-10-30");
    expect(localDateString(instant, "Pacific/Auckland")).toBe("2026-10-31");
    expect(localDateString(instant, "Pacific/Kiritimati")).toBe("2026-10-31"); // UTC+14
  });

  it("calendar arithmetic is pure and validates real dates", () => {
    expect(isCalendarDate("2028-02-29")).toBe(true);
    expect(isCalendarDate("2027-02-29")).toBe(false);
    expect(isCalendarDate("2026-13-01")).toBe(false);
    expect(isCalendarDate("2026-1-1")).toBe(false);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(daysBetween("2026-10-28", "2026-10-31")).toBe(3);
  });

  it("a fixed-offset zone has 24-hour days with local midnight at the expected UTC instant", () => {
    const b = localDayBounds("2026-10-31", "Africa/Nairobi");
    expect(b.start.toISOString()).toBe("2026-10-30T21:00:00.000Z");
    expect(b.end.toISOString()).toBe("2026-10-31T21:00:00.000Z");
    expect(b.hours).toBe(24);
  });

  it("daylight saving: a spring-forward day is 23 hours and an autumn day is 25 (New York 2026)", () => {
    const spring = localDayBounds("2026-03-08", "America/New_York");
    expect(spring.hours).toBe(23);
    expect(spring.start.toISOString()).toBe("2026-03-08T05:00:00.000Z"); // EST, UTC-5
    expect(spring.end.toISOString()).toBe("2026-03-09T04:00:00.000Z"); // EDT, UTC-4
    const autumn = localDayBounds("2026-11-01", "America/New_York");
    expect(autumn.hours).toBe(25);
    // either side of the change behaves normally
    expect(localDayBounds("2026-03-07", "America/New_York").hours).toBe(24);
    expect(localDayBounds("2026-11-02", "America/New_York").hours).toBe(24);
  });

  it("European and southern-hemisphere changes (London, Auckland) are found from the zone rules", () => {
    expect(localDayBounds("2026-03-29", "Europe/London").hours).toBe(23);
    expect(localDayBounds("2026-10-25", "Europe/London").hours).toBe(25);
    expect(localDayBounds("2026-09-27", "Pacific/Auckland").hours).toBe(23); // spring forward in the south
    expect(localDayBounds("2026-04-05", "Pacific/Auckland").hours).toBe(25);
  });

  it("a zone whose change skips local midnight starts that day at the first real moment (Havana 2026-03-08: 00:00 -> 01:00)", () => {
    const b = localDayBounds("2026-03-08", "America/Havana");
    expect(localDateString(b.start, "America/Havana")).toBe("2026-03-08");
    expect(localDateString(new Date(b.start.getTime() - 60_000), "America/Havana")).toBe("2026-03-07");
    expect(b.hours).toBe(23);
  });

  it("start-of-day round-trips: the instant maps back to that date, and one minute earlier is the previous date", () => {
    for (const [date, zone] of [["2026-06-15", "Africa/Nairobi"], ["2026-03-08", "America/New_York"], ["2026-11-01", "America/New_York"], ["2026-12-31", "Pacific/Kiritimati"], ["2026-01-01", "Pacific/Pago_Pago"]] as const) {
      const start = startOfLocalDay(date, zone);
      expect(localDateString(start, zone), `${date} ${zone}`).toBe(date);
      expect(localDateString(new Date(start.getTime() - 60_000), zone), `${date} ${zone} -1m`).toBe(addDays(date, -1));
    }
  });

  it("rejects invalid input instead of guessing", () => {
    expect(() => startOfLocalDay("2026-02-30", "UTC")).toThrow();
    expect(() => startOfLocalDay("2026-02-01", "Mars/Olympus")).toThrow();
    expect(() => localDateString(new Date(), "+03:00")).toThrow();
  });
});
