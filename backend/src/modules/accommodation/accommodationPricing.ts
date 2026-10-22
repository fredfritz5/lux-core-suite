import { AccommodationRateBasis, Prisma, type AccommodationRatePrice, type AccommodationRatePlan } from "@prisma/client";
import { addDays, formatDate, nightsBetweenDates, toUtcDateOnly } from "./stayDates.js";

export class AccommodationPricingError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface AccommodationPriceLine {
  kind: "ROOM";
  basis: AccommodationRateBasis;
  description: string;
  startDate: Date;
  endDate: Date;
  serviceDate?: Date;
  amount: Prisma.Decimal;
  ratePriceId: string;
}

export interface AccommodationPriceBreakdown {
  currency: string;
  basis: AccommodationRateBasis;
  nights: number;
  subtotal: Prisma.Decimal;
  lines: AccommodationPriceLine[];
}

type RatePlanPricingFields = Pick<
  AccommodationRatePlan,
  "basis" | "currency" | "minStayNights" | "maxStayNights" | "weeklyRemainderNightlyAmount"
>;

const ZERO = new Prisma.Decimal(0);

function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

function weekdayBit(date: Date): number {
  const day = toUtcDateOnly(date).getUTCDay();
  return day === 0 ? 64 : 1 << (day - 1);
}

function coversDate(rule: AccommodationRatePrice, date: Date): boolean {
  const day = toUtcDateOnly(date);
  return (
    rule.startDate.getTime() <= day.getTime() &&
    (!rule.endDate || day.getTime() < rule.endDate.getTime()) &&
    (rule.daysOfWeek & weekdayBit(day)) !== 0
  );
}

function rateForDate(rules: AccommodationRatePrice[], date: Date): AccommodationRatePrice {
  const matches = rules.filter((rule) => coversDate(rule, date));
  if (!matches.length) {
    throw new AccommodationPricingError("RATE_NOT_FOUND", `No rate applies on ${formatDate(date)}.`, { date: formatDate(date) });
  }
  const highestPriority = Math.max(...matches.map((rule) => rule.priority));
  const winners = matches.filter((rule) => rule.priority === highestPriority);
  if (winners.length !== 1) {
    throw new AccommodationPricingError("AMBIGUOUS_RATE", `More than one rate applies on ${formatDate(date)}.`, { date: formatDate(date) });
  }
  return winners[0];
}

function assertStayAllowed(plan: RatePlanPricingFields, nights: number): void {
  if (plan.minStayNights !== null && plan.minStayNights !== undefined && nights < plan.minStayNights) {
    throw new AccommodationPricingError("MINIMUM_STAY_NOT_MET", `This rate plan requires at least ${plan.minStayNights} nights.`, { minStayNights: plan.minStayNights, nights });
  }
  if (plan.maxStayNights !== null && plan.maxStayNights !== undefined && nights > plan.maxStayNights) {
    throw new AccommodationPricingError("MAXIMUM_STAY_EXCEEDED", `This rate plan allows at most ${plan.maxStayNights} nights.`, { maxStayNights: plan.maxStayNights, nights });
  }
}

function daysInMonth(date: Date): number {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
}

function monthLabel(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function sameRule(a: AccommodationRatePrice, b: AccommodationRatePrice): boolean {
  return a.id === b.id;
}

/**
 * Price one hospitality stay from an already tenant/property/model-validated
 * active plan. Prices are exact decimals; dates are [checkIn, checkOut), so
 * the departure date is never charged. This function intentionally does not
 * apply taxes, fees, or discounts: those need separately approved
 * accommodation configuration, which the current schema does not contain.
 */
export function priceAccommodationStay(input: {
  plan: RatePlanPricingFields;
  rules: AccommodationRatePrice[];
  checkIn: Date;
  checkOut: Date;
}): AccommodationPriceBreakdown {
  const start = toUtcDateOnly(input.checkIn);
  const end = toUtcDateOnly(input.checkOut);
  const nights = nightsBetweenDates(start, end);
  if (nights < 1) throw new AccommodationPricingError("INVALID_DATE_RANGE", "Check-out must be after check-in.");
  assertStayAllowed(input.plan, nights);
  if (input.rules.length === 0) throw new AccommodationPricingError("RATE_NOT_FOUND", "This rate plan has no date-based prices.");

  const lines: AccommodationPriceLine[] = [];
  const addLine = (from: Date, to: Date, ratePriceId: string, amount: Prisma.Decimal, description: string, serviceDate?: Date) => {
    lines.push({ kind: "ROOM", basis: input.plan.basis, description, startDate: from, endDate: to, serviceDate, ratePriceId, amount: roundMoney(amount) });
  };

  if (input.plan.basis === AccommodationRateBasis.NIGHTLY) {
    for (let date = start; date < end; date = addDays(date, 1)) {
      const rule = rateForDate(input.rules, date);
      addLine(date, addDays(date, 1), rule.id, rule.amount, `Accommodation — ${formatDate(date)}`, date);
    }
  } else if (input.plan.basis === AccommodationRateBasis.WEEKLY) {
    let cursor = start;
    while (nightsBetweenDates(cursor, end) >= 7) {
      const periodEnd = addDays(cursor, 7);
      const anchor = rateForDate(input.rules, cursor);
      for (let date = addDays(cursor, 1); date < periodEnd; date = addDays(date, 1)) {
        if (!sameRule(anchor, rateForDate(input.rules, date))) {
          throw new AccommodationPricingError("RATE_CHANGE_INSIDE_WEEK", "A weekly price rule changes within a seven-night period; split the dates into explicit weekly periods.", { periodStart: formatDate(cursor), periodEnd: formatDate(periodEnd) });
        }
      }
      addLine(cursor, periodEnd, anchor.id, anchor.amount, `Accommodation — week of ${formatDate(cursor)}`);
      cursor = periodEnd;
    }
    if (cursor < end) {
      if (!input.plan.weeklyRemainderNightlyAmount) {
        throw new AccommodationPricingError("WEEKLY_REMAINDER_UNDEFINED", "This weekly rate plan has no approved nightly remainder price.", { remainderNights: nightsBetweenDates(cursor, end) });
      }
      for (let date = cursor; date < end; date = addDays(date, 1)) {
        const rule = rateForDate(input.rules, date);
        addLine(date, addDays(date, 1), rule.id, input.plan.weeklyRemainderNightlyAmount, `Accommodation — weekly remainder ${formatDate(date)}`, date);
      }
    }
  } else {
    // Monthly hospitality price: each calendar-month portion is prorated by
    // that month's real day count. A leap February therefore uses 29 days.
    let cursor = start;
    while (cursor < end) {
      const nextMonth = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
      const segmentEnd = nextMonth < end ? nextMonth : end;
      let segmentStart = cursor;
      let currentRule = rateForDate(input.rules, cursor);
      for (let date = addDays(cursor, 1); date < segmentEnd; date = addDays(date, 1)) {
        const nextRule = rateForDate(input.rules, date);
        if (!sameRule(currentRule, nextRule)) {
          const occupiedDays = nightsBetweenDates(segmentStart, date);
          const prorated = currentRule.amount.times(occupiedDays).div(daysInMonth(segmentStart));
          addLine(segmentStart, date, currentRule.id, prorated, `Accommodation — ${monthLabel(segmentStart)}`);
          segmentStart = date;
          currentRule = nextRule;
        }
      }
      const occupiedDays = nightsBetweenDates(segmentStart, segmentEnd);
      const prorated = currentRule.amount.times(occupiedDays).div(daysInMonth(segmentStart));
      addLine(segmentStart, segmentEnd, currentRule.id, prorated, `Accommodation — ${monthLabel(segmentStart)}`);
      cursor = segmentEnd;
    }
  }

  const subtotal = roundMoney(lines.reduce((sum, line) => sum.plus(line.amount), ZERO));
  return { currency: input.plan.currency, basis: input.plan.basis, nights, subtotal, lines };
}
