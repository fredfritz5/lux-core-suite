import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ROUTE_RULES, evaluateRouteAccess, findRouteRule, normalizePath } from "../../src/lib/capabilities/route-registry";
import { ACTIONS } from "../../src/lib/capabilities/actions";
import { emptySnapshot } from "../../src/lib/capabilities/model";
import { ALL_UNITS, RESOURCES, context, legacyTenantRole, owner, snapshotFor, systemRole } from "./fixtures";

const ROUTES_DIR = join(import.meta.dir, "../../src/routes");

// Every dashboard route FILE that renders a page (calls useRequireAuth),
// with the path its createFileRoute declares.
function guardedRouteFiles(): { file: string; path: string; source: string }[] {
  return readdirSync(ROUTES_DIR)
    .filter((f) => f.startsWith("dashboard.") && f.endsWith(".tsx"))
    .map((file) => {
      const source = readFileSync(join(ROUTES_DIR, file), "utf8");
      const declared = source.match(/createFileRoute\("([^"]+)"\)/)?.[1] ?? "";
      return { file, path: normalizePath(declared), source };
    })
    // The canonical Accommodation Units route intentionally delegates to
    // the existing guarded Rooms component to preserve one inventory UI.
    .filter((r) => r.source.includes("useRequireAuth(") || r.source.includes("component: RoomsPage") || r.source.includes("<RoomsPage") || r.source.includes("AccommodationWorkspace"));
}

describe("route registry coverage (no page can silently fail open or lock out)", () => {
  const files = guardedRouteFiles();

  test("finds the dashboard pages (sanity)", () => {
    expect(files.length).toBeGreaterThanOrEqual(149);
  });

  test("every guarded dashboard page has exactly one registry rule", () => {
    const missing = files.filter((f) => !findRouteRule(f.path)).map((f) => `${f.file} -> ${f.path}`);
    expect(missing).toEqual([]);
    const paths = ROUTE_RULES.map((r) => r.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  test("every registry rule points at a real page (no stale entries)", () => {
    const real = new Set(files.map((f) => f.path));
    expect(ROUTE_RULES.filter((r) => !real.has(r.path)).map((r) => r.path)).toEqual([]);
  });

  test("no page still passes a hardcoded role list to useRequireAuth", () => {
    const offenders = files.filter((f) => /useRequireAuth\(\s*\[/.test(f.source)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  test("every permission key used by the registry and the action map exists in the backend catalog", () => {
    const known = new Set<string>(RESOURCES);
    const used = new Set<string>();
    for (const r of ROUTE_RULES) for (const k of [...(r.requirement.anyOf ?? []), ...(r.requirement.allOf ?? [])]) used.add(k);
    for (const req of Object.values(ACTIONS)) for (const k of (req as { anyOf?: readonly string[] }).anyOf ?? []) used.add(k);
    expect([...used].filter((k) => !known.has(k))).toEqual([]);
  });
});

describe("route decisions", () => {
  const allUnits = context(ALL_UNITS, { activeAccommodationModels: new Set(["HOTEL_LODGE", "SHORT_STAY_RENTAL", "SERVICED_APARTMENT", "EXTENDED_STAY", "RESIDENTIAL_RENTAL"]) });

  test("unregistered /dashboard path is denied, never allowed", () => {
    expect(evaluateRouteAccess("/dashboard/not-a-page", owner(), allUnits)).toEqual({ state: "denied", reason: "unregistered" });
  });

  test("loading / error / unauthenticated states never allow", () => {
    expect(evaluateRouteAccess("/dashboard/frontdesk", emptySnapshot("loading"), allUnits).state).toBe("loading");
    expect(evaluateRouteAccess("/dashboard/frontdesk", emptySnapshot("error"), allUnits).state).toBe("error");
    expect(evaluateRouteAccess("/dashboard/frontdesk", emptySnapshot("unauthenticated"), allUnits).state).toBe("unauthenticated");
  });

  test("trailing slashes and query strings resolve to the same rule", () => {
    expect(findRouteRule("/dashboard/bar/")?.path).toBe("/dashboard/bar");
    expect(findRouteRule("/dashboard/frontdesk?x=1")?.path).toBe("/dashboard/frontdesk");
  });

  test("unauthorized direct access: Housekeeping -> Reservations/Guests/Payments/Owner pages are denied with the missing permission", () => {
    const hk = systemRole("HOUSEKEEPING");
    for (const path of ["/dashboard/reservations", "/dashboard/guests", "/dashboard/payments", "/dashboard/frontdesk", "/dashboard"]) {
      const access = evaluateRouteAccess(path, hk, allUnits);
      expect(access.state).toBe("denied");
      if (access.state === "denied") expect(access.reason).toBe("permission");
    }
    const ownerOnly = evaluateRouteAccess("/dashboard/owner", hk, allUnits);
    expect(ownerOnly.state === "denied" && ownerOnly.reason === "permission" && ownerOnly.missing).toEqual(["platform.portfolio"]);
    expect(evaluateRouteAccess("/dashboard/housekeeping", hk, allUnits).state).toBe("allowed");
  });

  test("GM cannot open Owner-only pages (permission grid, portfolio) but can open branch management", () => {
    const gm = systemRole("GM");
    expect(evaluateRouteAccess("/dashboard/permissions", gm, allUnits).state).toBe("denied");
    expect(evaluateRouteAccess("/dashboard/owner/revenue", gm, allUnits).state).toBe("denied");
    expect(evaluateRouteAccess("/dashboard/properties", gm, allUnits).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/settings", gm, allUnits).state).toBe("allowed"); // staff section
    expect(evaluateRouteAccess("/dashboard/bar/settings", gm, allUnits).state).toBe("denied"); // business_units_manage
  });

  test("Owner opens every registered page when every unit is active at the selected branch", () => {
    const denied = ROUTE_RULES.filter((r) => evaluateRouteAccess(r.path, owner(), allUnits).state !== "allowed").map((r) => r.path);
    expect(denied).toEqual([]);
  });

  test("permission changes take effect: revoking the key denies, granting it allows", () => {
    const withKey = snapshotFor("CUSTOM", ["spa.appointments.view"]);
    const withoutKey = snapshotFor("CUSTOM", []);
    expect(evaluateRouteAccess("/dashboard/spa/appointments", withKey, allUnits).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/spa/appointments", withoutKey, allUnits).state).toBe("denied");
  });

  test("Hotel-only screens require the effective Hotel model after the role permission check", () => {
    const gm = systemRole("GM");
    const shortStayOnly = context(["accommodation"], { activeAccommodationModels: new Set(["SHORT_STAY_RENTAL"]) });
    expect(evaluateRouteAccess("/dashboard/frontdesk", gm, shortStayOnly)).toMatchObject({ state: "denied", reason: "operating-model", model: "HOTEL_LODGE" });
    expect(evaluateRouteAccess("/dashboard/accommodation", gm, shortStayOnly).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/accommodation/short-stay", gm, shortStayOnly).state).toBe("allowed");
  });

  test("UX-1: a one-property Owner in portfolio scope is asked to select a branch on model-gated pages, never left loading", () => {
    // propertySelected false + canSelectBranch false = exactly one property, portfolio view.
    // Models cannot load without a property, so this used to evaluate to "loading" forever
    // (the blank /dashboard page).
    // The fixture's `??` default would turn null into a hotel set, so null is applied after construction.
    const portfolioOneProperty = { ...context(["accommodation"], { propertySelected: false, canSelectBranch: false }), activeAccommodationModels: null };
    for (const path of ["/dashboard", "/dashboard/frontdesk", "/dashboard/reservations", "/dashboard/accommodation/hotel"]) {
      expect(evaluateRouteAccess(path, owner(), portfolioOneProperty)).toMatchObject({ state: "denied", reason: "select-branch" });
    }
    // A restricted (non-portfolio) user is unaffected: still waits for their own branch's models.
    expect(evaluateRouteAccess("/dashboard/frontdesk", systemRole("GM"), portfolioOneProperty).state).toBe("loading");
  });

  test("explicit vs implied: an existing tenant's Front Desk (implied view keys) keeps Reservations and Guests", () => {
    const fd = legacyTenantRole("FRONT_DESK");
    expect(evaluateRouteAccess("/dashboard/reservations", fd, allUnits).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/guests", fd, allUnits).state).toBe("allowed");
  });

  test("Accountant: read-only reservations allowed (view key), front desk denied (no `reservations`)", () => {
    const acc = systemRole("ACCOUNTING");
    expect(evaluateRouteAccess("/dashboard/reservations", acc, allUnits).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/frontdesk", acc, allUnits).state).toBe("denied");
    expect(evaluateRouteAccess("/dashboard/invoices", acc, allUnits).state).toBe("allowed");
  });
});

describe("business-unit installation and property context", () => {
  test("Restaurant-only tenant: Accommodation pages are denied as 'business-unit', platform pages still open", () => {
    const gm = systemRole("GM");
    const restaurantOnly = context(["restaurant"]);
    for (const path of ["/dashboard/frontdesk", "/dashboard/reservations", "/dashboard/housekeeping", "/dashboard/rooms", "/dashboard/accommodation/units", "/dashboard"]) {
      const access = evaluateRouteAccess(path, gm, restaurantOnly);
      expect(access.state === "denied" && access.reason).toBe("business-unit");
    }
    for (const path of ["/dashboard/restaurant", "/dashboard/kitchen", "/dashboard/staff", "/dashboard/finance", "/dashboard/maintenance", "/dashboard/security"]) {
      expect(evaluateRouteAccess(path, gm, restaurantOnly).state).toBe("allowed");
    }
  });

  test("Accommodation-only tenant: other units' pages are denied", () => {
    const gm = systemRole("GM");
    const accOnly = context(["accommodation"]);
    expect(evaluateRouteAccess("/dashboard/spa", gm, accOnly).state).toBe("denied");
    expect(evaluateRouteAccess("/dashboard/restaurant/menu", gm, accOnly).state).toBe("denied");
    expect(evaluateRouteAccess("/dashboard/frontdesk", gm, accOnly).state).toBe("allowed");
  });

  test("shared recipes page opens when ANY of Restaurant/Bar/Coffee Shop is active", () => {
    const bartender = snapshotFor("BARTENDER", ["bar.drinks.view"]);
    expect(evaluateRouteAccess("/dashboard/restaurant/recipes", bartender, context(["bar"])).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/restaurant/recipes", bartender, context(["spa"])).state).toBe("denied");
  });

  test("multi-property Owner on 'All properties' with per-branch installs gets 'select a branch' (OPS-06), not 'not installed'", () => {
    const access = evaluateRouteAccess("/dashboard/frontdesk", owner(), context([], { propertySelected: false, canSelectBranch: true }));
    expect(access.state === "denied" && access.reason).toBe("select-branch");
  });

  test("a missing property selection is never treated as unrestricted: BU pages stay denied for a restricted user", () => {
    const fd = systemRole("FRONT_DESK");
    const access = evaluateRouteAccess("/dashboard/frontdesk", fd, context([], { propertySelected: false, canSelectBranch: false }));
    expect(access.state === "denied" && access.reason).toBe("business-unit");
  });

  test("different installations per property: same user, different branch, different answer", () => {
    const gm = systemRole("GM");
    expect(evaluateRouteAccess("/dashboard/spa", gm, context(["accommodation", "spa"])).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/spa", gm, context(["accommodation"])).state).toBe("denied");
  });

  test("unknown installation state (still loading) never allows a BU page", () => {
    expect(evaluateRouteAccess("/dashboard/frontdesk", owner(), { activeUnits: null, propertySelected: true, canSelectBranch: false }).state).toBe("loading");
  });
});
