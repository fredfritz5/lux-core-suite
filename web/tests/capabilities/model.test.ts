import { describe, expect, test } from "bun:test";
import {
  emptySnapshot,
  evaluateRequirement,
  expandEffective,
  hasDerived,
  implicationSources,
  can,
} from "../../src/lib/capabilities/model";
import { LEGACY_IMPLIED_RESOURCES, RESOURCES, legacyTenantRole, owner, snapshotFor, systemRole } from "./fixtures";

describe("capability snapshot — fail closed", () => {
  for (const status of ["loading", "error", "unauthenticated"] as const) {
    test(`${status}: nothing is allowed, not even an empty requirement`, () => {
      const s = emptySnapshot(status);
      expect(evaluateRequirement(s, {}).allowed).toBe(false);
      expect(evaluateRequirement(s, { anyOf: ["reports"] }).allowed).toBe(false);
      expect(can(s, "reports")).toBe(false);
      expect(hasDerived(s, "platform.portfolio")).toBe(false);
    });
  }

  test("an empty requirement means 'any authenticated user' once loaded", () => {
    expect(evaluateRequirement(snapshotFor("NOTHING", []), {}).allowed).toBe(true);
  });
});

describe("requirements", () => {
  const fd = systemRole("FRONT_DESK");
  test("anyOf / allOf / derived", () => {
    expect(evaluateRequirement(fd, { anyOf: ["reports", "reservations"] }).allowed).toBe(true);
    expect(evaluateRequirement(fd, { allOf: ["payments", "reservations"] }).allowed).toBe(true);
    expect(evaluateRequirement(fd, { allOf: ["payments", "accounting"] }).allowed).toBe(false);
    const res = evaluateRequirement(fd, { derived: "platform.ownerAdministration" });
    expect(res.allowed).toBe(false);
    expect(res.missingDerived).toBe("platform.ownerAdministration");
  });

  test("missing keys are reported for the access-denied explanation", () => {
    expect(evaluateRequirement(fd, { anyOf: ["accounting", "reports"] }).missing).toEqual(["accounting", "reports"]);
  });
});

describe("derived platform capabilities", () => {
  test("Owner (bypass) has portfolio scope and owner administration and every key", () => {
    const o = owner();
    expect(hasDerived(o, "platform.portfolio")).toBe(true);
    expect(hasDerived(o, "platform.ownerAdministration")).toBe(true);
    for (const r of RESOURCES) expect(can(o, r)).toBe(true);
  });

  test("GM holds every operational key except settings/business_units_manage but has no portfolio or owner administration", () => {
    const gm = systemRole("GM");
    expect(hasDerived(gm, "platform.portfolio")).toBe(false);
    expect(hasDerived(gm, "platform.ownerAdministration")).toBe(false);
    expect(can(gm, "settings")).toBe(false);
    expect(can(gm, "reports")).toBe(true);
  });

  test("a custom role NAMED like the owner but without bypass gets no portfolio scope", () => {
    // Portfolio is the server's bypass flag, never a label.
    const fake = snapshotFor("SUPER_OWNER", ["reports"]);
    expect(hasDerived(fake, "platform.portfolio")).toBe(false);
    expect(hasDerived(fake, "platform.ownerAdministration")).toBe(false);
  });
});

describe("legacy implications mirror the backend exactly", () => {
  test("existing-tenant Front Desk effectively holds the WP-8A1 view keys without explicit grants", () => {
    const s = legacyTenantRole("FRONT_DESK");
    expect(s.explicit.has("guests.view")).toBe(false);
    expect(can(s, "guests.view")).toBe(true);
    expect(can(s, "accommodation.reservations.view")).toBe(true);
    expect(can(s, "guests.manage")).toBe(true);
    // PF-11 stays closed: payments alone never implies refunds
    expect(can(s, "payments.refund")).toBe(false);
    expect(can(s, "accommodation.payments.refund")).toBe(false);
  });

  test("expandEffective / implicationSources", () => {
    const eff = expandEffective(["payments", "accounting"], LEGACY_IMPLIED_RESOURCES as Record<string, string[][]>);
    expect(eff.has("payments.refund")).toBe(true);
    expect(implicationSources("guests.view", ["reservations", "guests.view"], LEGACY_IMPLIED_RESOURCES as Record<string, string[][]>)).toEqual([
      ["reservations"],
    ]);
    expect(implicationSources("guests.view", ["guests.view"], LEGACY_IMPLIED_RESOURCES as Record<string, string[][]>)).toEqual([]);
  });
});
