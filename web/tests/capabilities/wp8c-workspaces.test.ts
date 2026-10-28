import { describe, expect, test } from "bun:test";
import { listWorkspaces } from "../../src/lib/capabilities/workspaces";
import { resolveLanding } from "../../src/lib/capabilities/landing";
import { capabilityQueryKey } from "../../src/lib/capabilities/session";
import { snapshotFromCatalog } from "../../src/lib/capabilities/model";
import { evaluateRouteAccess } from "../../src/lib/capabilities/route-registry";
import { LEGACY_IMPLIED_RESOURCES, RESOURCES, context, owner, snapshotFor } from "./fixtures";

// WP-8C — workspaces are derived from effective capabilities + active units at
// the selected branch; never from role names; never an authority.

const paths = (s: ReturnType<typeof snapshotFor>, units: string[]) =>
  listWorkspaces(s, context(units)).map((w) => w.path);

describe("WP-8C — derived workspaces", () => {
  test("the first workspace is exactly the landing the existing resolver picks", () => {
    for (const keys of [
      ["reservations"],
      ["kitchen_orders", "restaurant.tables.view"],
      ["payments"],
      ["maintenance_report"],
    ]) {
      const s = snapshotFor("CUSTOM", keys);
      const ctx = context(["accommodation", "restaurant"]);
      const first = listWorkspaces(s, ctx)[0]?.path;
      if (first) expect(first).toBe(resolveLanding(s, ctx));
    }
  });

  test("a multi-role login (waiter + cashier) reaches both workflows from one identity", () => {
    const both = snapshotFor("WAITER", ["kitchen_orders", "restaurant.tables.view", "payments"]);
    const list = paths(both, ["restaurant"]);
    expect(list).toContain("/dashboard/kitchen"); // waiter work
    expect(list).toContain("/dashboard/payments"); // cashier work
    expect(
      paths(snapshotFor("WAITER", ["kitchen_orders", "restaurant.tables.view"]), ["restaurant"]),
    ).not.toContain("/dashboard/payments");
  });

  test("capabilities from a different branch never leak into this one: snapshots are per branch", () => {
    // Peter: reception at P1, cashier at P2 — the server returns a different `effective` set per branch.
    const atP1 = snapshotFor("RECEPTION", ["reservations"]);
    const atP2 = snapshotFor("RECEPTION", ["payments"]);
    expect(paths(atP1, ["accommodation"])).toContain("/dashboard/frontdesk");
    expect(paths(atP1, ["accommodation"])).not.toContain("/dashboard/payments");
    expect(paths(atP2, ["accommodation"])).toContain("/dashboard/payments");
    expect(paths(atP2, ["accommodation"])).not.toContain("/dashboard/frontdesk");
    expect(capabilityQueryKey("u1", "P1")).not.toEqual(capabilityQueryKey("u1", "P2"));
    expect(capabilityQueryKey("u1", "P1")).not.toEqual(capabilityQueryKey("u1"));
    expect(capabilityQueryKey("u1")).toEqual(["capabilities", "u1"]); // unchanged when no branch is selected
  });

  test("business-unit scope is respected: a restaurant role in a branch with no Restaurant installed has no restaurant workspace", () => {
    const s = snapshotFor("WAITER", ["restaurant.dashboard.view", "restaurant.tables.view"]);
    expect(paths(s, ["accommodation"])).not.toContain("/dashboard/restaurant");
    expect(paths(s, ["restaurant"])).toContain("/dashboard/restaurant");
  });

  test("a standalone Restaurant organization works with no Accommodation active", () => {
    const waiter = snapshotFor("WAITER", ["kitchen_orders", "restaurant.tables.view"]);
    const list = paths(waiter, ["restaurant"]);
    expect(list).toContain("/dashboard/kitchen");
    expect(list).not.toContain("/dashboard/frontdesk");
    expect(resolveLanding(waiter, context(["restaurant"]))).not.toBe(
      "/dashboard/access-unavailable",
    );
  });

  test("nothing is listed unless the snapshot is ready; the list never grants anything the route gate would refuse", () => {
    const notReady = snapshotFromCatalog({
      resources: [...RESOURCES],
      legacyImplications: LEGACY_IMPLIED_RESOURCES as Record<string, string[][]>,
      me: {
        role: "X",
        roleName: "X",
        bypassesPermissionChecks: false,
        branchScope: "OWN_BRANCH",
        explicit: [],
        effective: [],
        impliedBy: {},
      },
    });
    expect(listWorkspaces(notReady, context(["restaurant"])).length).toBe(0);
    const s = snapshotFor("CUSTOM", ["kitchen_orders", "reservations", "payments"]);
    const ctx = context(["accommodation", "restaurant"]);
    for (const w of listWorkspaces(s, ctx))
      expect(evaluateRouteAccess(w.path, s, ctx).state).toBe("allowed");
    expect(
      listWorkspaces(owner(), context(["restaurant"], { propertySelected: true })).some((w) =>
        w.path.startsWith("/dashboard/owner"),
      ),
    ).toBe(false);
  });

  test("the snapshot carries the branch and the role assignments in force there", () => {
    const s = snapshotFromCatalog({
      resources: [...RESOURCES],
      legacyImplications: LEGACY_IMPLIED_RESOURCES as Record<string, string[][]>,
      me: {
        role: "WAITER",
        roleName: "Waiter",
        bypassesPermissionChecks: false,
        branchScope: "OWN_BRANCH",
        explicit: ["kitchen_orders"],
        effective: ["kitchen_orders", "payments"],
        impliedBy: {},
        branchId: "P1",
        roles: [
          {
            roleKey: "WAITER",
            roleName: "Waiter",
            source: "PRIMARY",
            assignmentId: null,
            businessUnitId: "restaurant",
          },
          {
            roleKey: "CASHIER",
            roleName: "Cashier",
            source: "ASSIGNMENT",
            assignmentId: "a1",
            businessUnitId: null,
          },
        ],
      },
    });
    expect(s.branchId).toBe("P1");
    expect(s.activeRoles.map((r) => r.roleKey)).toEqual(["WAITER", "CASHIER"]);
    // An older server that omits the new fields still produces a valid snapshot.
    expect(snapshotFor("WAITER", ["kitchen_orders"]).activeRoles).toEqual([]);
  });
});
