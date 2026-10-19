import { describe, expect, test } from "bun:test";
import {
  MODEL_LABEL,
  MODEL_ORDER,
  STEP_STATUS,
  checklistRows,
  defaultOfferings,
  diffModels,
  formatStayDate,
  occupancyKindLabel,
  readyCount,
  recommendedStructure,
  stepsToDo,
  threadFraction,
  unitWorkspaceLabel,
} from "../../src/lib/accommodation-taxonomy";
import type { SetupStep, SetupStepStatus } from "../../src/lib/api/types";

// The eight steps exactly as setupStatusService returns them.
function steps(statuses: Partial<Record<SetupStep["key"], SetupStepStatus>> = {}): SetupStep[] {
  const base: [SetupStep["key"], SetupStepStatus][] = [
    ["operating_models", "DEFAULTED"],
    ["location_structure", "OPTIONAL"],
    ["units", "TODO"],
    ["offerings", "TODO"],
    ["rates", "TODO"],
    ["operational_services", "NOT_AVAILABLE_YET"],
    ["staff", "DONE"],
    ["review", "TODO"],
  ];
  return base.map(([key, status]) => ({ key, label: key, status: statuses[key] ?? status }));
}

describe("model labels", () => {
  test("five models in server catalogue order with the server's labels", () => {
    expect(MODEL_ORDER).toEqual([
      "HOTEL_LODGE",
      "SHORT_STAY_RENTAL",
      "SERVICED_APARTMENT",
      "EXTENDED_STAY",
      "RESIDENTIAL_RENTAL",
    ]);
    expect(MODEL_LABEL.HOTEL_LODGE).toBe("Hotel & Lodge");
    expect(MODEL_LABEL.RESIDENTIAL_RENTAL).toBe("Residential Rental");
  });

  test("UX-02: 'Rooms' only when exactly Hotel & Lodge is active", () => {
    expect(unitWorkspaceLabel(["HOTEL_LODGE"])).toBe("Rooms");
    expect(unitWorkspaceLabel(["HOTEL_LODGE", "HOTEL_LODGE"])).toBe("Rooms");
    expect(unitWorkspaceLabel(["HOTEL_LODGE", "SERVICED_APARTMENT"])).toBe("Rooms & Units");
    expect(unitWorkspaceLabel(["RESIDENTIAL_RENTAL"])).toBe("Rooms & Units");
  });
});

describe("setup step mapping", () => {
  test("every server status has plain-language text; only TODO is not ready", () => {
    expect(STEP_STATUS.DONE.label).toBe("Done");
    expect(STEP_STATUS.DEFAULTED.label).toBe("Using default");
    expect(STEP_STATUS.TODO.label).toBe("To do");
    expect(STEP_STATUS.OPTIONAL.label).toBe("Optional");
    expect(STEP_STATUS.BASE_PRICE_ONLY.label).toBe("Base prices only");
    expect(STEP_STATUS.NOT_AVAILABLE_YET.label).toBe("Coming in a later update");
    const notReady = Object.entries(STEP_STATUS)
      .filter(([, p]) => !p.ready)
      .map(([s]) => s);
    expect(notReady).toEqual(["TODO"]);
  });

  test("nine rows from eight server steps, statuses passed through unchanged", () => {
    const rows = checklistRows(steps());
    expect(rows.map((r) => r.id)).toEqual([
      "operating_models",
      "location_guide",
      "location_structure",
      "units",
      "offerings",
      "rates",
      "operational_services",
      "staff",
      "review",
    ]);
    expect(rows.map((r) => r.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r.status]));
    expect(byId.operating_models).toBe("DEFAULTED");
    expect(byId.units).toBe("TODO");
    expect(byId.operational_services).toBe("NOT_AVAILABLE_YET");
    // Nothing the server reports TODO is shown complete (A-1).
    for (const row of rows)
      if (row.serverKey)
        expect(row.status).toBe(steps().find((s) => s.key === row.serverKey)!.status);
  });

  test("the derived location-guide row is complete exactly when location_structure is DONE or OPTIONAL", () => {
    expect(checklistRows(steps({ location_structure: "OPTIONAL" }))[1].status).toBe("DONE");
    expect(checklistRows(steps({ location_structure: "DONE" }))[1].status).toBe("DONE");
    expect(checklistRows(steps({ location_structure: "TODO" }))[1].status).toBe("TODO");
    expect(checklistRows(steps().filter((s) => s.key !== "location_structure"))[1].status).toBe(
      "TODO",
    );
  });

  test("a missing server step is shown as To do, never as done", () => {
    const rows = checklistRows(steps().filter((s) => s.key !== "units"));
    expect(rows.find((r) => r.id === "units")!.status).toBe("TODO");
  });

  test("final row is called Review, never Activate (D-03)", () => {
    expect(checklistRows(steps()).at(-1)!.title).toBe("Review");
  });
});

describe("Brass Thread fill", () => {
  test("share of server steps that are not TODO (the server's own `ready` rule)", () => {
    // DEFAULTED, OPTIONAL, NOT_AVAILABLE_YET, DONE = 4 of 8
    expect(threadFraction(steps())).toBe(0.5);
    expect(readyCount(steps())).toBe(4);
  });

  test("full exactly when every step is ready (review DONE)", () => {
    const all = steps({
      units: "DONE",
      offerings: "DONE",
      rates: "BASE_PRICE_ONLY",
      review: "DONE",
    });
    expect(threadFraction(all)).toBe(1);
    expect(stepsToDo(all)).toBe(0);
  });

  test("empty list -> 0, never NaN", () => {
    expect(threadFraction([])).toBe(0);
  });

  test("steps to do excludes the review step itself", () => {
    expect(stepsToDo(steps())).toBe(3); // units, offerings, rates
  });
});

describe("default offerings (Doc C step 5)", () => {
  const all = [...MODEL_ORDER];
  test("hotel kinds -> Hotel & Lodge", () => {
    expect(defaultOfferings("ROOM", null, all)).toEqual(["HOTEL_LODGE"]);
    expect(defaultOfferings("BED", "FURNISHED", all)).toEqual(["HOTEL_LODGE"]);
  });
  test("furnished apartments -> short-stay, serviced, extended (where active)", () => {
    expect(defaultOfferings("APARTMENT", "FURNISHED", all)).toEqual([
      "SHORT_STAY_RENTAL",
      "SERVICED_APARTMENT",
      "EXTENDED_STAY",
    ]);
    expect(defaultOfferings("APARTMENT", "FURNISHED", ["HOTEL_LODGE", "EXTENDED_STAY"])).toEqual([
      "EXTENDED_STAY",
    ]);
  });
  test("unfurnished -> residential only when active", () => {
    expect(defaultOfferings("HOUSE", "UNFURNISHED", all)).toEqual(["RESIDENTIAL_RENTAL"]);
    expect(defaultOfferings("HOUSE", "UNFURNISHED", ["HOTEL_LODGE"])).toEqual([]);
  });
  test("never offers an inactive model", () => {
    expect(defaultOfferings("ROOM", null, ["SHORT_STAY_RENTAL"])).toEqual([]);
  });
});

describe("misc", () => {
  test("model diff lists additions and removals in catalogue order", () => {
    expect(
      diffModels(["HOTEL_LODGE"], ["EXTENDED_STAY", "HOTEL_LODGE", "SHORT_STAY_RENTAL"]),
    ).toEqual({
      added: ["SHORT_STAY_RENTAL", "EXTENDED_STAY"],
      removed: [],
      changed: true,
    });
    expect(diffModels(["HOTEL_LODGE", "RESIDENTIAL_RENTAL"], ["HOTEL_LODGE"]).removed).toEqual([
      "RESIDENTIAL_RENTAL",
    ]);
    expect(diffModels(["HOTEL_LODGE"], ["HOTEL_LODGE"]).changed).toBe(false);
  });

  test("location recommendation: explicit param wins, then branches, then buildings", () => {
    expect(
      recommendedStructure({
        explicit: "SEVERAL_BUILDINGS_ONE_TEAM",
        branchCount: 3,
        activeBuildings: 0,
      }),
    ).toBe("SEVERAL_BUILDINGS_ONE_TEAM");
    expect(recommendedStructure({ explicit: "nonsense", branchCount: 3, activeBuildings: 0 })).toBe(
      "SEPARATE_LOCATIONS",
    );
    expect(recommendedStructure({ branchCount: 1, activeBuildings: 2 })).toBe(
      "SEVERAL_BUILDINGS_ONE_TEAM",
    );
    expect(recommendedStructure({ branchCount: 1, activeBuildings: 1 })).toBe("ONE_SITE");
  });

  test("occupancy kinds and calendar dates read as plain words, without timezone shifts", () => {
    expect(occupancyKindLabel("RESERVATION_STAY")).toBe("Stay");
    expect(occupancyKindLabel("OWNER_BLOCK")).toBe("Owner / closed");
    expect(occupancyKindLabel("SOMETHING_NEW")).toBe("something new");
    expect(formatStayDate("2026-11-12")).toBe("12 Nov 2026");
    expect(formatStayDate("2026-01-01")).toBe("1 Jan 2026");
  });
});
