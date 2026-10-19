import { PermissionGrid } from "@/components/ops/PermissionGrid";
import { resourcesForBusinessUnit } from "@/lib/business-unit-resources";

// EPIC1 gap-closure (user feedback, 2026-08-30) — "each business unit
// needs its own staff permissions well defined." The same grid as the
// master /dashboard/permissions page (still the only place to configure
// the resources shared across every unit — staff/finance/inventory/
// suppliers/reports, see business-unit-resources.ts's own comment), just
// pre-filtered to the resources that belong to this one Business Unit.
// Toggling still sends the role's FULL explicit set, so nothing outside
// this unit's slice is ever touched.
//
// WP-8A2 — now renders the shared PermissionGrid: custom roles are listed,
// and implied (still-effective) keys are shown as such instead of as an
// unticked box. Rendered only for the Owner (the server enforces
// requireRole("OWNER") on the grid either way).
export function BusinessUnitPermissionsPanel({ businessUnitId, businessUnitLabel }: { businessUnitId: string; businessUnitLabel: string }) {
  const buResources = new Set<string>(resourcesForBusinessUnit(businessUnitId));
  if (buResources.size === 0) {
    return null;
  }

  return (
    <div className="mt-8">
      <h2 className="font-sans text-lg font-semibold tracking-tight">{businessUnitLabel} permissions</h2>
      <p className="mt-1 text-sm text-subtle">
        What each staff role can see and do in {businessUnitLabel}. For staff accounts, finance, inventory, suppliers, and
        reports (shared across every unit), see the full{" "}
        <a href="/dashboard/permissions" className="underline underline-offset-2">
          Staff &amp; Permissions
        </a>{" "}
        workspace (Roles &amp; permissions tab).
      </p>
      <div className="mt-4">
        <PermissionGrid resourceFilter={(key) => buResources.has(key)} />
      </div>
    </div>
  );
}
