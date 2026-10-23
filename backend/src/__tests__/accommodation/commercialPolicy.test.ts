import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { applyCommercialPolicy, commercialPolicyRulesSchema } from "../../modules/accommodation/commercialPolicy.js";

const parse = (overrides: Record<string, unknown> = {}) => commercialPolicyRulesSchema.parse({
  calculationOrder: "DISCOUNT_FEE_TAX", rounding: "HALF_UP_2DP", taxes: [], fees: [], discounts: [], cancellation: null, bookingDeposit: null, ...overrides,
});

describe("versioned accommodation commercial rules", () => {
  it("applies discount, fee, then tax with explicit two-decimal rounding", () => {
    const rules = parse({
      taxes: [{ code: "VAT", name: "Configured tax", percent: "10", treatment: "ADDED", appliesTo: "ACCOMMODATION_AND_FEES" }],
      fees: [{ code: "CLEAN", name: "Cleaning", kind: "FIXED_PER_STAY", value: "100", required: true, taxable: true }],
      discounts: [{ code: "SAVE10", name: "Configured offer", kind: "PERCENT", value: "10" }],
    });
    const result = applyCommercialPolicy({ accommodation: new Prisma.Decimal("1000"), nights: 2, rules, discountCode: "save10" });
    expect(result.discountTotal.toFixed(2)).toBe("100.00");
    expect(result.feeTotal.toFixed(2)).toBe("100.00");
    expect(result.taxTotal.toFixed(2)).toBe("100.00");
    expect(result.total.toFixed(2)).toBe("1100.00");
  });

  it("extracts configured included tax without increasing the guest total", () => {
    const rules = parse({ taxes: [{ code: "INCL", name: "Included tax", percent: "10", treatment: "INCLUDED", appliesTo: "ACCOMMODATION" }] });
    const result = applyCommercialPolicy({ accommodation: new Prisma.Decimal("1000"), nights: 1, rules });
    expect(result.taxIncluded.toFixed(2)).toBe("90.91");
    expect(result.taxAddedToTotal.toFixed(2)).toBe("0.00");
    expect(result.total.toFixed(2)).toBe("1000.00");
  });

  it("allocates multiple included taxes without rounding the combined tax above the gross price", () => {
    const rules = parse({ taxes: [
      { code: "VAT", name: "VAT", percent: "10", treatment: "INCLUDED", appliesTo: "ACCOMMODATION" },
      { code: "LEVY", name: "Levy", percent: "5", treatment: "INCLUDED", appliesTo: "ACCOMMODATION" },
    ] });
    const result = applyCommercialPolicy({ accommodation: new Prisma.Decimal("1000"), nights: 1, rules });
    expect(result.taxIncluded.toFixed(2)).toBe("130.43");
    expect(result.lines.filter((line) => line.kind === "TAX").reduce((sum, line) => sum.plus(line.amount), new Prisma.Decimal(0)).toFixed(2)).toBe("130.43");
    expect(result.total.toFixed(2)).toBe("1000.00");
  });

  it("rejects duplicate rule codes so guest selections cannot alias two configured rules", () => {
    const duplicate = commercialPolicyRulesSchema.safeParse({
      calculationOrder: "DISCOUNT_FEE_TAX", rounding: "HALF_UP_2DP", fees: [
        { code: "PARK", name: "Parking", kind: "FIXED_PER_STAY", value: "10", required: false, taxable: false },
        { code: "park", name: "Second parking", kind: "FIXED_PER_STAY", value: "20", required: false, taxable: false },
      ], taxes: [], discounts: [], cancellation: null, bookingDeposit: null,
    });
    expect(duplicate.success).toBe(false);
  });

  it("supports optional fees only when selected and records required deposit separately", () => {
    const rules = parse({
      fees: [{ code: "PARK", name: "Parking", kind: "FIXED_PER_STAY", value: "25", required: false, taxable: false }],
      bookingDeposit: { required: true, kind: "PERCENT", value: "20" },
    });
    const without = applyCommercialPolicy({ accommodation: new Prisma.Decimal("100"), nights: 1, rules });
    const withFee = applyCommercialPolicy({ accommodation: new Prisma.Decimal("100"), nights: 1, rules, feeCodes: ["PARK"] });
    expect(without.feeTotal.toFixed(2)).toBe("0.00");
    expect(without.requiredDeposit.toFixed(2)).toBe("20.00");
    expect(withFee.feeTotal.toFixed(2)).toBe("25.00");
    expect(withFee.requiredDeposit.toFixed(2)).toBe("25.00");
  });

  it("makes the alternate fee-first order explicit and deterministic", () => {
    const rules = parse({
      calculationOrder: "FEE_DISCOUNT_TAX",
      fees: [{ code: "FEE", name: "Fee", kind: "FIXED_PER_STAY", value: "100", required: true, taxable: true }],
      discounts: [{ code: "TEN", name: "Ten percent", kind: "PERCENT", value: "10" }],
      taxes: [{ code: "TAX", name: "Tax", percent: "10", treatment: "ADDED", appliesTo: "ACCOMMODATION_AND_FEES" }],
    });
    const result = applyCommercialPolicy({ accommodation: new Prisma.Decimal("1000"), nights: 1, rules, discountCode: "TEN" });
    expect(result.discountTotal.toFixed(2)).toBe("110.00");
    expect(result.total.toFixed(2)).toBe("1089.00");
  });
});
