import { Prisma } from "@prisma/client";
import { z } from "zod";
import { AccommodationPricingError } from "./accommodationPricing.js";

const percent = z.string().regex(/^\d{1,3}(\.\d{1,4})?$/).refine((v) => Number(v) <= 100, "Percentage cannot exceed 100.");
const amount = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
const code = z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9_-]+$/);

export const commercialPolicyRulesSchema = z.object({
  calculationOrder: z.enum(["DISCOUNT_FEE_TAX", "FEE_DISCOUNT_TAX"]),
  rounding: z.literal("HALF_UP_2DP"),
  taxes: z.array(z.object({ code, name: z.string().trim().min(1).max(80), percent, treatment: z.enum(["ADDED", "INCLUDED"]), appliesTo: z.enum(["ACCOMMODATION", "ACCOMMODATION_AND_FEES"]) })).default([]),
  fees: z.array(z.object({ code, name: z.string().trim().min(1).max(80), kind: z.enum(["FIXED_PER_STAY", "PERCENT"]), value: z.string().regex(/^\d{1,10}(\.\d{1,4})?$/), required: z.boolean().default(false), taxable: z.boolean() })).default([]),
  discounts: z.array(z.object({ code, name: z.string().trim().min(1).max(80), kind: z.enum(["FIXED", "PERCENT"]), value: z.string().regex(/^\d{1,10}(\.\d{1,4})?$/) })).default([]),
  cancellation: z.object({ summary: z.string().trim().min(1).max(1000), freeCancellationHoursBefore: z.number().int().nonnegative().optional(), refundDescription: z.string().trim().max(1000).optional() }).nullable().default(null),
  bookingDeposit: z.object({ required: z.boolean(), kind: z.enum(["FIXED", "PERCENT"]), value: amount }).nullable().default(null),
}).superRefine((rules, context) => {
  for (const [name, rows] of [["taxes", rules.taxes], ["fees", rules.fees], ["discounts", rules.discounts]] as const) {
    const seen = new Set<string>();
    rows.forEach((row, index) => {
      const normalized = row.code.toLowerCase();
      if (seen.has(normalized)) context.addIssue({ code: "custom", path: [name, index, "code"], message: `${name} codes must be unique (case-insensitive).` });
      seen.add(normalized);
    });
  }
});

export type CommercialPolicyRules = z.infer<typeof commercialPolicyRulesSchema>;

export function isIsoCurrency(value: string): boolean {
  if (!/^[A-Z]{3}$/.test(value)) return false;
  try { new Intl.NumberFormat("en", { style: "currency", currency: value }).format(0); return true; }
  catch { return false; }
}

const ZERO = new Prisma.Decimal(0);
const round = (value: Prisma.Decimal) => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export interface CommercialTotals {
  discountTotal: Prisma.Decimal;
  feeTotal: Prisma.Decimal;
  taxTotal: Prisma.Decimal;
  taxAddedToTotal: Prisma.Decimal;
  taxIncluded: Prisma.Decimal;
  total: Prisma.Decimal;
  lines: Array<{ kind: "DISCOUNT" | "FEE" | "TAX"; code: string; description: string; amount: Prisma.Decimal }>;
  requiredDeposit: Prisma.Decimal;
}

/** The selected order is deterministic and stored in the policy snapshot. Every
 * rule and rounding behavior is explicit; no statutory rate is invented. */
export function applyCommercialPolicy(input: {
  accommodation: Prisma.Decimal;
  nights: number;
  rules: CommercialPolicyRules;
  discountCode?: string;
  feeCodes?: string[];
}): CommercialTotals {
  const { rules } = input;
  const lines: CommercialTotals["lines"] = [];
  const selectedFees = rules.fees.filter((fee) => fee.required || input.feeCodes?.includes(fee.code));
  const unknownFee = input.feeCodes?.find((feeCode) => !rules.fees.some((fee) => fee.code === feeCode));
  if (unknownFee) throw new AccommodationPricingError("FEE_CODE_INVALID", "A requested optional fee is not configured for this property.");
  const discount = input.discountCode ? rules.discounts.find((row) => row.code.toLowerCase() === input.discountCode!.trim().toLowerCase()) : undefined;
  if (input.discountCode && !discount) throw new AccommodationPricingError("DISCOUNT_CODE_INVALID", "That discount code is not configured for this property.");
  const discountAmount = (base: Prisma.Decimal) => {
    if (!discount) return ZERO;
    const raw = discount.kind === "PERCENT" ? base.times(discount.value).div(100) : new Prisma.Decimal(discount.value);
    return round(Prisma.Decimal.min(raw, base));
  };
  let discountTotal = ZERO;
  const preDiscountFees = rules.calculationOrder === "FEE_DISCOUNT_TAX"
    ? selectedFees.map((fee) => {
      const feeAmount = round(fee.kind === "PERCENT" ? input.accommodation.times(fee.value).div(100) : new Prisma.Decimal(fee.value));
      lines.push({ kind: "FEE" as const, code: fee.code, description: fee.name, amount: feeAmount });
      return { fee, feeAmount };
    }) : [];
  const preDiscountFeeTotal = round(preDiscountFees.reduce((sum, row) => sum.plus(row.feeAmount), ZERO));
  const discountBase = rules.calculationOrder === "FEE_DISCOUNT_TAX" ? input.accommodation.plus(preDiscountFeeTotal) : input.accommodation;
  discountTotal = discountAmount(discountBase);
  if (discount) lines.push({ kind: "DISCOUNT", code: discount.code, description: discount.name, amount: discountTotal.negated() });
  const discountRatio = discountBase.greaterThan(0) ? discountTotal.div(discountBase) : ZERO;
  const discountedAccommodation = rules.calculationOrder === "DISCOUNT_FEE_TAX"
    ? input.accommodation.minus(discountTotal)
    : input.accommodation.times(new Prisma.Decimal(1).minus(discountRatio));
  const postDiscountFees = rules.calculationOrder === "DISCOUNT_FEE_TAX" ? selectedFees.map((fee) => {
    const value = fee.kind === "PERCENT" ? discountedAccommodation.times(fee.value).div(100) : new Prisma.Decimal(fee.value);
    const feeAmount = round(value);
    lines.push({ kind: "FEE" as const, code: fee.code, description: fee.name, amount: feeAmount });
    return { fee, feeAmount };
  }) : [];
  const fees = [...preDiscountFees, ...postDiscountFees];
  const feeTotal = round(fees.reduce((sum, row) => sum.plus(row.feeAmount), ZERO));
  const discountedFees = rules.calculationOrder === "FEE_DISCOUNT_TAX"
    ? fees.map((row) => ({ ...row, taxableAmount: row.feeAmount.times(new Prisma.Decimal(1).minus(discountRatio)) }))
    : fees.map((row) => ({ ...row, taxableAmount: row.feeAmount }));
  const taxBases = new Map<CommercialPolicyRules["taxes"][number]["appliesTo"], Prisma.Decimal>();
  const taxBaseFor = (appliesTo: CommercialPolicyRules["taxes"][number]["appliesTo"]) => {
    const cached = taxBases.get(appliesTo);
    if (cached) return cached;
    const taxableFees = appliesTo === "ACCOMMODATION_AND_FEES"
      ? discountedFees.filter((row) => row.fee.taxable).reduce((feeSum, row) => feeSum.plus(row.taxableAmount), ZERO)
      : ZERO;
    const taxableBase = appliesTo === "ACCOMMODATION_AND_FEES" ? discountedAccommodation.plus(taxableFees) : discountedAccommodation;
    taxBases.set(appliesTo, taxableBase);
    return taxableBase;
  };
  const includedRates = new Map<CommercialPolicyRules["taxes"][number]["appliesTo"], Prisma.Decimal>();
  for (const tax of rules.taxes.filter((row) => row.treatment === "INCLUDED")) {
    includedRates.set(tax.appliesTo, (includedRates.get(tax.appliesTo) ?? ZERO).plus(tax.percent));
  }
  const includedAmounts = new Map<string, Prisma.Decimal>();
  for (const appliesTo of includedRates.keys()) {
    const group = rules.taxes.filter((tax) => tax.treatment === "INCLUDED" && tax.appliesTo === appliesTo);
    const combinedRate = includedRates.get(appliesTo)!;
    const gross = taxBaseFor(appliesTo);
    const roundedGroupTotal = round(gross.times(combinedRate).div(new Prisma.Decimal(100).plus(combinedRate)));
    let allocatedGroupTotal = ZERO;
    group.forEach((tax, index) => {
      const amount = index === group.length - 1
        ? roundedGroupTotal.minus(allocatedGroupTotal)
        : round(gross.times(tax.percent).div(new Prisma.Decimal(100).plus(combinedRate)));
      includedAmounts.set(tax.code, amount);
      allocatedGroupTotal = allocatedGroupTotal.plus(amount);
    });
  }
  let taxIncluded = ZERO;
  const taxAddedToTotal = round(rules.taxes.reduce((sum, tax) => {
    const taxableBase = taxBaseFor(tax.appliesTo);
    const rawAmount = tax.treatment === "INCLUDED"
      ? includedAmounts.get(tax.code) ?? ZERO
      : taxableBase.times(tax.percent).div(100);
    const taxAmount = round(rawAmount);
    lines.push({ kind: "TAX", code: tax.code, description: tax.name, amount: taxAmount });
    if (tax.treatment === "INCLUDED") { taxIncluded = taxIncluded.plus(taxAmount); return sum; }
    return sum.plus(taxAmount);
  }, ZERO));
  taxIncluded = round(taxIncluded);
  const taxTotal = round(taxAddedToTotal.plus(taxIncluded));
  const total = round(input.accommodation.minus(discountTotal).plus(feeTotal).plus(taxAddedToTotal));
  let requiredDeposit = ZERO;
  if (rules.bookingDeposit?.required) {
    requiredDeposit = round(rules.bookingDeposit.kind === "PERCENT"
      ? total.times(rules.bookingDeposit.value).div(100)
      : new Prisma.Decimal(rules.bookingDeposit.value));
    if (requiredDeposit.greaterThan(total)) throw new AccommodationPricingError("DEPOSIT_EXCEEDS_TOTAL", "The configured booking deposit exceeds the quote total.");
  }
  return { discountTotal, feeTotal, taxTotal, taxAddedToTotal, taxIncluded, total, lines, requiredDeposit };
}
