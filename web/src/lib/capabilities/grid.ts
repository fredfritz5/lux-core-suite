import { expandEffective, implicationSources } from "./model";

// WP-8A2 — the pure logic behind the Owner's permission grid. Fixes the
// WP-8A1 acceptance finding OPS-04: the old grid showed only explicit
// RolePermission rows, so unticking `guests.view` on Front Desk LOOKED
// like a revocation while `reservations` kept it effective through the
// backend's legacy implication. Every key is now classified into exactly
// one of the states below, using the backend's own explicit/effective/
// impliedBy answer (GET /permissions/catalog/roles), and every untick that
// would NOT actually revoke is explained before it is sent.
//
// Nothing here changes the backend's implication rules (D-P04 is a
// separate decision); it only makes their effect visible.

export type GrantState =
  | { kind: "explicit" } // stored grant
  | { kind: "implied"; sources: string[][] } // effective only via a legacy rule
  | { kind: "not-granted" };

export interface RoleAuthority {
  explicit: readonly string[];
  effective: readonly string[];
  impliedBy: Readonly<Record<string, string[][]>>;
}

export function grantState(role: RoleAuthority, key: string): GrantState {
  if (role.explicit.includes(key)) return { kind: "explicit" };
  if (role.effective.includes(key)) return { kind: "implied", sources: role.impliedBy[key] ?? [] };
  return { kind: "not-granted" };
}

export interface TogglePlan {
  // The full explicit set to send to PUT /role-permissions.
  nextExplicit: string[];
  // True when unticking `key` will NOT remove it from the effective set
  // (a legacy implication still grants it) — the Owner must be told.
  remainsEffective: boolean;
  // The requirement sets that will still imply `key` after the change.
  sources: string[][];
  // Keys that will STOP being effective as a side effect of removing `key`
  // (because `key` was itself a source of their implication).
  alsoRevokes: string[];
  // Ticking a key that was already effective through an implication:
  // stored explicitly, no change in effective access.
  alreadyEffective: boolean;
}

export function planToggle(role: RoleAuthority, key: string, implications: Readonly<Record<string, string[][]>>): TogglePlan {
  const explicit = new Set(role.explicit);
  const beforeEffective = expandEffective(explicit, implications);
  if (explicit.has(key)) {
    explicit.delete(key);
    const afterEffective = expandEffective(explicit, implications);
    const alsoRevokes = [...beforeEffective].filter((k) => k !== key && !afterEffective.has(k)).sort();
    return {
      nextExplicit: [...explicit].sort(),
      remainsEffective: afterEffective.has(key),
      sources: implicationSources(key, explicit, implications),
      alsoRevokes,
      alreadyEffective: false,
    };
  }
  explicit.add(key);
  return { nextExplicit: [...explicit].sort(), remainsEffective: true, sources: [], alsoRevokes: [], alreadyEffective: beforeEffective.has(key) };
}

// Which Business Unit (if any) a resource key only takes effect through.
// Dot-namespaced unit keys by prefix; plus the flat Accommodation keys
// whose backend routes sit behind gateRouter("accommodation").
// Platform-level keys (staff, payments, maintenance_report, ...) return
// undefined — they work regardless of installed units.
const UNIT_PREFIXES: Record<string, string> = {
  "restaurant.": "restaurant",
  "spa.": "spa",
  "gym.": "gym",
  "bar.": "bar",
  "conferenceEvents.": "conference_events",
  "coffeeShop.": "coffee_shop",
  "laundryServices.": "laundry_services",
  "poolRecreation.": "pool_recreation",
  "transportation.": "transportation",
  "accommodation.": "accommodation",
};
const ACCOMMODATION_GATED = new Set(["reservations", "channels", "housekeeping", "housekeeping_assign"]);

export function businessUnitForResource(key: string): string | undefined {
  if (ACCOMMODATION_GATED.has(key)) return "accommodation";
  for (const [prefix, unit] of Object.entries(UNIT_PREFIXES)) {
    if (key.startsWith(prefix)) return unit;
  }
  return undefined;
}

export interface UnitAvailability {
  id: string;
  name: string;
  installedAnywhere: boolean;
  entitled: boolean;
}

// Why a key currently does nothing for anyone in this organization, or
// undefined when it can take effect.
export function unavailabilityReason(key: string, units: readonly UnitAvailability[]): string | undefined {
  const unitId = businessUnitForResource(key);
  if (!unitId) return undefined;
  const unit = units.find((u) => u.id === unitId);
  if (!unit) return undefined;
  if (!unit.entitled) return `${unit.name} is not included in your subscription — this permission has no effect until it is.`;
  if (!unit.installedAnywhere) return `${unit.name} is not installed at any branch — this permission has no effect until it is.`;
  return undefined;
}
