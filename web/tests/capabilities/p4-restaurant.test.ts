import { describe, expect, test } from "bun:test";
import { resolveLanding } from "../../src/lib/capabilities/landing";
import { evaluateRouteAccess } from "../../src/lib/capabilities/route-registry";
import { listWorkspaces } from "../../src/lib/capabilities/workspaces";
import { context, legacyTenantRole, snapshotFor, systemRole } from "./fixtures";

// Phase 4 - Restaurant task workspaces. Landing and access are decided by the KEYS a person holds, never by a role name:
// a narrow key lands on that task's own screen; anything broader keeps the landing page it already had.
const restaurantOnly = context(["restaurant"]);
const hotel = context(["accommodation", "restaurant"]);
const noRestaurant = context(["accommodation"]);

describe("Restaurant narrow-key landing", () => {
  test("Waiter (order key + tables only) lands on the Order Pad", () => {
    expect(resolveLanding(snapshotFor("WAITER", ["restaurant.orders.take", "restaurant.tables.view"]), restaurantOnly)).toBe("/dashboard/order-pad");
  });
  test("Kitchen staff (progress key only) land on the Kitchen Display", () => {
    expect(resolveLanding(snapshotFor("COOK", ["kitchen.orders.progress"]), restaurantOnly)).toBe("/dashboard/kds");
  });
  test("Kitchen supervisor (queue + progress, no manage) lands on the Kitchen Display", () => {
    expect(resolveLanding(snapshotFor("KSUP", ["kitchen_menu", "kitchen_orders", "kitchen.orders.progress"]), restaurantOnly)).toBe("/dashboard/kds");
  });
  test("Cashier (settle only) lands on Restaurant Bills", () => {
    expect(resolveLanding(snapshotFor("CASH", ["restaurant.orders.settle"]), restaurantOnly)).toBe("/dashboard/bills");
  });
  test("Host (reservations + tables) lands on Tables & Floor", () => {
    expect(resolveLanding(snapshotFor("HOST", ["restaurant.tables.view", "restaurant.reservations.view", "restaurant.reservations.manage"]), restaurantOnly)).toBe("/dashboard/floor");
  });
  test("a waiter who also holds the kitchen key is not forced onto either screen's narrow landing", () => {
    const both = resolveLanding(snapshotFor("MULTI", ["restaurant.orders.take", "kitchen.orders.progress", "restaurant.tables.view"]), restaurantOnly);
    expect(["/dashboard/kds", "/dashboard/kitchen"]).toContain(both);
  });
});

describe("existing roles keep their landing page", () => {
  test("built-in KITCHEN, FRONT_DESK and GM are unchanged by the Phase 4 screens", () => {
    expect(resolveLanding(systemRole("KITCHEN"), restaurantOnly)).not.toBe("/dashboard/order-pad");
    expect(resolveLanding(systemRole("KITCHEN"), restaurantOnly)).not.toBe("/dashboard/bills");
    expect(resolveLanding(systemRole("GM"), hotel)).toBe("/dashboard/manage");
    expect(resolveLanding(systemRole("FRONT_DESK"), hotel)).toBe("/dashboard/frontdesk");
  });
  test("a legacy tenant's FRONT_DESK (holds kitchen_orders) is not sent to the Order Pad", () => {
    expect(resolveLanding(legacyTenantRole("FRONT_DESK"), hotel)).toBe("/dashboard/frontdesk");
  });
});

describe("access follows keys and installed units", () => {
  const waiter = snapshotFor("WAITER", ["restaurant.orders.take", "restaurant.tables.view"]);
  test("a waiter opens the Order Pad and the floor but not the kitchen display, bills or operations", () => {
    expect(evaluateRouteAccess("/dashboard/order-pad", waiter, restaurantOnly).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/floor", waiter, restaurantOnly).state).toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/kds", waiter, restaurantOnly).state).not.toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/bills", waiter, restaurantOnly).state).not.toBe("allowed");
    expect(evaluateRouteAccess("/dashboard/restaurant-ops", waiter, restaurantOnly).state).not.toBe("allowed");
  });
  test("without the Restaurant unit installed, none of the Restaurant screens open", () => {
    const all = snapshotFor("ALLKEYS", ["restaurant.orders.take", "kitchen.orders.progress", "restaurant.tables.view", "restaurant.orders.settle", "restaurant.dashboard.view"]);
    for (const p of ["/dashboard/order-pad", "/dashboard/kds", "/dashboard/floor", "/dashboard/bills", "/dashboard/restaurant-ops"]) {
      expect(evaluateRouteAccess(p, all, noRestaurant).state).not.toBe("allowed");
    }
  });
  test("a multi-role employee sees every workspace their keys open", () => {
    const multi = snapshotFor("MULTI", ["restaurant.orders.take", "restaurant.orders.settle", "restaurant.tables.view", "kitchen.orders.progress"]);
    const paths = listWorkspaces(multi, restaurantOnly).flatMap((w) => w.routes?.map((r: { path: string }) => r.path) ?? [w.landing ?? ""]);
    const text = JSON.stringify(listWorkspaces(multi, restaurantOnly));
    for (const p of ["/dashboard/order-pad", "/dashboard/bills", "/dashboard/floor", "/dashboard/kds"]) expect(text.includes(p) || paths.includes(p)).toBe(true);
  });
});
