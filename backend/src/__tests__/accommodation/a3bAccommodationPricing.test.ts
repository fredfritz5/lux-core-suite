import { AccommodationRateBasis, Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { applyAgreedPricing, flatTotalBreakdown, priceAccommodationStay, AccommodationPricingError } from "../../modules/accommodation/accommodationPricing.js";

const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

function plan(overrides: Partial<{
  basis: AccommodationRateBasis;
  minStayNights: number | null;
  maxStayNights: number | null;
  weeklyRemainderNightlyAmount: Prisma.Decimal | null;
}> = {}) {
  return {
    basis: AccommodationRateBasis.NIGHTLY,
    currency: "KES",
    minStayNights: null,
    maxStayNights: null,
    weeklyRemainderNightlyAmount: null,
    ...overrides,
  };
}

function rule(input: {
  id: string;
  amount: string;
  startDate: string;
  endDate?: string | null;
  daysOfWeek?: number;
  priority?: number;
}) {
  return {
    id: input.id,
    tenantId: "tenant-a",
    propertyId: "property-a",
    ratePlanId: "plan-a",
    startDate: date(input.startDate),
    endDate: input.endDate ? date(input.endDate) : null,
    daysOfWeek: input.daysOfWeek ?? 127,
    amount: new Prisma.Decimal(input.amount),
    priority: input.priority ?? 0,
    createdAt: date("2026-01-01"),
    updatedAt: date("2026-01-01"),
  };
}

describe("A3b accommodation pricing arithmetic", () => {
  it("prices nightly stays by date and weekday, excluding checkout", () => {
    const result = priceAccommodationStay({
      plan: plan(),
      rules: [
        rule({ id: "weekday", amount: "100.10", startDate: "2026-10-01", daysOfWeek: 31 }),
        rule({ id: "weekend", amount: "150.25", startDate: "2026-10-01", daysOfWeek: 96 }),
      ],
      checkIn: date("2026-10-23"), // Friday
      checkOut: date("2026-10-26"), // Monday: not charged
    });

    expect(result.nights).toBe(3);
    expect(result.subtotal.toFixed(2)).toBe("400.60");
    expect(result.lines.map((line) => line.amount.toFixed(2))).toEqual(["100.10", "150.25", "150.25"]);
  });

  it("uses the higher-priority seasonal rule without combining it with base price", () => {
    const result = priceAccommodationStay({
      plan: plan(),
      rules: [
        rule({ id: "base", amount: "100", startDate: "2026-12-01", endDate: "2027-01-01" }),
        rule({ id: "season", amount: "180", startDate: "2026-12-24", endDate: "2026-12-27", priority: 10 }),
      ],
      checkIn: date("2026-12-23"),
      checkOut: date("2026-12-27"),
    });

    expect(result.subtotal.toFixed(2)).toBe("640.00");
    expect(result.lines.map((line) => line.ratePriceId)).toEqual(["base", "season", "season", "season"]);
  });

  it("prices full weekly blocks and rejects an unconfigured remainder", () => {
    const weeklyPlan = plan({ basis: AccommodationRateBasis.WEEKLY });
    const rules = [rule({ id: "week", amount: "700.00", startDate: "2026-10-01" })];

    expect(priceAccommodationStay({ plan: weeklyPlan, rules, checkIn: date("2026-10-05"), checkOut: date("2026-10-12") }).subtotal.toFixed(2)).toBe("700.00");
    expect(() => priceAccommodationStay({ plan: weeklyPlan, rules, checkIn: date("2026-10-05"), checkOut: date("2026-10-13") })).toThrowError(
      expect.objectContaining<Partial<AccommodationPricingError>>({ code: "WEEKLY_REMAINDER_UNDEFINED" }),
    );
  });

  it("rejects a rate change in the middle of a weekly unit", () => {
    expect(() => priceAccommodationStay({
      plan: plan({ basis: AccommodationRateBasis.WEEKLY, weeklyRemainderNightlyAmount: new Prisma.Decimal("100") }),
      rules: [
        rule({ id: "base", amount: "700", startDate: "2026-10-01", endDate: "2026-10-08" }),
        rule({ id: "season", amount: "800", startDate: "2026-10-08", priority: 5 }),
      ],
      checkIn: date("2026-10-05"),
      checkOut: date("2026-10-12"),
    })).toThrowError(expect.objectContaining<Partial<AccommodationPricingError>>({ code: "RATE_CHANGE_INSIDE_WEEK" }));
  });

  it("prorates calendar months by their actual day count, including leap February", () => {
    const result = priceAccommodationStay({
      plan: plan({ basis: AccommodationRateBasis.MONTHLY }),
      rules: [
        rule({ id: "february", amount: "2900", startDate: "2024-02-01", endDate: "2024-03-01" }),
        rule({ id: "march", amount: "3100", startDate: "2024-03-01", endDate: "2024-04-01" }),
      ],
      checkIn: date("2024-02-28"),
      checkOut: date("2024-03-02"),
    });

    expect(result.nights).toBe(3);
    expect(result.subtotal.toFixed(2)).toBe("300.00");
    expect(result.lines.map((line) => line.amount.toFixed(2))).toEqual(["200.00", "100.00"]);
  });

  it("rejects missing date coverage and stay-length violations", () => {
    expect(() => priceAccommodationStay({ plan: plan(), rules: [], checkIn: date("2026-10-01"), checkOut: date("2026-10-02") })).toThrowError(
      expect.objectContaining<Partial<AccommodationPricingError>>({ code: "RATE_NOT_FOUND" }),
    );
    expect(() => priceAccommodationStay({
      plan: plan({ minStayNights: 2 }),
      rules: [rule({ id: "base", amount: "100", startDate: "2026-10-01" })],
      checkIn: date("2026-10-01"),
      checkOut: date("2026-10-02"),
    })).toThrowError(expect.objectContaining<Partial<AccommodationPricingError>>({ code: "MINIMUM_STAY_NOT_MET" }));
  });
});

describe("AC-S3 flexible pricing: partial periods and agreed prices", () => {
  const monthly = (checkIn: string, checkOut: string) => priceAccommodationStay({
    plan: plan({ basis: AccommodationRateBasis.MONTHLY }),
    rules: [rule({ id: "m", amount: "31000", startDate: "2026-01-01" })],
    checkIn: date(checkIn),
    checkOut: date(checkOut),
  });

  it("a partial month is prorated over that month's real number of days, never an assumed 30", () => {
    expect(monthly("2026-03-01", "2026-03-16").subtotal.toFixed(2)).toBe("15000.00");
    expect(monthly("2026-02-01", "2026-02-15").subtotal.toFixed(2)).toBe("15500.00");
    expect(monthly("2026-03-01", "2026-04-01").subtotal.toFixed(2)).toBe("31000.00");
  });

  it("a stay across two months is two lines, each over its own month length", () => {
    const priced = monthly("2026-01-25", "2026-02-05");
    expect(priced.lines.map((line) => line.amount.toFixed(2))).toEqual(["7000.00", "4428.57"]);
  });

  it("a weekly plan refuses leftover nights unless a nightly remainder price is approved", () => {
    expect(() => priceAccommodationStay({
      plan: plan({ basis: AccommodationRateBasis.WEEKLY }),
      rules: [rule({ id: "w", amount: "21000", startDate: "2026-01-01" })],
      checkIn: date("2026-10-01"),
      checkOut: date("2026-10-11"),
    })).toThrowError(expect.objectContaining<Partial<AccommodationPricingError>>({ code: "WEEKLY_REMAINDER_UNDEFINED" }));
    const priced = priceAccommodationStay({
      plan: plan({ basis: AccommodationRateBasis.WEEKLY, weeklyRemainderNightlyAmount: new Prisma.Decimal("3500") }),
      rules: [rule({ id: "w", amount: "21000", startDate: "2026-01-01" })],
      checkIn: date("2026-10-01"),
      checkOut: date("2026-10-11"),
    });
    expect(priced.subtotal.toFixed(2)).toBe("31500.00");
  });

  it("a flat agreed total is one room line for exactly the quoted dates", () => {
    const flat = flatTotalBreakdown({ plan: plan(), checkIn: date("2026-10-01"), checkOut: date("2026-10-15"), amount: new Prisma.Decimal("50000") });
    expect(flat.nights).toBe(14);
    expect(flat.lines).toHaveLength(1);
    expect(flat.lines[0].ratePriceId).toBeNull();
    const { priced, snapshot } = applyAgreedPricing(flat, { kind: "FLAT_TOTAL", amount: "50000", reason: "Two-week contract" }, new Prisma.Decimal("63000"));
    expect(priced.subtotal.toFixed(2)).toBe("50000.00");
    expect(snapshot).toMatchObject({ kind: "FLAT_TOTAL", reason: "Two-week contract", rateCardSubtotal: "63000.00", agreedSubtotal: "50000.00" });
  });

  const nightly = () => priceAccommodationStay({
    plan: plan(),
    rules: [rule({ id: "n", amount: "1000", startDate: "2026-01-01" })],
    checkIn: date("2026-10-01"),
    checkOut: date("2026-10-04"),
  });

  it("a negotiated percentage keeps the room lines adding up to the reduced total", () => {
    const { priced, snapshot } = applyAgreedPricing(nightly(), { kind: "NEGOTIATED", percentOff: "10", reason: "Repeat guest" }, null);
    expect(priced.subtotal.toFixed(2)).toBe("2700.00");
    expect(priced.lines.reduce((sum, line) => sum.plus(line.amount), new Prisma.Decimal(0)).toFixed(2)).toBe("2700.00");
    expect(snapshot).toMatchObject({ rateCardSubtotal: "3000.00", agreedSubtotal: "2700.00", percentOff: "10", amountOff: null });
  });

  it("a negotiated fixed amount that does not divide evenly still adds up to the cent", () => {
    const { priced } = applyAgreedPricing(nightly(), { kind: "NEGOTIATED", amountOff: "100.01", reason: "Goodwill" }, null);
    expect(priced.subtotal.toFixed(2)).toBe("2899.99");
    expect(priced.lines.reduce((sum, line) => sum.plus(line.amount), new Prisma.Decimal(0)).toFixed(2)).toBe("2899.99");
  });

  it("refuses a missing reason, both or neither reduction, and a reduction larger than the price", () => {
    const code = (input: Parameters<typeof applyAgreedPricing>[1]) => {
      try { applyAgreedPricing(nightly(), input, null); return "none"; } catch (error) { return (error as AccommodationPricingError).code; }
    };
    expect(code({ kind: "NEGOTIATED", percentOff: "10", reason: " " })).toBe("AGREED_PRICE_REASON_REQUIRED");
    expect(code({ kind: "NEGOTIATED", percentOff: "10", amountOff: "5", reason: "Both" })).toBe("NEGOTIATION_INVALID");
    expect(code({ kind: "NEGOTIATED", reason: "Neither" })).toBe("NEGOTIATION_INVALID");
    expect(code({ kind: "NEGOTIATED", percentOff: "101", reason: "Too much" })).toBe("NEGOTIATION_INVALID");
    expect(code({ kind: "NEGOTIATED", amountOff: "3000.01", reason: "Too much" })).toBe("NEGOTIATION_INVALID");
  });
});
