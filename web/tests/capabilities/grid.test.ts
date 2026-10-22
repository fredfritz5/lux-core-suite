import { describe, expect, test } from "bun:test";
import { businessUnitForResource, grantState, planToggle, unavailabilityReason } from "../../src/lib/capabilities/grid";
import { DEFAULT_ROLE_RESOURCES, LEGACY_IMPLIED_RESOURCES } from "./fixtures";
import { expandEffectiveResources } from "../../../backend/src/modules/permissions/permissionCatalog";

const implications = LEGACY_IMPLIED_RESOURCES as Record<string, string[][]>;

// A role exactly as GET /permissions/catalog/roles describes it.
function role(explicit: string[]) {
  const effective = [...expandEffectiveResources(explicit)];
  const impliedBy: Record<string, string[][]> = {};
  for (const [k, sets] of Object.entries(implications)) {
    if (!explicit.includes(k) && effective.includes(k)) impliedBy[k] = sets.filter((s) => s.every((x) => explicit.includes(x)));
  }
  return { explicit, effective, impliedBy };
}

describe("permission grid — explicit vs effective vs implied (OPS-04)", () => {
  test("an implied key is shown as implied with its source, not as an unticked 'off' box", () => {
    const legacyFd = role(["reservations", "payments", "concierge"]);
    expect(grantState(legacyFd, "guests.view")).toEqual({ kind: "implied", sources: [["reservations"], ["payments"]] });
    expect(grantState(legacyFd, "reservations")).toEqual({ kind: "explicit" });
    expect(grantState(legacyFd, "payments.refund")).toEqual({ kind: "not-granted" });
  });

  test("unticking guests.view on a new-tenant Front Desk is flagged: it stays effective via reservations/payments", () => {
    const fd = role([...DEFAULT_ROLE_RESOURCES.FRONT_DESK]);
    const plan = planToggle(fd, "guests.view", implications);
    expect(plan.remainsEffective).toBe(true);
    expect(plan.sources).toEqual([["reservations"], ["payments"]]);
    expect(plan.nextExplicit).not.toContain("guests.view");
  });

  test("unticking a key with no implication genuinely revokes it", () => {
    const fd = role([...DEFAULT_ROLE_RESOURCES.FRONT_DESK]);
    const plan = planToggle(fd, "lost_found_manage", implications);
    expect(plan.remainsEffective).toBe(false);
    expect(plan.alsoRevokes).toEqual([]);
  });

  test("unticking the broad key reports what it implied that will also go", () => {
    const legacyFd = role(["reservations", "concierge"]);
    const plan = planToggle(legacyFd, "reservations", implications);
    expect(plan.remainsEffective).toBe(false);
    // P2 Package 1 and A3b add availability, hold and rate-plan reads,
    // all implied by `reservations` for legacy Hotel/Lodge roles.
    expect(plan.alsoRevokes).toEqual([
      "accommodation.availability.view",
      "accommodation.holds.manage",
      "accommodation.rates.view",
      "accommodation.reservations.view",
      "guests.manage",
      "guests.view",
    ]);
  });

  test("ticking an already-implied key is a no-op for access (stored explicitly)", () => {
    const legacyFd = role(["reservations"]);
    const plan = planToggle(legacyFd, "guests.view", implications);
    expect(plan.alreadyEffective).toBe(true);
    expect(plan.nextExplicit).toContain("guests.view");
  });

  test("refund keys are never implied by payments alone", () => {
    const cashier = role(["payments"]);
    expect(grantState(cashier, "accommodation.payments.refund").kind).toBe("not-granted");
    expect(grantState(cashier, "payments.refund").kind).toBe("not-granted");
  });
});

describe("permission grid — business-unit availability", () => {
  const units = [
    { id: "accommodation", name: "Accommodation", installedAnywhere: true, entitled: true },
    { id: "spa", name: "Spa", installedAnywhere: false, entitled: true },
    { id: "gym", name: "Gym", installedAnywhere: false, entitled: false },
  ];
  test("unit keys map to their unit; platform keys to none", () => {
    expect(businessUnitForResource("spa.appointments.view")).toBe("spa");
    expect(businessUnitForResource("reservations")).toBe("accommodation");
    expect(businessUnitForResource("staff")).toBeUndefined();
    expect(businessUnitForResource("maintenance_report")).toBeUndefined();
  });
  test("keys for missing / unentitled units are marked as having no effect", () => {
    expect(unavailabilityReason("spa.appointments.view", units)).toContain("not installed");
    expect(unavailabilityReason("gym.members.view", units)).toContain("subscription");
    expect(unavailabilityReason("reservations", units)).toBeUndefined();
    expect(unavailabilityReason("staff", units)).toBeUndefined();
  });
});
