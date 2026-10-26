import { z } from "zod";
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
  ratePriceId: string | null;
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

/**
 * A price the manager agreed with the guest instead of the plain rate-card result. It never changes the rate plan; it
 * only changes what one quote charges, and the reason is kept in the quote's snapshot and audit trail.
 *
 *  - FLAT_TOTAL: one agreed amount for exactly the quoted dates, whatever the rate card would have said.
 *  - NEGOTIATED: a percentage or a fixed amount taken off the rate-card result (never below zero).
 */
export type AgreedPricing =
  | { kind: "FLAT_TOTAL"; amount: string; reason: string }
  | { kind: "NEGOTIATED"; percentOff?: string; amountOff?: string; reason: string };

export interface AgreedPricingSnapshot {
  kind: AgreedPricing["kind"];
  reason: string;
  rateCardSubtotal: string | null;
  agreedSubtotal: string;
  percentOff: string | null;
  amountOff: string | null;
}

export function flatTotalBreakdown(input: { plan: Pick<AccommodationRatePlan, "basis" | "currency">; checkIn: Date; checkOut: Date; amount: Prisma.Decimal }): AccommodationPriceBreakdown {
  const start = toUtcDateOnly(input.checkIn);
  const end = toUtcDateOnly(input.checkOut);
  const nights = nightsBetweenDates(start, end);
  if (nights < 1) throw new AccommodationPricingError("INVALID_DATE_RANGE", "Check-out must be after check-in.");
  const amount = roundMoney(input.amount);
  return {
    currency: input.plan.currency, basis: input.plan.basis, nights, subtotal: amount,
    lines: [{ kind: "ROOM", basis: input.plan.basis, description: `Agreed price — ${formatDate(start)} to ${formatDate(end)}`, startDate: start, endDate: end, amount, ratePriceId: null }],
  };
}

function cleanReason(reason: string): string {
  const trimmed = reason.trim();
  if (trimmed.length < 3) throw new AccommodationPricingError("AGREED_PRICE_REASON_REQUIRED", "Write a short reason for the agreed price.");
  return trimmed.slice(0, 300);
}

/**
 * Returns the stay's price after the agreement. For NEGOTIATED the reduced total is spread over the existing room lines in
 * proportion (the last line absorbs the rounding), so every downstream consumer keeps seeing ordinary ROOM lines that add up.
 */
export function applyAgreedPricing(priced: AccommodationPriceBreakdown, agreed: AgreedPricing, rateCardSubtotal: Prisma.Decimal | null): { priced: AccommodationPriceBreakdown; snapshot: AgreedPricingSnapshot } {
  const reason = cleanReason(agreed.reason);
  if (agreed.kind === "FLAT_TOTAL") {
    return { priced, snapshot: { kind: agreed.kind, reason, rateCardSubtotal: rateCardSubtotal?.toFixed(2) ?? null, agreedSubtotal: priced.subtotal.toFixed(2), percentOff: null, amountOff: null } };
  }
  const hasPercent = agreed.percentOff !== undefined && agreed.percentOff !== "";
  const hasAmount = agreed.amountOff !== undefined && agreed.amountOff !== "";
  if (hasPercent === hasAmount) throw new AccommodationPricingError("NEGOTIATION_INVALID", "Give either a percentage off or an amount off, not both.");
  const subtotal = priced.subtotal;
  let off: Prisma.Decimal;
  if (hasPercent) {
    const percent = new Prisma.Decimal(agreed.percentOff!);
    if (percent.lessThanOrEqualTo(0) || percent.greaterThan(100)) throw new AccommodationPricingError("NEGOTIATION_INVALID", "The percentage off must be above 0 and at most 100.");
    off = roundMoney(subtotal.times(percent).div(100));
  } else {
    off = roundMoney(new Prisma.Decimal(agreed.amountOff!));
    if (off.lessThanOrEqualTo(0)) throw new AccommodationPricingError("NEGOTIATION_INVALID", "The amount off must be above 0.");
  }
  if (off.greaterThan(subtotal)) throw new AccommodationPricingError("NEGOTIATION_INVALID", "The reduction cannot be more than the room price.");
  const target = subtotal.minus(off);
  let allocated = ZERO;
  const lines = priced.lines.map((line, index) => {
    const amount = index === priced.lines.length - 1 ? target.minus(allocated) : roundMoney(subtotal.isZero() ? ZERO : line.amount.times(target).div(subtotal));
    allocated = allocated.plus(amount);
    return { ...line, amount };
  });
  return {
    priced: { ...priced, subtotal: target, lines },
    snapshot: { kind: agreed.kind, reason, rateCardSubtotal: subtotal.toFixed(2), agreedSubtotal: target.toFixed(2), percentOff: hasPercent ? agreed.percentOff! : null, amountOff: hasAmount ? off.toFixed(2) : null },
  };
}

export const agreedPricingSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("FLAT_TOTAL"), amount: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), reason: z.string().trim().min(3).max(300) }),
  z.object({ kind: z.literal("NEGOTIATED"), percentOff: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/).optional(), amountOff: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/).optional(), reason: z.string().trim().min(3).max(300) }),
]);
