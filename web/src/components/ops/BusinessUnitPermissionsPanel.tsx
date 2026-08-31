import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { Checkbox } from "@/components/ui/checkbox";
import {
  getPermissionGrid,
  setRoleResources,
  RESOURCE_LABELS,
  type PermissionRole,
  type Resource,
} from "@/lib/api/permissions";
import { resourcesForBusinessUnit } from "@/lib/business-unit-resources";

// EPIC1 gap-closure (user feedback, 2026-08-30) — "each business unit
// needs its own staff permissions well defined." Same role→resource
// grid and toggle mechanics as the master /dashboard/permissions page
// (kept, unchanged, and still the only place to configure the handful
// of resources shared across every unit — staff/finance/inventory/
// suppliers/reports, see business-unit-resources.ts's own comment), just
// pre-filtered to the resources that belong to this one Business Unit so
// a GM isn't scrolling through every other unit's toggles too. Toggling
// still sends the role's FULL resource set (grid.data's real state, not
// the filtered view) — nothing outside this BU's slice is ever touched.
const ROLE_LABELS: Record<PermissionRole, string> = {
  GM: "General Manager",
  FRONT_DESK: "Front Desk",
  HOUSEKEEPING: "Housekeeping",
  KITCHEN: "Kitchen",
  LAUNDRY: "Laundry",
  SECURITY: "Security",
  ACCOUNTING: "Accounting",
};

export function BusinessUnitPermissionsPanel({ businessUnitId, businessUnitLabel }: { businessUnitId: string; businessUnitLabel: string }) {
  const queryClient = useQueryClient();
  const [openRole, setOpenRole] = useState<PermissionRole | null>(null);
  const buResources = new Set(resourcesForBusinessUnit(businessUnitId));

  const grid = useQuery({ queryKey: ["role-permissions"], queryFn: getPermissionGrid });

  const update = useMutation({
    mutationFn: ({ role, resources }: { role: PermissionRole; resources: Resource[] }) => setRoleResources(role, resources),
    onSuccess: (data) => {
      queryClient.setQueryData(["role-permissions"], data);
      queryClient.invalidateQueries({ queryKey: ["my-permissions"] });
      toast.success("Permissions updated");
    },
    onError: () => toast.error("Could not update permissions."),
  });

  const toggle = (role: PermissionRole, resource: Resource, currentlyGranted: boolean) => {
    const roleRow = grid.data?.find((r) => r.role === role);
    if (!roleRow) return;
    const nextResources = currentlyGranted
      ? roleRow.resources.filter((r) => r.granted && r.resource !== resource).map((r) => r.resource)
      : [...roleRow.resources.filter((r) => r.granted).map((r) => r.resource), resource];
    update.mutate({ role, resources: nextResources });
  };

  if (buResources.size === 0) {
    return null;
  }

  return (
    <div className="mt-8">
      <h2 className="font-sans text-lg font-semibold tracking-tight">{businessUnitLabel} permissions</h2>
      <p className="mt-1 text-sm text-subtle">
        What each staff role can see and do in {businessUnitLabel}. For staff accounts, finance, inventory, suppliers,
        and reports — shared across every unit — see the full{" "}
        <a href="/dashboard/permissions" className="underline underline-offset-2">
          Staff Permissions
        </a>{" "}
        page.
      </p>

      <div className="mt-4 space-y-3">
        {grid.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : (
          (grid.data ?? []).map((row) => {
            const scopedResources = row.resources.filter((r) => buResources.has(r.resource));
            if (scopedResources.length === 0) return null;
            const grantedCount = scopedResources.filter((r) => r.granted).length;
            const isOpen = openRole === row.role;
            return (
              <Panel key={row.role} title={`${ROLE_LABELS[row.role]} · ${grantedCount} of ${scopedResources.length} granted`}>
                <div className="p-4">
                  <button onClick={() => setOpenRole(isOpen ? null : row.role)} className="btn-ghost text-xs">
                    {isOpen ? "Hide" : "Edit permissions"}
                  </button>
                  {isOpen && (
                    <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {scopedResources.map(({ resource, granted }) => (
                        <label key={resource} className="flex items-center gap-2 text-sm">
                          <Checkbox
                            checked={granted}
                            disabled={update.isPending}
                            onCheckedChange={() => toggle(row.role, resource, granted)}
                          />
                          {RESOURCE_LABELS[resource]}
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </Panel>
            );
          })
        )}
      </div>
    </div>
  );
}
