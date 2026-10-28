import { describe, expect, test } from "bun:test";
import { chooseRestrictedBranch } from "../../src/lib/branch-choice";

describe("WP-8C restricted login branch choice after sign-in", () => {
  const list = [{ id: "MAIN" }, { id: "ANNEX" }];
  test("a login with several branches opens the first listed (primary) branch instead of a dead-end screen", () => {
    expect(chooseRestrictedBranch(list, null)).toBe("MAIN");
    expect(chooseRestrictedBranch([{ id: "ONLY" }], undefined)).toBe("ONLY");
  });
  test("a stored choice is honoured only while the server still lists that branch", () => {
    expect(chooseRestrictedBranch(list, "ANNEX")).toBe("ANNEX");
    expect(chooseRestrictedBranch(list, "REVOKED_BRANCH")).toBe("MAIN");
  });
  test("no branches means no landing", () => {
    expect(chooseRestrictedBranch([], "X")).toBeNull();
  });
});
