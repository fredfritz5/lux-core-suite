import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Info, Loader2 } from "lucide-react";
import { Panel } from "@/components/ops/OpsShell";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ApiError } from "@/lib/api/client";
import { getRoleCatalog, resourceLabel, setRoleResources, type RoleAuthorityEntry } from "@/lib/api/permissions";
import { CAPABILITIES_QUERY_KEY, useCapabilities } from "@/hooks/use-capabilities";
import { businessUnitForResource, grantState, planToggle, unavailabilityReason, type TogglePlan } from "@/lib/capabilities/grid";

// WP-8A2 — the Owner's permission grid, rebuilt on the backend catalog
// (GET /permissions/catalog/roles) instead of a hand-copied key list and
// the 7 seeded roles only. For every role — system AND custom — each key
// shows exactly one of:
//   - Granted:        an explicit RolePermission row (checkbox ticked);
//   - Effective (implied): not stored, but granted anyway by a legacy
//     compatibility rule — the checkbox is unticked AND a clear "still
//     effective because ..." note is shown, never a silent unticked box;
//   - Not granted.
// Keys that cannot take effect because their Business Unit isn't installed
// or entitled are marked as such. Unticking a key that a legacy rule will
// keep effective is explained BEFORE anything is sent (the current model
// cannot express "keep `reservations`, revoke `guests.view`"), and the
// grid always re-reads the server's answer after saving.
//
// Access: the page/panel is only rendered for the Owner, and the server
// enforces requireRole("OWNER") on both the catalog and PUT
// /role-permissions regardless.

const UNIT_NAMES: Record<string, string> = {
  accommodation: "Accommodation",
  restaurant: "Restaurant",
  bar: "Bar & Lounge",
  coffee_shop: "Coffee Shop",
  spa: "Spa",
  gym: "Gym",
  conference_events: "Conference & Events",
  laundry_services: "Laundry Services",
  pool_recreation: "Pool & Recreation",
  transportation: "Transportation",
};

function groupLabel(key: string): string {
  const unit = businessUnitForResource(key);
  return unit ? UNIT_NAMES[unit] ?? unit : "Platform & shared";
}

function describeSources(sources: string[][]): string {
  return sources.map((set) => set.map(resourceLabel).join(" + ")).join(", or ");
}

interface PendingRevoke {
  role: RoleAuthorityEntry;
  key: string;
  plan: TogglePlan;
}

// `focusRole` (optional): open that role's permissions and scroll to it —
// used by the Staff & Permissions workspace's "Edit this role's
// permissions" link from a staff member's profile.
export function PermissionGrid({
  resourceFilter,
  emptyMessage,
  focusRole,
}: {
  resourceFilter?: (key: string) => boolean;
  emptyMessage?: string;
  focusRole?: string;
}) {
  const queryClient = useQueryClient();
  const snapshot = useCapabilities();
  const [openRole, setOpenRole] = useState<string | null>(focusRole ?? null);
  const [pending, setPending] = useState<PendingRevoke | null>(null);

  const catalog = useQuery({ queryKey: ["role-catalog"], queryFn: getRoleCatalog });
  const catalogReady = Boolean(catalog.data);
  useEffect(() => {
    if (!focusRole || !catalogReady) return;
    setOpenRole(focusRole);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.getElementById(`perm-role-${focusRole}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  }, [focusRole, catalogReady]);
  const implications = snapshot.legacyImplications;
  const allKeys = snapshot.catalog.length > 0 ? [...snapshot.catalog] : [];
  const keys = resourceFilter ? allKeys.filter(resourceFilter) : allKeys;

  const update = useMutation({
    mutationFn: ({ role, resources }: { role: string; resources: string[]; changedKey: string; alsoRevokes: string[] }) => setRoleResources(role, resources),
    onSuccess: async (_data, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["role-catalog"] });
      queryClient.invalidateQueries({ queryKey: ["role-permissions"] });
      // Signed-in staff (including this Owner's other tabs) re-read their
      // capabilities; the backend's own 30 s cache bounds the rest.
      queryClient.invalidateQueries({ queryKey: CAPABILITIES_QUERY_KEY });
      const fresh = queryClient.getQueryData<{ roles: RoleAuthorityEntry[] }>(["role-catalog"]);
      const role = fresh?.roles.find((r) => r.key === variables.role);
      if (role && !role.explicit.includes(variables.changedKey) && role.effective.includes(variables.changedKey)) {
        toast.warning(`${resourceLabel(variables.changedKey)} is still effective for ${role.name} through a compatibility rule.`);
      } else {
        toast.success("Permissions updated");
        if (variables.alsoRevokes.length > 0) {
          toast.info(`This also removed what it implied: ${variables.alsoRevokes.map(resourceLabel).join(", ")}.`);
        }
      }
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not update permissions."),
  });

  const apply = (role: RoleAuthorityEntry, key: string, plan: TogglePlan) =>
    update.mutate({ role: role.key, resources: plan.nextExplicit, changedKey: key, alsoRevokes: plan.alsoRevokes });

  const toggle = (role: RoleAuthorityEntry, key: string) => {
    const plan = planToggle(role, key, implications);
    if (role.explicit.includes(key) && plan.remainsEffective) {
      setPending({ role, key, plan });
      return;
    }
    apply(role, key, plan);
  };

  if (catalog.isLoading || snapshot.status !== "ready") {
    return (
      <div className="grid h-48 place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }
  if (catalog.isError || !catalog.data) {
    return <p className="p-6 text-sm text-destructive">Could not load the permission catalog. Refresh to try again.</p>;
  }
  if (keys.length === 0) {
    return emptyMessage ? <p className="p-6 text-sm text-subtle">{emptyMessage}</p> : null;
  }

  const units = catalog.data.businessUnits;
  const groups = new Map<string, string[]>();
  for (const key of keys) {
    const g = groupLabel(key);
    groups.set(g, [...(groups.get(g) ?? []), key]);
  }

  return (
    <>
      <div className="rounded-md border border-hairline bg-stone/40 p-4 text-xs leading-5 text-subtle">
        <div className="flex items-center gap-2 font-medium text-foreground">
          <Info className="h-3.5 w-3.5" /> How to read this grid
        </div>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>
            <strong className="text-foreground">Ticked</strong> = granted to the role directly.
          </li>
          <li>
            <strong className="text-foreground">Effective (implied)</strong> = not ticked, but the role still has it because an
            older, broader permission includes it (a compatibility rule kept so existing staff were not locked out). To remove
            it, the broader permission named next to it must be removed too.
          </li>
          <li>
            <strong className="text-foreground">No effect</strong> = the business unit it belongs to isn't installed or isn't in
            your subscription.
          </li>
        </ul>
      </div>

      <div className="mt-4 space-y-3">
        {catalog.data.roles.map((role) => {
          const scoped = role.scope === "BUSINESS_UNIT"
            ? keys.filter((key) => {
                const unit = businessUnitForResource(key);
                return unit === null || unit === role.businessUnitId;
              })
            : keys;
          const explicitCount = scoped.filter((k) => role.explicit.includes(k)).length;
          const impliedCount = scoped.filter((k) => !role.explicit.includes(k) && role.effective.includes(k)).length;
          const isOpen = openRole === role.key;
          return (
            <div key={role.key} id={`perm-role-${role.key}`} className="scroll-mt-24">
            <Panel
              title={`${role.name}${role.isSystem ? "" : " (custom)"} · ${explicitCount} granted${impliedCount ? ` · ${impliedCount} implied` : ""}`}
            >
              <div className="p-4">
                {role.scope === "BUSINESS_UNIT" && (
                  <p className="mb-3 text-[11px] text-subtle">
                    This role is restricted to {UNIT_NAMES[role.businessUnitId ?? ""] ?? "its Business Unit"}. Permissions belonging
                    to other Business Units are excluded here and rejected by the server.
                  </p>
                )}
                <button onClick={() => setOpenRole(isOpen ? null : role.key)} className="btn-ghost text-xs" aria-expanded={isOpen}>
                  {isOpen ? "Hide" : "Edit permissions"}
                </button>
                {isOpen &&
                  [...groups.entries()].map(([group, groupKeys]) => {
                    const visibleKeys = groupKeys.filter((key) => scoped.includes(key));
                    if (visibleKeys.length === 0) return null;
                    return (
                    <fieldset key={group} className="mt-4">
                      <legend className="text-[10px] font-semibold uppercase tracking-[0.18em] text-subtle">{group}</legend>
                      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {visibleKeys.map((key) => {
                          const state = grantState(role, key);
                          const unavailable = unavailabilityReason(key, units);
                          const id = `perm-${role.key}-${key}`;
                          return (
                            <div key={key} className="flex items-start gap-2 text-sm">
                              <Checkbox
                                id={id}
                                checked={state.kind === "explicit"}
                                disabled={update.isPending}
                                onCheckedChange={() => toggle(role, key)}
                                className="mt-0.5"
                              />
                              <label htmlFor={id} className="leading-5">
                                {resourceLabel(key)}
                                {state.kind === "implied" && (
                                  <span className="mt-0.5 block text-[11px] font-medium text-warning">
                                    Effective (implied) via {describeSources(state.sources)}
                                  </span>
                                )}
                                {unavailable && <span className="mt-0.5 block text-[11px] text-subtle">No effect: {unavailable}</span>}
                              </label>
                            </div>
                          );
                        })}
                      </div>
                    </fieldset>
                    );
                  })}
              </div>
            </Panel>
            </div>
          );
        })}
      </div>

      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>This won't remove {pending ? resourceLabel(pending.key) : ""}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                {pending && (
                  <>
                    <p>
                      {pending.role.name} will <strong>still have</strong> “{resourceLabel(pending.key)}” after this change, because it
                      holds {describeSources(pending.plan.sources)}, and a compatibility rule includes it in that broader permission.
                    </p>
                    <p>
                      The current permission model can't keep {describeSources(pending.plan.sources)} while removing “
                      {resourceLabel(pending.key)}”. To really revoke it, also untick {describeSources(pending.plan.sources)}.
                    </p>
                    <p>You can still remove the direct grant (it changes nothing today), or cancel.</p>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pending) apply(pending.role, pending.key, pending.plan);
                setPending(null);
              }}
            >
              Remove direct grant only
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
