import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ApiError } from "@/lib/api/client";
import { assignStaffRole, changeStaffPrimaryRole, getStaffAccess, revokeStaffRoleAssignment } from "@/lib/api/staff";
import type { Property, Staff } from "@/lib/api/types";
import { CAPABILITIES_QUERY_KEY } from "@/hooks/use-capabilities";
import { useAuth } from "@/hooks/use-auth";
import { businessUnitName } from "@/lib/business-unit-names";
import {
  assignableRoles,
  assignmentFormBlockedReason,
  assignmentScopeLabel,
  splitAssignments,
  unitChoicesForBranch,
  type AssignableRole,
} from "@/lib/staff-role-assignments";

// WP-8C — "Roles and access" for one staff member, inside the existing staff
// sheet (not a second management module). A role is authority; a job title or
// Position is not, and nothing here reads either. Everything shown or done is
// re-checked by the server: the grant ceiling, no self-grant, branch scope.

const ANY_UNIT = "__any__";

function message(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback;
}

export function StaffRoleAssignments({
  staff,
  properties,
  roles,
  roleName,
  activeUnitsByProperty,
  onChanged,
}: {
  staff: Staff;
  properties: Property[];
  roles: AssignableRole[];
  roleName: (key: string) => string;
  activeUnitsByProperty: Readonly<Record<string, readonly string[]>>;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const auth = useAuth();
  const access = useQuery({ queryKey: ["staff-access", staff.id], queryFn: () => getStaffAccess(staff.id) });
  const [roleKey, setRoleKey] = useState("");
  const [propertyId, setPropertyId] = useState(properties.length === 1 ? properties[0].id : "");
  const [unit, setUnit] = useState(ANY_UNIT);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [newPrimary, setNewPrimary] = useState("");

  const branchName = (id: string) => properties.find((p) => p.id === id)?.name ?? "Unknown branch";
  const { active, history } = splitAssignments(access.data?.assignments ?? []);
  const blocked = assignmentFormBlockedReason({
    hasLogin: Boolean(staff.user),
    terminated: staff.employmentStatus === "TERMINATED",
    isSelf: Boolean(staff.user && auth.data?.user.id === staff.user.id),
  });
  const options = assignableRoles(roles, { active, propertyId: propertyId || undefined });
  const unitChoices = unitChoicesForBranch(activeUnitsByProperty, propertyId || undefined);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["staff-access", staff.id] });
    // The assignee's own capabilities may have changed.
    void queryClient.invalidateQueries({ queryKey: CAPABILITIES_QUERY_KEY });
    onChanged();
  };

  const add = useMutation({
    mutationFn: () =>
      assignStaffRole(staff.id, {
        roleKey,
        propertyId,
        businessUnitId: unit === ANY_UNIT ? null : unit,
        reason: reason.trim() || null,
      }),
    onSuccess: () => {
      setError(null);
      toast.success(`${staff.fullName} now also holds ${roleName(roleKey)} at ${branchName(propertyId)}`);
      setRoleKey("");
      setReason("");
      setUnit(ANY_UNIT);
      refresh();
    },
    onError: (e: unknown) => {
      const m = message(e, "Could not add the role. Check your connection and try again.");
      setError(m);
      toast.error(m);
    },
  });

  const revoke = useMutation({
    mutationFn: (assignmentId: string) => revokeStaffRoleAssignment(staff.id, assignmentId, null),
    onSuccess: () => {
      setConfirmRevoke(null);
      toast.success("Role removed. It stops working on their next request.");
      refresh();
    },
    onError: (e: unknown) => toast.error(message(e, "Could not remove the role.")),
  });

  const changePrimary = useMutation({
    mutationFn: () => changeStaffPrimaryRole(staff.id, newPrimary),
    onSuccess: () => {
      toast.success(`Primary role changed to ${roleName(newPrimary)}`);
      setNewPrimary("");
      refresh();
    },
    onError: (e: unknown) => toast.error(message(e, "Could not change the primary role.")),
  });

  if (!staff.user) return <p className="text-xs text-subtle">{blocked}</p>;

  return (
    <div className="grid gap-5" data-testid="staff-role-assignments">
      <div>
        <div className="text-xs font-semibold uppercase tracking-widest text-subtle">Roles in force</div>
        <ul className="mt-2 divide-y divide-hairline rounded-lg border border-hairline text-sm">
          <li className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span>
              <Badge variant="neutral" className="mr-2 text-xs">Primary</Badge>
              {roleName(staff.user.role)}
              <span className="ml-2 text-xs text-subtle">at {staff.primaryPropertyId ? branchName(staff.primaryPropertyId) : "their branch"}</span>
            </span>
          </li>
          {access.isLoading && (
            <li className="px-3 py-2"><Loader2 className="h-4 w-4 animate-spin text-subtle" aria-label="Loading roles" /></li>
          )}
          {access.isError && <li className="px-3 py-2 text-xs text-destructive">Could not load this person's roles.</li>}
          {active.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2" data-testid="assignment-row">
              <span>
                <Badge variant="gold" className="mr-2 text-xs">Extra</Badge>
                {roleName(a.roleKey)}
                <span className="ml-2 text-xs text-subtle">
                  at {branchName(a.propertyId)} · {assignmentScopeLabel(a, businessUnitName)}
                </span>
                {a.reason && <span className="block text-[11px] text-subtle">{a.reason}</span>}
              </span>
              {confirmRevoke === a.id ? (
                <span className="flex gap-2">
                  <button type="button" className="btn-primary px-2 py-1 text-[11px]" disabled={revoke.isPending} onClick={() => revoke.mutate(a.id)}>
                    {revoke.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : "Confirm remove"}
                  </button>
                  <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={() => setConfirmRevoke(null)}>Cancel</button>
                </span>
              ) : (
                <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={() => setConfirmRevoke(a.id)} aria-label={`Remove ${roleName(a.roleKey)} at ${branchName(a.propertyId)}`}>
                  Remove
                </button>
              )}
            </li>
          ))}
          {!access.isLoading && active.length === 0 && <li className="px-3 py-2 text-xs text-subtle">No extra roles.</li>}
        </ul>
        <p className="mt-2 text-[11px] leading-5 text-subtle">
          Each extra role applies only at the branch shown (and only to the business unit shown, if any). Roles are never combined across branches.
        </p>
      </div>

      {blocked ? (
        <p className="rounded-lg border border-hairline p-3 text-xs text-subtle" role="note">{blocked}</p>
      ) : (
        <form
          className="grid gap-3 rounded-lg border border-hairline p-3"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            if (!roleKey || !propertyId) {
              setError("Choose a role and a branch.");
              return;
            }
            add.mutate();
          }}
          noValidate
        >
          <div className="text-xs font-semibold uppercase tracking-widest text-subtle">Add a role</div>
          <div>
            <Label htmlFor="ra-role">Role</Label>
            <Select value={roleKey} onValueChange={setRoleKey}>
              <SelectTrigger id="ra-role" className="mt-1.5"><SelectValue placeholder="Choose a role" /></SelectTrigger>
              <SelectContent>
                {options.map((r) => (
                  <SelectItem key={r.key} value={r.key}>{r.name}{r.isSystem ? "" : " (custom)"}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="ra-branch">Branch</Label>
            <Select value={propertyId} onValueChange={(v) => { setPropertyId(v); setUnit(ANY_UNIT); }}>
              <SelectTrigger id="ra-branch" className="mt-1.5"><SelectValue placeholder="Choose a branch" /></SelectTrigger>
              <SelectContent>
                {properties.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="ra-unit">Business unit</Label>
            <Select value={unit} onValueChange={setUnit} disabled={!propertyId}>
              <SelectTrigger id="ra-unit" className="mt-1.5"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ANY_UNIT}>Every unit this role allows</SelectItem>
                {unitChoices.map((u) => <SelectItem key={u} value={u}>{businessUnitName(u)} only</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="ra-reason">Reason (optional)</Label>
            <Input id="ra-reason" className="mt-1.5" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. covers the front desk on weekends" />
          </div>
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-error-bg p-2 text-sm text-destructive">{error}</p>}
          <button type="submit" disabled={add.isPending} className="btn-primary justify-center">
            {add.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Plus className="h-4 w-4" /> Add role</>}
          </button>
          <p className="text-[11px] leading-5 text-subtle">The server refuses a role with more access than you hold at that branch.</p>
        </form>
      )}

      {!blocked && (
        <div className="grid gap-2">
          <Label htmlFor="ra-primary">Change primary role</Label>
          <div className="flex gap-2">
            <Select value={newPrimary} onValueChange={setNewPrimary}>
              <SelectTrigger id="ra-primary" className="min-w-0 flex-1"><SelectValue placeholder={`Now: ${roleName(staff.user.role)}`} /></SelectTrigger>
              <SelectContent>
                {assignableRoles(roles, { active: [] }).filter((r) => r.key !== staff.user!.role).map((r) => (
                  <SelectItem key={r.key} value={r.key}>{r.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button type="button" className="btn-ghost px-3 text-sm" disabled={!newPrimary || changePrimary.isPending} onClick={() => changePrimary.mutate()}>
              {changePrimary.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Change"}
            </button>
          </div>
        </div>
      )}

      {history.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-widest text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            Assignment history ({history.length})
          </summary>
          <ul className="mt-2 divide-y divide-hairline rounded-lg border border-hairline text-xs">
            {history.map((a) => (
              <li key={a.id} className="px-3 py-2">
                {roleName(a.roleKey)} at {branchName(a.propertyId)} · {assignmentScopeLabel(a, businessUnitName)}
                <span className="block text-subtle">
                  Granted {new Date(a.grantedAt).toLocaleDateString()} · removed {a.revokedAt ? new Date(a.revokedAt).toLocaleDateString() : ""}
                  {a.revokeReason ? ` (${a.revokeReason})` : ""}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
