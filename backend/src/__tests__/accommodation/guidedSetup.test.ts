import { describe, expect, it } from "vitest";
import { deriveModelReadiness } from "../../modules/accommodation/modelReadiness.js";
import { deriveGuidedSetup, type GuidedSetupFacts } from "../../modules/accommodation/guidedSetup.js";

// UX-3 — the guided setup is a pure function of what is saved. These tests pin the rules that keep it
// honest: progress is derived (never stored), an unfinished model can never make the branch "open", and
// each step says what to do next in plain language.

const hotel = (over: Partial<Parameters<typeof deriveModelReadiness>[0]> = {}) => deriveModelReadiness({ model: "HOTEL_LODGE", eligibleUnits: 0, pricedRoomTypes: 0, activeRatePlans: 0, ...over });
const shortStay = (over: Partial<Parameters<typeof deriveModelReadiness>[0]> = {}) => deriveModelReadiness({ model: "SHORT_STAY_RENTAL", eligibleUnits: 0, pricedRoomTypes: 0, activeRatePlans: 0, ...over });

const facts = (over: Partial<GuidedSetupFacts> = {}): GuidedSetupFacts => ({
  property: { name: "Baraka Suites", address: null, phone: null },
  modelsSource: "LEGACY_DEFAULT",
  readiness: [hotel()],
  units: 0,
  staff: 0,
  ...over,
});
const step = (g: ReturnType<typeof deriveGuidedSetup>, key: string) => g.steps.find((s) => s.key === key)!;

describe("deriveGuidedSetup", () => {
  it("a brand-new business has six steps, none of the required ones done, and the first is next", () => {
    const g = deriveGuidedSetup(facts());
    expect(g.steps.map((s) => s.key)).toEqual(["models", "property", "units", "pricing", "team", "open"]);
    expect(g.total).toBe(6);
    expect(g.doneCount).toBe(0);
    expect(g.nextStepKey).toBe("models");
    expect(g.complete).toBe(false);
  });

  it("the legacy hotel default is not a decision; a saved choice is", () => {
    expect(step(deriveGuidedSetup(facts()), "models").status).toBe("TODO");
    for (const modelsSource of ["PROPERTY", "TENANT_DEFAULT"] as const) {
      expect(step(deriveGuidedSetup(facts({ modelsSource })), "models").status).toBe("DONE");
    }
  });

  it("property is done only with a name AND an address or phone", () => {
    expect(step(deriveGuidedSetup(facts()), "property").status).toBe("TODO");
    expect(step(deriveGuidedSetup(facts({ property: { name: "X", address: "  ", phone: "" } })), "property").status).toBe("TODO");
    expect(step(deriveGuidedSetup(facts({ property: { name: "X", address: null, phone: "0700" } })), "property").status).toBe("DONE");
    expect(step(deriveGuidedSetup(facts({ property: { name: "X", address: "1 Road", phone: null } })), "property").status).toBe("DONE");
  });

  it("units step links to the existing inventory screen and counts what exists", () => {
    const none = step(deriveGuidedSetup(facts()), "units");
    expect(none.status).toBe("TODO");
    expect(none.action).toEqual({ kind: "link", label: "Add rooms or apartments", path: "/dashboard/accommodation/units" });
    const some = step(deriveGuidedSetup(facts({ units: 12 })), "units");
    expect(some.status).toBe("DONE");
    expect(some.summary).toContain("12");
  });

  it("pricing sends a hotel to room types and other models to rate plans, and is done only when every model is priced", () => {
    expect(step(deriveGuidedSetup(facts()), "pricing").action).toMatchObject({ path: "/dashboard/accommodation/unit-types" });
    const ss = deriveGuidedSetup(facts({ readiness: [shortStay({ eligibleUnits: 2 })] }));
    expect(step(ss, "pricing").action).toMatchObject({ path: "/dashboard/accommodation/rates" });
    const mixed = deriveGuidedSetup(facts({ readiness: [hotel({ pricedRoomTypes: 1, eligibleUnits: 2 }), shortStay({ eligibleUnits: 2 })] }));
    expect(step(mixed, "pricing").status).toBe("TODO");
    expect(step(mixed, "pricing").summary).toContain("Short-Stay");
    const priced = deriveGuidedSetup(facts({ readiness: [hotel({ pricedRoomTypes: 1, eligibleUnits: 2 }), shortStay({ eligibleUnits: 2, activeRatePlans: 1 })] }));
    expect(step(priced, "pricing").status).toBe("DONE");
  });

  it("team is optional and never blocks the branch from being complete", () => {
    const g = deriveGuidedSetup(facts({ modelsSource: "PROPERTY", property: { name: "X", address: "1 Road", phone: null }, units: 3, readiness: [hotel({ eligibleUnits: 3, pricedRoomTypes: 1 })], staff: 0 }));
    expect(step(g, "team").optional).toBe(true);
    expect(step(g, "team").status).toBe("TODO");
    expect(g.complete).toBe(true);
    expect(g.nextStepKey).toBe("team");
  });

  it("'open for bookings' is DONE only when the server reports a READY model", () => {
    const ready = deriveGuidedSetup(facts({ readiness: [hotel({ eligibleUnits: 3, pricedRoomTypes: 1 })] }));
    expect(step(ready, "open").status).toBe("DONE");
    expect(step(ready, "open").blockers).toEqual([]);
    expect(step(ready, "open").action).toMatchObject({ kind: "link", path: "/dashboard/manage" });
  });

  it("an unfinished model is never 'open', however complete its setup, and says why in plain words", () => {
    const g = deriveGuidedSetup(facts({
      modelsSource: "PROPERTY", property: { name: "X", address: "1 Road", phone: null }, units: 4,
      readiness: [shortStay({ eligibleUnits: 4, activeRatePlans: 1 })], staff: 2,
    }));
    expect(step(g, "open").status).toBe("TODO");
    expect(step(g, "open").summary).toMatch(/coming in a later update/i);
    expect(step(g, "open").blockers.join(" ")).toMatch(/Short-Stay/);
    expect(g.complete).toBe(false);
  });

  it("while something is missing, the last step lists the blockers per model", () => {
    const g = deriveGuidedSetup(facts({ readiness: [hotel()] }));
    expect(step(g, "open").blockers).toEqual(["Hotel & Lodge: No unit is set up to be rented this way yet.", "Hotel & Lodge: No price is set for this model yet."]);
    expect(step(g, "open").action).toBeNull();
  });

  it("a business with no model switched on is told to choose a type first, not that it is ready", () => {
    const g = deriveGuidedSetup(facts({ readiness: [] }));
    expect(step(g, "open").status).toBe("TODO");
    expect(step(g, "pricing").status).toBe("TODO");
    expect(step(g, "pricing").summary).toMatch(/Choose your accommodation type first/);
  });

  it("residential-only is never asked for a rate plan, and never opens", () => {
    const res = deriveModelReadiness({ model: "RESIDENTIAL_RENTAL", eligibleUnits: 3, pricedRoomTypes: 0, activeRatePlans: 0 });
    const g = deriveGuidedSetup(facts({ readiness: [res], units: 3 }));
    expect(step(g, "pricing").status).toBe("DONE");
    expect(step(g, "open").status).toBe("TODO");
  });

  it("every step has a plain-language title and a next action or a reason", () => {
    const g = deriveGuidedSetup(facts());
    for (const s of g.steps) {
      expect(s.title.length).toBeGreaterThan(3);
      expect(s.summary.length).toBeGreaterThan(10);
      if (s.key !== "open") expect(s.action).not.toBeNull();
    }
  });
});
