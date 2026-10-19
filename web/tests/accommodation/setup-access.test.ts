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
const SRC = join(import.meta.dir, "../../src");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

describe("UI-1 — Accommodation Setup route", () => {
  test("registered with the setup-status API's requirement and the Accommodation gate", () => {
    const rule = findRouteRule(SETUP);
    expect(rule).toBeDefined();
    expect(rule!.requirement).toEqual({ anyOf: ["properties"] });
    expect(rule!.businessUnits).toEqual(["accommodation"]);
  });

  test("Owner and GM open it; Front Desk, Housekeeping and Accountant do not", () => {
    const acc = context(["accommodation"]);
    expect(evaluateRouteAccess(SETUP, owner(), acc).state).toBe("allowed");
    expect(evaluateRouteAccess(SETUP, systemRole("GM"), acc).state).toBe("allowed");
    for (const role of ["FRONT_DESK", "HOUSEKEEPING", "ACCOUNTING"]) {
      const access = evaluateRouteAccess(SETUP, systemRole(role), acc);
      expect(access.state === "denied" && access.reason).toBe("permission");
    }
  });

  test("a custom Branch Manager role with `properties` opens it; one without does not", () => {
    const acc = context(["accommodation"]);
    expect(
      evaluateRouteAccess(SETUP, snapshotFor("BRANCH_MANAGER", ["properties", "staff"]), acc).state,
    ).toBe("allowed");
    expect(
      evaluateRouteAccess(SETUP, snapshotFor("BRANCH_MANAGER", ["staff", "reports"]), acc).state,
    ).toBe("denied");
  });

  test("denied where Accommodation is not active (Restaurant-only branch)", () => {
    const access = evaluateRouteAccess(SETUP, systemRole("GM"), context(["restaurant"]));
    expect(access.state === "denied" && access.reason).toBe("business-unit");
  });
});

describe("UI-1 — navigation entry (D-04)", () => {
  const nav = read("lib/role-nav.tsx").split("export const NAV")[1]!.split("];")[0]!;
  const entry = { to: SETUP };

  test("a static entry in the Branch section", () => {
    expect(nav).toMatch(
      /label: "Accommodation Setup", to: "\/dashboard\/accommodation\/setup"[^}]*section: "Branch"/,
    );
  });

  test("visible exactly when the route is allowed (Owner/GM yes; Front Desk/Housekeeping/custom-without-key no)", () => {
    const acc = context(["accommodation"]);
    expect(isNavEntryVisible(entry, owner(), acc)).toBe(true);
    expect(isNavEntryVisible(entry, systemRole("GM"), acc)).toBe(true);
    expect(isNavEntryVisible(entry, legacyTenantRole("GM"), acc)).toBe(true);
    expect(isNavEntryVisible(entry, systemRole("FRONT_DESK"), acc)).toBe(false);
    expect(isNavEntryVisible(entry, systemRole("HOUSEKEEPING"), acc)).toBe(false);
    expect(isNavEntryVisible(entry, snapshotFor("LOBBY", ["reservations"]), acc)).toBe(false);
    expect(isNavEntryVisible(entry, systemRole("GM"), context(["restaurant"]))).toBe(false);
  });
});

describe("UI-0 — accommodation actions map one-to-one to backend keys", () => {
  test("action requirements", () => {
    expect(ACTIONS["accommodation.configureModels"]).toEqual({
      anyOf: ["accommodation.models.configure"],
    });
    expect(ACTIONS["accommodation.setOrgDefault"]).toEqual({
      anyOf: ["accommodation.models.configure"],
      derived: "platform.portfolio",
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

  test("GM (branch-restricted): configure models but never the organization default (A-4)", () => {
    for (const gm of [systemRole("GM"), legacyTenantRole("GM")]) {
      expect(canPerform(gm, "accommodation.configureModels")).toBe(true);
      expect(canPerform(gm, "accommodation.manageInventory")).toBe(true);
      expect(canPerform(gm, "accommodation.setOrgDefault")).toBe(false);
    }
  });

  test("Front Desk / Housekeeping: view availability only, no configuration", () => {
    for (const role of ["FRONT_DESK", "HOUSEKEEPING"]) {
      const s = systemRole(role);
      expect(canPerform(s, "accommodation.viewAvailability")).toBe(true);
      expect(canPerform(s, "accommodation.configureModels")).toBe(false);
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

  test("custom role with only accommodation.models.configure can configure, but not edit unit types (F7)", () => {
    const s = snapshotFor("MODEL_ADMIN", ["accommodation.models.configure"]);
    expect(canPerform(s, "accommodation.configureModels")).toBe(true);
    expect(canPerform(s, "accommodation.manageUnitTypes")).toBe(false);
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
