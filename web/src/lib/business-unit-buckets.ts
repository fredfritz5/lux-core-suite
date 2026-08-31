import type { BusinessUnitSummary } from "@/lib/api/businessUnits";

export interface BusinessUnitBuckets {
  active: BusinessUnitSummary[];
  available: BusinessUnitSummary[];
  locked: BusinessUnitSummary[];
}

// Sorts the full catalog into what's active at a given scope, what's
// entitled but not yet activated there, and what the current plan doesn't
// include at all — shared by dashboard.subscription.tsx (tenant/property
// activation) and dashboard.properties.tsx (per-branch Business Unit
// visibility), so the categorization logic lives in exactly one place.
// entitledIds === null means "grandfathered" (no Subscription row at all)
// — every non-active unit is available, none locked, matching
// isBusinessUnitEntitled's own grandfather rule on the backend.
export function bucketBusinessUnits(
  allUnits: BusinessUnitSummary[],
  activeIds: Set<string>,
  entitledIds: Set<string> | null,
): BusinessUnitBuckets {
  const active: BusinessUnitSummary[] = [];
  const available: BusinessUnitSummary[] = [];
  const locked: BusinessUnitSummary[] = [];

  for (const unit of allUnits) {
    if (activeIds.has(unit.id)) {
      active.push(unit);
    } else if (entitledIds === null || entitledIds.has(unit.id)) {
      available.push(unit);
    } else {
      locked.push(unit);
    }
  }

  return { active, available, locked };
}
