import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { roleKeyFromName } from "../../src/lib/role-admin";
import { evaluateRouteAccess, findRouteRule } from "../../src/lib/capabilities/route-registry";
import { context, owner, snapshotFor, systemRole } from "./fixtures";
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

describe("P1-B / P1-C — management and property workspaces", () => {
  const restaurantOnly = context(["restaurant"]);
  const hotel = context(["accommodation", "restaurant"]);

  test("neither workspace is Business-Unit-gated (works for Restaurant-only, Accommodation-only, empty branches)", () => {
    expect(findRouteRule("/dashboard/manage")?.businessUnits).toBeUndefined();
    expect(findRouteRule("/dashboard/property")?.businessUnits).toBeUndefined();
    for (const ctx of [restaurantOnly, hotel, context([])]) {
      expect(evaluateRouteAccess("/dashboard/manage", systemRole("GM"), ctx).state).toBe("allowed");
      expect(evaluateRouteAccess("/dashboard/property", systemRole("GM"), ctx).state).toBe("allowed");
    }
  });

  test("frontline roles cannot open either workspace; a reports+staff custom 'Branch Manager' can", () => {
    for (const role of ["FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY"]) {
      expect(evaluateRouteAccess("/dashboard/manage", systemRole(role), hotel).state).toBe("denied");
      expect(evaluateRouteAccess("/dashboard/property", systemRole(role), hotel).state).toBe("denied");
    }
    const branchManager = snapshotFor("BRANCH_MANAGER", ["reports", "staff", "properties", "maintenance_report"]);
    expect(evaluateRouteAccess("/dashboard/manage", branchManager, restaurantOnly).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/property", branchManager, restaurantOnly).state).toBe("allowed");
    // ...and still never the Owner's portfolio or permission administration.
    expect(evaluateRouteAccess("/dashboard/owner", branchManager, restaurantOnly).state).toBe("denied");
    expect(evaluateRouteAccess("/dashboard/permissions", branchManager, restaurantOnly).state).toBe("denied");
  });

  test("GM never gets Owner governance pages", () => {
    for (const path of ["/dashboard/owner", "/dashboard/owner/staff", "/dashboard/owner/revenue", "/dashboard/permissions"]) {
      expect(evaluateRouteAccess(path, systemRole("GM"), hotel).state).toBe("denied");
    }
    expect(evaluateRouteAccess("/dashboard/manage", owner(), hotel).state).toBe("allowed");
  });

  test("the property workspace does not promise multi-branch or unit-scoped authority", () => {
    const page = read("routes/dashboard.property.tsx");
    expect(page).toContain("Managing more than one branch from one login");
    expect(page).toContain("unit-scoped roles are not enforced");
    // Sections are gated by the same keys their APIs check.
    for (const key of ['useCanAny("staff")', 'useCanAny("reports")', 'useCanAny("properties")', 'useCanAny("maintenance_report")', 'useCanAny("security")']) {
      expect(page).toContain(key);
    }
  });

  test("the management overview never shows unit dashboards' own revenue figures next to 'Collected'", () => {
    const units = read("components/management/UnitOverview.tsx");
    expect(units).not.toMatch(/revenueToday/);
  });
});