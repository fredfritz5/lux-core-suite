import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canPerform } from "../../src/lib/capabilities/actions";
import { evaluateRouteAccess, findRouteRule } from "../../src/lib/capabilities/route-registry";
import { context, snapshotFor } from "../capabilities/fixtures";

const PATH = "/dashboard/accommodation/rates";
const SRC = join(import.meta.dir, "../../src");
const read = (path: string) => readFileSync(join(SRC, path), "utf8");

describe("A3b Pricing & Rate Plans UI contract", () => {
  test("route is Accommodation-gated and readable only with a pricing capability", () => {
    expect(findRouteRule(PATH)).toMatchObject({ businessUnits: ["accommodation"] });
    const unitContext = context(["accommodation"]);
    expect(evaluateRouteAccess(PATH, snapshotFor("REVENUE_VIEWER", ["accommodation.rates.view"]), unitContext).state).toBe("allowed");
    expect(evaluateRouteAccess(PATH, snapshotFor("UNRELATED", ["reports"]), unitContext).state).toBe("denied");
    expect(evaluateRouteAccess(PATH, snapshotFor("REVENUE_VIEWER", ["accommodation.rates.view"]), context(["restaurant"])).state).toBe("denied");
  });

  test("edit controls require the same rate-plan management grant enforced by the API", () => {
    expect(canPerform(snapshotFor("REVENUE_VIEWER", ["accommodation.rates.view"]), "accommodation.manageRates")).toBe(false);
    expect(canPerform(snapshotFor("REVENUE_MANAGER", ["accommodation.rates.manage"]), "accommodation.manageRates")).toBe(true);
  });

  test("quote preview calls the persisted server quote endpoint and renders its returned price lines", () => {
    const route = read("routes/dashboard.accommodation.rates.tsx");
    const api = read("lib/api/accommodationRates.ts");
    expect(route).toContain("createAccommodationQuote(filterPropertyId!");
    expect(route).toContain("quote.rateBreakdown.map");
    expect(route).toContain("quote.total");
    expect(api).toContain("/accommodation/quotes${q(propertyId)}");
    expect(api).not.toContain("localStorage");
  });

  test("the rates page has no operating-model picker, and offers an audited agreed price only to rate managers", () => {
    const route = read("routes/dashboard.accommodation.rates.tsx");
    expect(route).not.toContain("Operating model");
    expect(route).not.toContain("SHORT_STAY_RENTAL");
    expect(route).toContain("canManage && <fieldset");
    for (const mode of ["FLAT_TOTAL", "PERCENT_OFF", "AMOUNT_OFF"]) expect(route).toContain(mode);
    expect(route).toContain("priceReason");
    expect(read("lib/api/accommodationRates.ts")).toContain("agreed?: AgreedPrice");
    expect(read("lib/capabilities/route-registry.ts")).toContain('path: "/dashboard/accommodation/rates"');
  });
});
