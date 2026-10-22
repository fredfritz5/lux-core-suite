// Shared fixtures for the WP-8A2 capability tests.
//
// Snapshots are built from the BACKEND's own permission catalog module
// (RESOURCES, DEFAULT_ROLE_RESOURCES, LEGACY_IMPLIED_RESOURCES,
// expandEffectiveResources) — imported directly, not copied — so these
// tests judge the frontend against the exact effective sets
// GET /permissions/catalog would return.
import {
  DEFAULT_ROLE_RESOURCES,
  LEGACY_IMPLIED_RESOURCES,
  RESOURCES,
  expandEffectiveResources,
} from "../../../backend/src/modules/permissions/permissionCatalog";
import { snapshotFromCatalog, type CapabilitySnapshot } from "../../src/lib/capabilities/model";
import type { AccessContext } from "../../src/lib/capabilities/route-registry";

export { DEFAULT_ROLE_RESOURCES, LEGACY_IMPLIED_RESOURCES, RESOURCES };

export const ALL_UNITS = [
  "accommodation",
  "restaurant",
  "bar",
  "coffee_shop",
  "spa",
  "gym",
  "conference_events",
  "laundry_services",
  "pool_recreation",
  "transportation",
];

export function snapshotFor(
  role: string,
  explicit: readonly string[],
  opts: { bypass?: boolean; branchScope?: "UNRESTRICTED" | "OWN_BRANCH" | "NO_ACCESS" } = {},
): CapabilitySnapshot {
  const bypass = opts.bypass ?? false;
  const effective = bypass ? [...RESOURCES] : [...expandEffectiveResources(explicit)];
  return snapshotFromCatalog({
    resources: [...RESOURCES],
    legacyImplications: LEGACY_IMPLIED_RESOURCES as Record<string, string[][]>,
    me: {
      role,
      roleName: role,
      bypassesPermissionChecks: bypass,
      branchScope: opts.branchScope ?? (bypass ? "UNRESTRICTED" : "OWN_BRANCH"),
      explicit: bypass ? [] : [...explicit],
      effective,
      impliedBy: {},
    },
  });
}

export const owner = () => snapshotFor("OWNER", [], { bypass: true });
export const systemRole = (role: string) => snapshotFor(role, DEFAULT_ROLE_RESOURCES[role] ?? []);

// The explicit grants an EXISTING (pre-WP-8A1) tenant's roles still hold:
// the defaults minus the five WP-8A1 keys, which such tenants only receive
// through LEGACY_IMPLIED_RESOURCES.
// WP-8B: `audit.view` is likewise absent from existing tenants' stored grants
// and, unlike the WP-8A1 keys, has NO legacy implication.
const WP8A1_KEYS = new Set(["accommodation.reservations.view", "accommodation.payments.refund", "guests.view", "guests.manage", "payments.refund"]);
const WP8B_KEYS = new Set(["audit.view"]);
export const legacyTenantRole = (role: string) =>
  snapshotFor(role, (DEFAULT_ROLE_RESOURCES[role] ?? []).filter((k) => !WP8A1_KEYS.has(k) && !WP8B_KEYS.has(k)));

export function context(units: readonly string[], opts: Partial<AccessContext> = {}): AccessContext {
  return {
    activeUnits: new Set(units),
    propertySelected: opts.propertySelected ?? true,
    canSelectBranch: opts.canSelectBranch ?? false,
    activeAccommodationModels: opts.activeAccommodationModels ?? new Set(["HOTEL_LODGE"]),
    accommodationModelsError: opts.accommodationModelsError ?? false,
  };
}
