import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateRouteAccess, findRouteRule } from "../../src/lib/capabilities/route-registry";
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

describe("retired setup surfaces (AC-S2)", () => {
  test("the old setup and guide URLs are no longer registered routes", () => {
    expect(findRouteRule(SETUP)).toBeUndefined();
    expect(findRouteRule("/dashboard/setup")).toBeUndefined();
  });

  test("no navigation entry or page file for the setup guide remains", () => {
    const nav = read("lib/role-nav.tsx");
    expect(nav).not.toContain("/dashboard/accommodation/setup");
    expect(nav).not.toContain('"/dashboard/setup"');
    for (const file of ["routes/dashboard.accommodation.setup.tsx", "routes/dashboard.setup.tsx", "components/accommodation/SetupBanner.tsx", "components/accommodation/OperatingModelsSheet.tsx"]) {
      expect(() => read(file)).toThrow();
    }
  });
});

describe("Owner Accommodation portfolio", () => {
  test("is an Owner portfolio page, independent of a selected branch", () => {
    const rule = findRouteRule(OWNER_ACCOMMODATION);
    expect(rule?.requirement).toEqual({ derived: "platform.portfolio" });
    expect(rule?.businessUnits).toBeUndefined();
    expect(evaluateRouteAccess(OWNER_ACCOMMODATION, owner(), context([])).state).toBe("allowed");
    expect(evaluateRouteAccess(OWNER_ACCOMMODATION, systemRole("GM"), context(["accommodation"])).state).toBe("denied");
  });

  test("lists branches with room counts and enters a branch through the existing branch flow, with no model controls", () => {
    const page = read("routes/dashboard.owner.accommodation.tsx");
    expect(page).toContain("listRooms");
    expect(page).toContain("setSelectedPropertyId(propertyId)");
    expect(page).toContain("landingForBranch(propertyId)");
    for (const gone of ["getOwnerAccommodationPortfolio", "setOwnerAccommodationModels", "operating model"]) {
      expect(page.replace(/\/\/.*$/gm, "").toLowerCase()).not.toContain(gone.toLowerCase());
    }
    expect(read("lib/role-nav.tsx")).toContain('"/dashboard/owner/accommodation"');
  });
});

describe("Help & Getting Started in the menu", () => {
  test("is offered to every signed-in user", () => {
    expect(read("lib/role-nav.tsx")).toContain('"/dashboard/help"');
    expect(findRouteRule("/dashboard/help")).toBeDefined();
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
