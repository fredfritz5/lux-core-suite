import { describe, expect, test } from "bun:test";
import { MODEL_LABEL, formatStayDate, occupancyKindLabel } from "../../src/lib/accommodation-taxonomy";

// AC-S2 — the taxonomy kept only what is still meaningful: model names for historic audit entries, and plain occupancy and
// date wording for the conflict list.
describe("accommodation taxonomy", () => {
  test("model names survive only to describe audit entries written before the simplification", () => {
    expect(Object.keys(MODEL_LABEL).sort()).toEqual(["EXTENDED_STAY", "HOTEL_LODGE", "RESIDENTIAL_RENTAL", "SERVICED_APARTMENT", "SHORT_STAY_RENTAL"]);
    expect(MODEL_LABEL.HOTEL_LODGE).toBe("Hotel / Lodge");
  });

  test("occupancy kinds and calendar dates read as plain words, without timezone shifts", () => {
    expect(occupancyKindLabel("RESERVATION_STAY")).toBe("Stay");
    expect(occupancyKindLabel("OWNER_BLOCK")).toBe("Owner / closed");
    expect(occupancyKindLabel("SOMETHING_NEW")).toBe("something new");
    expect(formatStayDate("2026-11-12")).toBe("12 Nov 2026");
    expect(formatStayDate("2026-01-01")).toBe("1 Jan 2026");
  });
});
