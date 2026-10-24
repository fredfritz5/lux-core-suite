import { describe, expect, it } from "vitest";
import { MODEL_OPERATIONS, deriveModelReadiness } from "../../modules/accommodation/modelReadiness.js";

// UX-2 — the readiness decision is a pure function of facts. These tests pin the honesty rules:
// a model is READY only when it has units, a price AND built operations; an enabled model that
// cannot run operations yet is never reported as ready, however complete its setup.

const facts = (over: Partial<Parameters<typeof deriveModelReadiness>[0]> = {}) => ({
  model: "HOTEL_LODGE" as const,
  eligibleUnits: 0,
  pricedRoomTypes: 0,
  activeRatePlans: 0,
  ...over,
});

describe("deriveModelReadiness", () => {
  it("Hotel & Lodge with units and a priced room type is READY with no blockers", () => {
    const r = deriveModelReadiness(facts({ eligibleUnits: 12, pricedRoomTypes: 2 }));
    expect(r.stage).toBe("READY");
    expect(r.blockers).toEqual([]);
    expect(r.operationsAvailable).toBe(true);
  });

  it("Hotel & Lodge with no units is only ENABLED and says so", () => {
    const r = deriveModelReadiness(facts({ eligibleUnits: 0, pricedRoomTypes: 1 }));
    expect(r.stage).toBe("ENABLED");
    expect(r.blockers.map((b) => b.code)).toEqual(["NO_UNITS"]);
  });

  it("Hotel & Lodge prices come from room types, not rate plans", () => {
    const planOnly = deriveModelReadiness(facts({ eligibleUnits: 3, pricedRoomTypes: 0, activeRatePlans: 4 }));
    expect(planOnly.stage).toBe("ENABLED");
    expect(planOnly.blockers.map((b) => b.code)).toEqual(["NO_PRICE"]);
  });

  it("a model without built operations is never READY, even when fully set up", () => {
    for (const model of ["SHORT_STAY_RENTAL", "SERVICED_APARTMENT", "EXTENDED_STAY"] as const) {
      const r = deriveModelReadiness(facts({ model, eligibleUnits: 5, activeRatePlans: 2, pricedRoomTypes: 5 }));
      expect(r.stage).toBe("CONFIGURED");
      expect(r.operationsAvailable).toBe(false);
      expect(r.blockers.map((b) => b.code)).toEqual(["OPERATIONS_PENDING"]);
      expect(r.blockers[0].text).toMatch(/coming in a later update/i);
    }
  });

  it("non-hotel models need an ACTIVE rate plan; room-type base prices do not count", () => {
    const r = deriveModelReadiness(facts({ model: "SHORT_STAY_RENTAL", eligibleUnits: 2, pricedRoomTypes: 9, activeRatePlans: 0 }));
    expect(r.stage).toBe("ENABLED");
    expect(r.blockers.map((b) => b.code)).toEqual(["NO_PRICE", "OPERATIONS_PENDING"]);
  });

  it("an enabled model with nothing configured lists every blocker", () => {
    const r = deriveModelReadiness(facts({ model: "EXTENDED_STAY" }));
    expect(r.stage).toBe("ENABLED");
    expect(r.blockers.map((b) => b.code)).toEqual(["NO_UNITS", "NO_PRICE", "OPERATIONS_PENDING"]);
  });

  it("Residential Rental is not priced through rate plans, and is never READY", () => {
    const none = deriveModelReadiness(facts({ model: "RESIDENTIAL_RENTAL" }));
    expect(none.blockers.map((b) => b.code)).toEqual(["NO_UNITS", "OPERATIONS_PENDING"]);
    const withUnits = deriveModelReadiness(facts({ model: "RESIDENTIAL_RENTAL", eligibleUnits: 4 }));
    expect(withUnits.stage).toBe("CONFIGURED");
    expect(withUnits.blockers.map((b) => b.code)).toEqual(["OPERATIONS_PENDING"]);
  });

  it("carries the plain-language model label for the UI", () => {
    expect(deriveModelReadiness(facts({ model: "EXTENDED_STAY" })).label).toBe("Extended Hospitality Stay");
  });
});

describe("MODEL_OPERATIONS (code-level truth about what is built)", () => {
  it("only Hotel & Lodge has day-to-day operations today", () => {
    const available = Object.entries(MODEL_OPERATIONS).filter(([, v]) => v.available).map(([k]) => k);
    expect(available).toEqual(["HOTEL_LODGE"]);
  });
  it("every unavailable model explains what is coming", () => {
    for (const [model, v] of Object.entries(MODEL_OPERATIONS)) if (!v.available) expect(v.pendingText, model).toBeTruthy();
  });
});
