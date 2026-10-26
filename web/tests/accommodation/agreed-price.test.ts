import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildAgreedPrice, emptyAgreedPrice } from "../../src/components/accommodation/AgreedPriceFields";

describe("agreed price on a booking (AC-S3)", () => {
  test("the normal room price sends nothing", () => {
    expect(buildAgreedPrice(emptyAgreedPrice)).toEqual({});
  });

  test("a flat total or a discount needs a number above zero and a written reason", () => {
    expect(buildAgreedPrice({ mode: "FLAT_TOTAL", value: "", reason: "Contract" }).problem).toBeDefined();
    expect(buildAgreedPrice({ mode: "FLAT_TOTAL", value: "0", reason: "Contract" }).problem).toBeDefined();
    expect(buildAgreedPrice({ mode: "PERCENT_OFF", value: "10", reason: " " }).problem).toBeDefined();
    expect(buildAgreedPrice({ mode: "FLAT_TOTAL", value: "45000", reason: "Two-week contract" }).price).toEqual({ kind: "FLAT_TOTAL", amount: "45000", reason: "Two-week contract" });
    expect(buildAgreedPrice({ mode: "PERCENT_OFF", value: "10", reason: "Repeat guest" }).price).toEqual({ kind: "NEGOTIATED", percentOff: "10", reason: "Repeat guest" });
    expect(buildAgreedPrice({ mode: "AMOUNT_OFF", value: "500.50", reason: "Goodwill" }).price).toEqual({ kind: "NEGOTIATED", amountOff: "500.50", reason: "Goodwill" });
  });

  test("both booking dialogs show the controls only to people who may manage rates", () => {
    for (const file of ["routes/dashboard.reservations.tsx", "routes/dashboard.frontdesk.tsx"]) {
      const source = readFileSync(join(import.meta.dir, "../../src", file), "utf8");
      expect(source).toContain('canPerform(useCapabilities(), "accommodation.manageRates")');
      expect(source).toContain("{canAgreePrice && <AgreedPriceFields");
      expect(source).toContain("buildAgreedPrice(agreed)");
    }
  });
});
