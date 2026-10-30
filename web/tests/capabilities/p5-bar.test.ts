import { describe, expect, test } from "bun:test";
import { resolveLanding } from "../../src/lib/capabilities/landing";
import { evaluateRouteAccess } from "../../src/lib/capabilities/route-registry";
import { listWorkspaces } from "../../src/lib/capabilities/workspaces";
import { context, snapshotFor, systemRole } from "./fixtures";

// Phase 5 - Bar task workspaces. Landing and access are decided by the KEYS a person holds, never by a role name. The historical broad key
// bar.orders.take implies the two new narrow keys, so every existing Bar role keeps the landing page it had; only a NEW role holding just
// one narrow key lands on that task's own screen.
const barOnly = context(["bar"]);
const hotel = context(["accommodation", "restaurant", "bar"]);
const noBar = context(["accommodation", "restaurant"]);

describe("Bar narrow-key landing", () => {
  test("Bar Waiter (takeOwn + menu + seating) lands on the Bar Order Pad", () => {
    expect(resolveLanding(snapshotFor("BW", ["bar.orders.takeOwn", "bar.drinks.view", "bar.seating.view"]), barOnly)).toBe("/dashboard/bar-pad");
  });
  test("Bartender (progress only) lands on the Bartender Queue", () => {
    expect(resolveLanding(snapshotFor("BP", ["bar.orders.progress"]), barOnly)).toBe("/dashboard/bar-display");
  });
  test("Bar Cashier (view + settle) lands on Bar Bills", () => {
    expect(resolveLanding(snapshotFor("BC", ["bar.orders.view", "bar.orders.settle"]), barOnly)).toBe("/dashboard/bar-bills");
  });
});

describe("existing Bar roles keep their landing page", () => {
  test("the historical Bartender template (view + take + settle) is not moved onto a narrow screen", () => {
    const landing = resolveLanding(snapshotFor("OLD", ["bar.orders.view", "bar.orders.take", "bar.orders.settle"]), barOnly);
    expect(["/dashboard/bar-pad", "/dashboard/bar-display", "/dashboard/bar-bills"]).not.toContain(landing);
  });
  test("a Bar manager (legacy bar.orders.manage) and the GM are unchanged", () => {
    expect(["/dashboard/bar-pad", "/dashboard/bar-display", "/dashboard/bar-bills"]).not.toContain(resolveLanding(snapshotFor("BM", ["bar.orders.manage", "bar.dashboard.view"]), barOnly));
    expect(resolveLanding(systemRole("GM"), hotel)).toBe("/dashboard/manage");
  });
  test("Restaurant narrow landings are unaffected by the Bar rules", () => {
    expect(resolveLanding(snapshotFor("W", ["restaurant.orders.take", "restaurant.tables.view"]), context(["restaurant"]))).toBe("/dashboard/order-pad");
  });
});

describe("access follows keys and installed units", () => {
  const waiter = snapshotFor("BW", ["bar.orders.takeOwn", "bar.drinks.view", "bar.seating.view"]);
  test("a Bar waiter opens the order pad but not the queue, bills or operations", () => {
    expect(evaluateRouteAccess("/dashboard/bar-pad", waiter, barOnly).state).toBe("allowed");
    for (const p of ["/dashboard/bar-display", "/dashboard/bar-bills", "/dashboard/bar-ops"]) expect(evaluateRouteAccess(p, waiter, barOnly).state).not.toBe("allowed");
  });
  test("a bartender cannot open the order pad or the bills", () => {
    const prep = snapshotFor("BP", ["bar.orders.progress"]);
    expect(evaluateRouteAccess("/dashboard/bar-display", prep, barOnly).state).toBe("allowed");
    for (const p of ["/dashboard/bar-pad", "/dashboard/bar-bills"]) expect(evaluateRouteAccess(p, prep, barOnly).state).not.toBe("allowed");
  });
  test("without the Bar unit installed none of the Bar screens open", () => {
    const all = snapshotFor("ALL", ["bar.orders.takeOwn", "bar.orders.progress", "bar.orders.settle", "bar.dashboard.view"]);
    for (const p of ["/dashboard/bar-pad", "/dashboard/bar-display", "/dashboard/bar-bills", "/dashboard/bar-ops"]) expect(evaluateRouteAccess(p, all, noBar).state).not.toBe("allowed");
  });
  test("a multi-role employee sees every workspace their keys open", () => {
    const multi = snapshotFor("MULTI", ["bar.orders.takeOwn", "bar.orders.progress", "bar.orders.settle", "bar.drinks.view"]);
    const text = JSON.stringify(listWorkspaces(multi, barOnly));
    for (const p of ["/dashboard/bar-pad", "/dashboard/bar-display", "/dashboard/bar-bills"]) expect(text.includes(p)).toBe(true);
  });
});
