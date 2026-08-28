import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { Checkbox } from "@/components/ui/checkbox";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import {
  getPermissionGrid,
  setRoleResources,
  RESOURCE_LABELS,
  type PermissionRole,
  type Resource,
} from "@/lib/api/permissions";

export const Route = createFileRoute("/dashboard/permissions")({
  head: () => ({ meta: [{ title: "Staff Permissions — Owner" }, { name: "robots", content: "noindex" }] }),
  component: PermissionsPage,
});

const ROLE_LABELS: Record<PermissionRole, string> = {
  GM: "General Manager",
  FRONT_DESK: "Front Desk",
  HOUSEKEEPING: "Housekeeping",
  KITCHEN: "Kitchen",
  LAUNDRY: "Laundry",
  SECURITY: "Security",
  ACCOUNTING: "Accounting",
};

function PermissionsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  // Which role's row is expanded — showing all ~23 resources for all 7
  // roles at once would be a wall of checkboxes; one role open at a time
  // reads far more like a real settings page.
  const [openRole, setOpenRole] = useState<PermissionRole | null>(null);

  const grid = useQuery({ queryKey: ["role-permissions"], queryFn: getPermissionGrid, enabled: isReady });

  const update = useMutation({
    mutationFn: ({ role, resources }: { role: PermissionRole; resources: Resource[] }) => setRoleResources(role, resources),
    onSuccess: (data) => {
      queryClient.setQueryData(["role-permissions"], data);
      // Every other signed-in staff member's nav is cached under this key
      // too — invalidating it means anyone currently online sees the
      // change reflected within react-query's normal refetch behavior,
      // not just on their next full page load.
      queryClient.invalidateQueries({ queryKey: ["my-permissions"] });
      toast.success("Permissions updated");
    },
    onError: () => toast.error("Could not update permissions."),
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const toggle = (role: PermissionRole, resource: Resource, currentlyGranted: boolean) => {
    const roleRow = grid.data?.find((r) => r.role === role);
    if (!roleRow) return;
    const nextResources = currentlyGranted
      ? roleRow.resources.filter((r) => r.granted && r.resource !== resource).map((r) => r.resource)
      : [...roleRow.resources.filter((r) => r.granted).map((r) => r.resource), resource];
    update.mutate({ role, resources: nextResources });
  };

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <ShieldCheck className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff Permissions</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Control exactly what each staff role can see and do. Owner always has full access — nothing here can lock you
        out of your own account.
      </p>

      <div className="mt-8 space-y-3">
        {grid.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : (
          (grid.data ?? []).map((row) => {
            const grantedCount = row.resources.filter((r) => r.granted).length;
            const isOpen = openRole === row.role;
            return (
              <Panel key={row.role} title={`${ROLE_LABELS[row.role]} · ${grantedCount} granted`}>
                <div className="p-4">
                  <button
                    onClick={() => setOpenRole(isOpen ? null : row.role)}
                    className="btn-ghost text-xs"
                  >
                    {isOpen ? "Hide" : "Edit permissions"}
                  </button>
                  {isOpen && (
                    <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {row.resources.map(({ resource, granted }) => (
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
    </OpsShell>
  );
}
