import { describe, expect, test } from "bun:test";
import { localDateIso, todaysMovements, type StayRow } from "../../src/lib/accommodation/overview";

const stay = (status: StayRow["status"], checkIn: string, checkOut: string): StayRow => ({ status, checkIn, checkOut });

describe("Accommodation overview numbers (AC-S3)", () => {
  const today = "2026-11-03";

  test("arrivals are confirmed or checking-in stays that start today", () => {
    const rows = [stay("CONFIRMED", "2026-11-03", "2026-11-05"), stay("CHECKING_IN", "2026-11-03T00:00:00.000Z", "2026-11-04"), stay("CONFIRMED", "2026-11-04", "2026-11-06")];
    expect(todaysMovements(rows, today).arrivals).toBe(2);
  });

  test("in-house, departures today and overdue check-outs come from checked-in stays only", () => {
    const rows = [
      stay("CHECKED_IN", "2026-11-01", "2026-11-03"),
      stay("CHECKED_IN", "2026-11-02", "2026-11-05"),
      stay("CHECKED_IN", "2026-10-28", "2026-11-01"),
      stay("CHECKED_OUT", "2026-10-30", "2026-11-03"),
      stay("CANCELLED", "2026-11-03", "2026-11-05"),
      stay("NO_SHOW", "2026-11-03", "2026-11-05"),
    ];
    expect(todaysMovements(rows, today)).toEqual({ arrivals: 0, departures: 1, inHouse: 3, overdueCheckOuts: 1 });
  });

  test("no stays gives zeros, never NaN", () => {
    expect(todaysMovements([], today)).toEqual({ arrivals: 0, departures: 0, inHouse: 0, overdueCheckOuts: 0 });
  });

  test("today is the local calendar date, zero-padded", () => {
    expect(localDateIso(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(localDateIso(new Date(2026, 10, 3, 0, 1))).toBe("2026-11-03");
  });
});
