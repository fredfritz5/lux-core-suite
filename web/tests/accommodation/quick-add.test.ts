import { describe, expect, test } from "bun:test";
import { previewLabels, suggestPrefix, summarizeLabels } from "../../src/lib/accommodation/quickAdd";

// UX-5 — what the Owner sees in "Add rooms or apartments" before clicking:
// the suggested numbering prefix and the exact room numbers they will get.
describe("quick add — numbering helpers", () => {
  test("suggests a short, readable prefix from the type name", () => {
    expect(suggestPrefix("Standard Room")).toBe("SR-");
    expect(suggestPrefix("Deluxe Room Suite")).toBe("DRS-");
    expect(suggestPrefix("Suite")).toBe("SU-");
    expect(suggestPrefix("  garden   cottage ")).toBe("GC-");
    expect(suggestPrefix("")).toBe("");
    expect(suggestPrefix("   ")).toBe("");
  });

  test("labels are exactly prefix + number, with no padding", () => {
    expect(previewLabels("SR-", 1, 3)).toEqual(["SR-1", "SR-2", "SR-3"]);
    expect(previewLabels("", 101, 3)).toEqual(["101", "102", "103"]);
    expect(previewLabels("SR-", 9, 3)).toEqual(["SR-9", "SR-10", "SR-11"]);
    expect(previewLabels("K", 0, 2)).toEqual(["K0", "K1"]);
  });

  test("the live summary shows the first few and the last", () => {
    expect(summarizeLabels([])).toBe("");
    expect(summarizeLabels(["1", "2", "3", "4"])).toBe("1, 2, 3, 4");
    expect(summarizeLabels(previewLabels("SR-", 1, 12))).toBe("SR-1, SR-2, SR-3 … SR-12");
  });
});
