import { describe, expect, test } from "bun:test";
import { LANDING_PRIORITY, RESTRICTED_LANDING, resolveLanding } from "../../src/lib/capabilities/landing";
import { evaluateRouteAccess, findRouteRule } from "../../src/lib/capabilities/route-registry";
import { emptySnapshot } from "../../src/lib/capabilities/model";
import { ALL_UNITS, context, legacyTenantRole, owner, snapshotFor, systemRole } from "./fixtures";

const hotel = context(["accommodation", "restaurant", "laundry_services"]);
const accommodationOnly = context(["accommodation"]);
const restaurantOnly = context(["restaurant"]);

describe("capability-based landing (replaces ROLE_HOME)", () => {
  test("every landing candidate is a registered route", () => {
    expect(LANDING_PRIORITY.filter((p) => !findRouteRule(p))).toEqual([]);
  });

  test("Owner lands on the portfolio overview", () => {
    expect(resolveLanding(owner(), context([], { propertySelected: false, canSelectBranch: true }))).toBe("/dashboard/owner");
  });

  // P1-B — entering a branch opens its cross-unit management overview,
  // whatever units the branch runs (previously /dashboard for
  // Accommodation, /dashboard/restaurant for Restaurant-only).
  test("Owner enters the branch management overview after explicitly selecting a branch", () => {
    expect(resolveLanding(owner(), context(["accommodation"], { propertySelected: true, canSelectBranch: false }))).toBe("/dashboard/manage");
    expect(resolveLanding(owner(), context(["restaurant"], { propertySelected: true, canSelectBranch: false }))).toBe("/dashboard/manage");
    expect(resolveLanding(owner(), context([], { propertySelected: true, canSelectBranch: false }))).toBe("/dashboard/manage");
  });

  test("built-in roles in a full hotel land on their department workspace", () => {
    expect(resolveLanding(systemRole("GM"), hotel)).toBe("/dashboard/manage"); // P1-B
    expect(resolveLanding(systemRole("FRONT_DESK"), hotel)).toBe("/dashboard/frontdesk");
    expect(resolveLanding(systemRole("HOUSEKEEPING"), hotel)).toBe("/dashboard/housekeeping");
    expect(resolveLanding(systemRole("KITCHEN"), hotel)).toBe("/dashboard/kitchen");
    expect(resolveLanding(systemRole("SECURITY"), hotel)).toBe("/dashboard/security");
    expect(resolveLanding(systemRole("ACCOUNTING"), hotel)).toBe("/dashboard");
  });

  test("Laundry (OPS-02): never the non-existent /dashboard/laundry; lands on a stock workspace it can actually open", () => {
    expect(resolveLanding(systemRole("LAUNDRY"), hotel)).toBe("/dashboard/laundry-services/inventory");
    expect(resolveLanding(systemRole("LAUNDRY"), accommodationOnly)).toBe("/dashboard/inventory");
    for (const ctx of [hotel, accommodationOnly]) {
      expect(evaluateRouteAccess(resolveLanding(systemRole("LAUNDRY"), ctx), systemRole("LAUNDRY"), ctx).state).toBe("allowed");
    }
  });

  test("Restaurant-only tenant: GM lands on the (unit-neutral) management overview, Accountant in Finance, Kitchen on the POS", () => {
    expect(resolveLanding(systemRole("GM"), restaurantOnly)).toBe("/dashboard/manage");
    expect(resolveLanding(systemRole("ACCOUNTING"), restaurantOnly)).toBe("/dashboard/finance");
    expect(resolveLanding(systemRole("KITCHEN"), restaurantOnly)).toBe("/dashboard/kitchen");
  });

  test("existing (legacy-implication) tenants land exactly like new ones", () => {
    for (const role of ["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"]) {
      expect(resolveLanding(legacyTenantRole(role), hotel)).toBe(resolveLanding(systemRole(role), hotel));
    }
  });

  test("custom roles land where their own grants lead (not the generic dashboard)", () => {
    expect(resolveLanding(snapshotFor("LOBBY_ATTENDANT", ["lost_found_report", "maintenance_report"]), hotel)).toBe("/dashboard/maintenance");
    expect(resolveLanding(snapshotFor("SPA_THERAPIST", ["spa.appointments.view"]), context(["spa"]))).toBe("/dashboard/spa/appointments");
    expect(resolveLanding(snapshotFor("HOSTESS", ["restaurant.reservations.view"]), restaurantOnly)).toBe("/dashboard/restaurant/reservations");
    expect(resolveLanding(snapshotFor("CASHIER", ["payments"]), hotel)).toBe("/dashboard/reservations"); // payments implies the reservation view
    expect(resolveLanding(snapshotFor("POOL_ATTENDANT", ["poolRecreation.rentals.view"]), context(["pool_recreation"]))).toBe(
      "/dashboard/pool-recreation/rentals",
    );
  });

  test("a role whose unit is not installed at this branch is not sent into that unit", () => {
    const therapist = snapshotFor("SPA_THERAPIST", ["spa.appointments.view"]);
    expect(resolveLanding(therapist, accommodationOnly)).toBe(RESTRICTED_LANDING);
  });

  test("P1-B — the management overview needs reports AND staff; Accountant (reports only) is unaffected", () => {
    expect(resolveLanding(snapshotFor("BRANCH_MANAGER", ["reports", "staff"]), restaurantOnly)).toBe("/dashboard/manage");
    expect(resolveLanding(snapshotFor("REPORTER", ["reports"]), restaurantOnly)).not.toBe("/dashboard/manage");
    expect(evaluateRouteAccess("/dashboard/manage", systemRole("FRONT_DESK"), hotel).state).toBe("denied");
    expect(findRouteRule("/dashboard/manage")?.businessUnits).toBeUndefined();
  });

  test("no usable permissions -> the restricted-access screen (never a denying page, never a loop)", () => {
    expect(resolveLanding(snapshotFor("EMPTY", []), context(ALL_UNITS))).toBe(RESTRICTED_LANDING);
    expect(findRouteRule(RESTRICTED_LANDING)?.requirement).toEqual({});
  });

  test("unloaded / failed / expired authority -> restricted screen", () => {
    for (const s of ["loading", "error", "unauthenticated"] as const) {
      expect(resolveLanding(emptySnapshot(s), hotel)).toBe(RESTRICTED_LANDING);
    }
  });

  test("the landing page is always one the user can open (all built-in roles, several tenant shapes)", () => {
    const shapes = [hotel, accommodationOnly, restaurantOnly, context(ALL_UNITS), context([])];
    for (const role of ["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"]) {
      for (const ctx of shapes) {
        const landing = resolveLanding(systemRole(role), ctx);
        expect(evaluateRouteAccess(landing, systemRole(role), ctx).state).toBe("allowed");
      }
    }
  });
});
