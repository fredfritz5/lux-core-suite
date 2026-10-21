import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateRouteAccess, findRouteRule } from "../../src/lib/capabilities/route-registry";
import { isNavEntryVisible } from "../../src/lib/capabilities/nav";
import { ACTIONS, canPerform } from "../../src/lib/capabilities/actions";
import {
  context,
  legacyTenantRole,
  owner,
  snapshotFor,
  systemRole,
} from "../capabilities/fixtures";

const SETUP = "/dashboard/accommodation/setup";
const OWNER_ACCOMMODATION = "/dashboard/owner/accommodation";
const SRC = join(import.meta.dir, "../../src");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

describe("UI-1 — Accommodation Setup route", () => {
  test("legacy branch URL is Owner-only and no longer depends on a selected Accommodation branch", () => {
    const rule = findRouteRule(SETUP);
    expect(rule).toBeDefined();
    expect(rule!.requirement).toEqual({ derived: "platform.ownerAdministration" });
    expect(rule!.businessUnits).toBeUndefined();
    expect(read("routes/dashboard.accommodation.setup.tsx")).toContain('redirect({ to: "/dashboard/owner/accommodation" })');
  });

  test("only Owners can open the legacy redirect, regardless of current branch selection", () => {
    expect(evaluateRouteAccess(SETUP, owner(), context([])).state).toBe("allowed");
    for (const role of ["GM", "FRONT_DESK", "HOUSEKEEPING", "ACCOUNTING"]) {
      expect(evaluateRouteAccess(SETUP, systemRole(role), context(["accommodation"])).state).toBe("denied");
    }
  });

});

describe("Owner Accommodation portfolio", () => {
  test("is an Owner portfolio page, independent of a selected branch or active Accommodation gate", () => {
    const rule = findRouteRule(OWNER_ACCOMMODATION);
    expect(rule?.requirement).toEqual({ derived: "platform.portfolio" });
    expect(rule?.businessUnits).toBeUndefined();
    expect(evaluateRouteAccess(OWNER_ACCOMMODATION, owner(), context([])).state).toBe("allowed");
    expect(evaluateRouteAccess(OWNER_ACCOMMODATION, systemRole("GM"), context(["accommodation"])).state).toBe("denied");
  });

  test("loads persisted branch data, saves owner defaults, and enters a branch through the existing branch flow", () => {
    const page = read("routes/dashboard.owner.accommodation.tsx");
    expect(page).toContain("getOwnerAccommodationPortfolio");
    expect(page).toContain("setOwnerAccommodationModels");
    expect(page).toContain("setSelectedPropertyId(propertyId)");
    expect(page).toContain("landingForBranch(propertyId)");
    const nav = read("lib/role-nav.tsx");
    expect(nav).toContain('"/dashboard/owner/accommodation"');
  });
});

describe("UI-1 — navigation entry (D-04)", () => {
  const nav = read("lib/role-nav.tsx").split("export const NAV")[1]!.split("];")[0]!;
  const entry = { to: SETUP };

  test("strategic Accommodation Setup is absent from the Branch navigation", () => {
    expect(nav).not.toContain('to: "/dashboard/accommodation/setup"');
  });

  test("the old setup URL is visible only to Owners; it is not an operational branch menu item", () => {
    const acc = context(["accommodation"]);
    expect(isNavEntryVisible(entry, owner(), acc)).toBe(true);
    expect(isNavEntryVisible(entry, systemRole("GM"), acc)).toBe(false);
    expect(isNavEntryVisible(entry, legacyTenantRole("GM"), acc)).toBe(false);
    expect(isNavEntryVisible(entry, systemRole("FRONT_DESK"), acc)).toBe(false);
    expect(isNavEntryVisible(entry, systemRole("HOUSEKEEPING"), acc)).toBe(false);
    expect(isNavEntryVisible(entry, snapshotFor("LOBBY", ["reservations"]), acc)).toBe(false);
    expect(isNavEntryVisible(entry, systemRole("GM"), context(["restaurant"]))).toBe(false);
  });
});

describe("UI-0 — accommodation actions map one-to-one to backend keys", () => {
  test("action requirements", () => {
    expect(ACTIONS["accommodation.configureModels"]).toEqual({
      derived: "platform.ownerAdministration",
    });
    expect(ACTIONS["accommodation.setOrgDefault"]).toEqual({
      derived: "platform.ownerAdministration",
    });
    expect(ACTIONS["accommodation.configureEligibility"]).toEqual({
      anyOf: ["accommodation.inventory.manage"],
    });
    expect(ACTIONS["accommodation.manageInventory"]).toEqual({
      anyOf: ["accommodation.inventory.manage"],
    });
    expect(ACTIONS["accommodation.manageUnitTypes"]).toEqual({ anyOf: ["properties"] });
    expect(ACTIONS["accommodation.viewAvailability"]).toEqual({
      anyOf: ["accommodation.availability.view"],
    });
    expect(ACTIONS["accommodation.manageBlocks"]).toEqual({
      anyOf: ["accommodation.blocks.manage"],
    });
  });

  test("Owner: everything, including the organization default", () => {
    for (const a of [
      "accommodation.configureModels",
      "accommodation.setOrgDefault",
      "accommodation.manageInventory",
      "accommodation.manageUnitTypes",
    ] as const) {
      expect(canPerform(owner(), a)).toBe(true);
    }
  });

  test("GM (branch-restricted): manages unit offerings but cannot change strategic operating models", () => {
    for (const gm of [systemRole("GM"), legacyTenantRole("GM")]) {
      expect(canPerform(gm, "accommodation.configureModels")).toBe(false);
      expect(canPerform(gm, "accommodation.configureEligibility")).toBe(true);
      expect(canPerform(gm, "accommodation.manageInventory")).toBe(true);
      expect(canPerform(gm, "accommodation.setOrgDefault")).toBe(false);
    }
  });

  test("Front Desk / Housekeeping: view availability only, no configuration", () => {
    for (const role of ["FRONT_DESK", "HOUSEKEEPING"]) {
      const s = systemRole(role);
      expect(canPerform(s, "accommodation.viewAvailability")).toBe(true);
      expect(canPerform(s, "accommodation.configureModels")).toBe(false);
      expect(canPerform(s, "accommodation.configureEligibility")).toBe(false);
      expect(canPerform(s, "accommodation.manageInventory")).toBe(false);
      expect(canPerform(s, "accommodation.manageUnitTypes")).toBe(false);
    }
  });

  test("Accountant: no accommodation configuration at all", () => {
    const s = systemRole("ACCOUNTING");
    for (const a of [
      "accommodation.configureModels",
      "accommodation.manageInventory",
      "accommodation.viewAvailability",
      "accommodation.manageBlocks",
    ] as const) {
      expect(canPerform(s, a)).toBe(false);
    }
  });

  test("strategic model permission alone cannot bypass Owner-only strategy; inventory permission controls offerings", () => {
    const s = snapshotFor("MODEL_ADMIN", ["accommodation.models.configure"]);
    expect(canPerform(s, "accommodation.configureModels")).toBe(false);
    expect(canPerform(s, "accommodation.configureEligibility")).toBe(false);
    expect(canPerform(s, "accommodation.manageUnitTypes")).toBe(false);
    const inventory = snapshotFor("BRANCH_INVENTORY", ["accommodation.inventory.manage"]);
    expect(canPerform(inventory, "accommodation.configureEligibility")).toBe(true);
  });
});

describe("UI-1 — honest page content", () => {
  const page =
    read("routes/dashboard.accommodation.setup.tsx") +
    read("components/accommodation/SetupPanels.tsx");

  test("no Activate action exists anywhere on the setup page (D-03, F8)", () => {
    expect(page).not.toMatch(/>\s*Activate\b/);
  });

  test("model settings the backend stores but nothing reads are not exposed (D-06)", () => {
    for (const key of [
      "checkInStyle",
      "housekeepingCadence",
      "defaultMinStayNights",
      "defaultRentDueDay",
      "defaultNoticePeriodDays",
    ]) {
      expect(page).not.toContain(key);
      expect(read("components/accommodation/OperatingModelsSheet.tsx")).not.toContain(key);
    }
  });

  test("every gated control on the page uses the WP-8A2 action map, not a role name", () => {
    expect(page).not.toMatch(/role\s*===\s*"(OWNER|GM)"/);
    expect(page).toContain('canPerform(snapshot, "accommodation.configureModels")');
    expect(page).toContain('canPerform(snapshot, "accommodation.setOrgDefault")');
  });
});
