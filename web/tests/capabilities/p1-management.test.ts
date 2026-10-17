import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { roleKeyFromName } from "../../src/lib/role-admin";
import { findRouteRule } from "../../src/lib/capabilities/route-registry";
import { BUSINESS_UNIT_HOME, BUSINESS_UNIT_NAMES, BUSINESS_UNIT_REPORTS } from "../../src/lib/business-unit-names";

const SRC = join(import.meta.dir, "../../src");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

describe("P1-A — Owner workspace", () => {
  test("custom role keys are derived to the server's ^[A-Z0-9_]+$ shape", () => {
    expect(roleKeyFromName("Branch Manager")).toBe("BRANCH_MANAGER");
    expect(roleKeyFromName("  spa / therapist (senior) ")).toBe("SPA_THERAPIST_SENIOR");
    expect(roleKeyFromName("!!!")).toBe("CUSTOM_ROLE");
    expect(roleKeyFromName("x".repeat(100))).toHaveLength(40);
    for (const name of ["Front-of-house", "Café lead", "Night auditor 2"]) expect(roleKeyFromName(name)).toMatch(/^[A-Z0-9_]+$/);
  });

  test("the role UI never offers Business-Unit scope (unenforced server-side, PF-03)", () => {
    const client = read("lib/api/permissions.ts");
    // createRole takes no scope argument and always sends ORGANIZATION.
    expect(client).toContain("export function createRole(input: { key: string; name: string })");
    expect(client).toContain('{ ...input, scope: "ORGANIZATION" }');
    // The role manager only READS scope (to flag API-created unit roles as unenforced).
    const manager = read("components/management/RoleManager.tsx");
    expect(manager).not.toMatch(/scope:\s*"BUSINESS_UNIT"/);
    expect(manager).toContain("not enforced");
  });

  test("the unpaid self-service plan change is not called anywhere in the UI", () => {
    for (const page of ["routes/dashboard.subscription.tsx", "routes/dashboard.owner.index.tsx", "routes/dashboard.properties.tsx"]) {
      expect(read(page)).not.toContain("changeMySubscriptionPlan");
    }
  });

  test("Forecast placeholder is out of the navigation but still registered (honest placeholder by URL)", () => {
    const nav = read("lib/role-nav.tsx").split("export const NAV")[1]!.split("];")[0]!;
    expect(nav).not.toContain('to: "/dashboard/owner/forecast"');
    expect(findRouteRule("/dashboard/owner/forecast")).toBeDefined();
  });

  test("portfolio revenue no longer drops non-reservation payments", () => {
    const revenue = read("routes/dashboard.owner.revenue.tsx");
    expect(revenue).not.toContain("pay.reservation?.propertyId");
    expect(revenue).toContain("getManagementSummary");
  });

  test("unit name/home/report maps cover the same ten Business Units and every target route is registered", () => {
    const ids = Object.keys(BUSINESS_UNIT_NAMES).sort();
    expect(ids).toHaveLength(10);
    expect(Object.keys(BUSINESS_UNIT_HOME).sort()).toEqual(ids);
    expect(Object.keys(BUSINESS_UNIT_REPORTS).sort()).toEqual(ids);
    for (const path of [...Object.values(BUSINESS_UNIT_HOME), ...Object.values(BUSINESS_UNIT_REPORTS)]) {
      expect(findRouteRule(path)).toBeDefined();
    }
  });
});
