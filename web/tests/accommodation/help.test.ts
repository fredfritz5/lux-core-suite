import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HELP_LESSONS } from "../../src/lib/accommodation/help";
import { findRouteRule } from "../../src/lib/capabilities/route-registry";

describe("Help & Getting Started (AC-S3)", () => {
  test("eight lessons, in the order a hotel works, each with steps and at least one action", () => {
    expect(HELP_LESSONS.map((l) => l.id)).toEqual(["room-types", "rooms", "prices", "reservation", "check-in", "housekeeping", "check-out", "reports"]);
    for (const lesson of HELP_LESSONS) {
      expect(lesson.steps.length).toBeGreaterThan(0);
      expect(lesson.actions.length).toBeGreaterThan(0);
    }
  });

  test("every lesson action points at a registered dashboard route (no dead links)", () => {
    for (const lesson of HELP_LESSONS) for (const action of lesson.actions) expect(findRouteRule(action.to)).toBeDefined();
  });

  test("every lesson action points at a page file that exists", () => {
    const routes = join(import.meta.dir, "../../src/routes");
    for (const lesson of HELP_LESSONS) {
      for (const action of lesson.actions) {
        const file = action.to.replace(/^\//, "").replace(/\//g, ".") + ".tsx";
        expect(() => readFileSync(join(routes, file), "utf8")).not.toThrow();
      }
    }
  });

  test("the help page needs no permission beyond being signed in and never gates anything", () => {
    const rule = findRouteRule("/dashboard/help");
    expect(rule?.requirement).toEqual({});
    const page = readFileSync(join(import.meta.dir, "../../src/routes/dashboard.help.tsx"), "utf8");
    expect(page).not.toContain("useQuery");
    expect(page).not.toContain("useMutation");
  });

  test("lesson wording stays free of the retired concepts", () => {
    const text = JSON.stringify(HELP_LESSONS).toLowerCase();
    for (const word of ["operating model", "eligib", "building", "readiness", "wizard"]) expect(text).not.toContain(word);
  });
});
