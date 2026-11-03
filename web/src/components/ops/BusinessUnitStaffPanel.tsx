import { useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { KeyRound, Pencil, Plus, Loader2, ShieldCheck, UserMinus } from "lucide-react";
import { RemoveStaffDialog, type RemoveStaffMode } from "@/components/management/RemoveStaffDialog";
import { useAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import { Panel } from "@/components/ops/OpsShell";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import { createStaff, listStaff, updateStaff, updateStaffStatus, grantStaffSystemAccess } from "@/lib/api/staff";
import { usePropertyContext } from "@/hooks/use-property-context";
import { StaffRoleAssignments } from "@/components/management/StaffRoleAssignments";
import { listRoles } from "@/lib/api/permissions";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { roleLabel } from "@/lib/format";
import { useAssignableRoles } from "@/hooks/use-assignable-roles";
import type { EmploymentStatus, Staff, UserRole } from "@/lib/api/types";

// EPIC1 gap-closure (user feedback, 2026-08-30) — "each business unit
// needs its own staff management page, well defined, not only on
// shift, with more columns about the employee." dashboard.staff.tsx
// (kept, unchanged) is shift/attendance scheduling only; dashboard.
// owner.staff.tsx has the real roster/directory table this pattern is
// based on (Name/Job title/System access/Status/Added), extended here
// with the columns Staff already has data for but nothing displayed
// (Employee #, Phone, Email, Hire date, Responsibilities) and scoped to
// one Business Unit via Staff.primaryBusinessUnitId (a real, already-
// populated field — createStaff/updateStaff already accepted it, nothing
// filtered a listing by it or exposed it in a form until now). The
// existing Owner Staff page stays as the tenant-wide roster; this is
// the per-BU equivalent every BU's own page embeds.

const STATUS_LABEL: Record<EmploymentStatus, string> = { ACTIVE: "Active", ON_LEAVE: "On leave", TERMINATED: "Terminated" };
const STATUS_VARIANT: Record<EmploymentStatus, "success" | "warning" | "error"> = {
  ACTIVE: "success",
  ON_LEAVE: "warning",
  TERMINATED: "error",
};


export function BusinessUnitStaffPanel({ businessUnitId, businessUnitLabel }: { businessUnitId: string; businessUnitLabel: string }) {
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const staff = useQuery({
    queryKey: ["staff", filterPropertyId, businessUnitId, "with-removed"],
    queryFn: () => listStaff(filterPropertyId, businessUnitId, true),
  });
  const [editing, setEditing] = useState<Staff | null>(null);
  const [grantingAccess, setGrantingAccess] = useState<Staff | null>(null);
  const [managingRoles, setManagingRoles] = useState<Staff | null>(null);
  const [removing, setRemoving] = useState<{ staff: Staff; mode: RemoveStaffMode } | null>(null);
  // Removing someone who has left is only offered to people with the staff permission, and never on your own row.
  const myUserId = useAuth().data?.user.id;
  const canRemove = canPerform(useCapabilities(), "staff.remove");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["staff"] });
  const rows = staff.data ?? [];

  return (
    <div className="mt-8">
      <Panel
        title={`${businessUnitLabel} staff · ${rows.length}`}
        action={<NewStaffDialog businessUnitId={businessUnitId} onCreated={invalidate} />}
      >
        {staff.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          </div>
        ) : rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-subtle">No staff assigned to {businessUnitLabel} yet.</p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                  <th className="px-6 py-3">Name</th>
                  <th className="px-6 py-3">Employee #</th>
                  <th className="px-6 py-3">Job title</th>
                  <th className="px-6 py-3">Contact</th>
                  <th className="px-6 py-3">Hire date</th>
                  <th className="px-6 py-3">Responsibilities</th>
                  <th className="px-6 py-3">System access</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {rows.map((s) => (
                  <tr key={s.id} className="hover:bg-stone/60 transition">
                    <td className="px-6 py-3">
                      <div className="font-medium">{s.fullName}</div>
                    </td>
                    <td className="px-6 py-3 text-subtle">{s.employeeNumber ?? "–"}</td>
                    <td className="px-6 py-3 text-subtle">{s.jobTitle ?? "–"}</td>
                    <td className="px-6 py-3 text-subtle">
                      {s.phone && <div>{s.phone}</div>}
                      {s.email && <div className="text-[11px]">{s.email}</div>}
                      {!s.phone && !s.email && "–"}
                    </td>
                    <td className="px-6 py-3 text-subtle">{s.hireDate ? new Date(s.hireDate).toLocaleDateString() : "–"}</td>
                    <td className="px-6 py-3 text-subtle">
                      {s.responsibilities.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {s.responsibilities.map((r) => (
                            <span key={r} className="px-1.5 py-0.5 text-[10px] bg-stone text-subtle">
                              {r}
                            </span>
                          ))}
                        </div>
                      ) : (
                        "–"
                      )}
                    </td>
                    <td className="px-6 py-3">
                      {s.user ? (
                        <div>
                          <span
                            className={`inline-block px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                              s.user.role === "OWNER" ? "bg-ink text-white" : "bg-stone text-foreground"
                            }`}
                          >
                            {roleLabel(s.user.role)}
                          </span>
                          <div className="mt-0.5 text-[11px] text-subtle">{s.user.email}</div>
                          {s.user.role !== "OWNER" && (
                            <button onClick={() => setManagingRoles(s)} className="btn-ghost mt-1 px-2 py-1 text-[11px]">
                              <ShieldCheck className="h-3 w-3" /> Roles &amp; access
                            </button>
                          )}
                        </div>
                      ) : (
                        <button onClick={() => setGrantingAccess(s)} className="btn-ghost text-[11px] px-2 py-1">
                          <KeyRound className="h-3 w-3" /> Grant access
                        </button>
                      )}
                    </td>
                    <td className="px-6 py-3">
                      <Badge variant={STATUS_VARIANT[s.employmentStatus]}>{STATUS_LABEL[s.employmentStatus]}</Badge>
                    </td>
                    <td className="px-6 py-3 text-right">
                      <div className="flex items-center justify-end gap-3">
                        <button onClick={() => setEditing(s)} className="text-subtle hover:text-foreground" aria-label={`Edit ${s.fullName}`}>
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {canRemove && s.user?.id !== myUserId && (
                          s.employmentStatus === "TERMINATED" ? (
                            <button onClick={() => setRemoving({ staff: s, mode: "reactivate" })} className="text-[11px] text-subtle underline hover:text-foreground">
                              Reactivate
                            </button>
                          ) : (
                            <button onClick={() => setRemoving({ staff: s, mode: "remove" })} className="text-subtle hover:text-destructive" aria-label={`Remove ${s.fullName} from staff`}>
                              <UserMinus className="h-3.5 w-3.5" />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {editing && <EditStaffDialog staff={editing} onClose={() => setEditing(null)} onUpdated={invalidate} />}
      {grantingAccess && <GrantAccessDialog staff={grantingAccess} onClose={() => setGrantingAccess(null)} onGranted={invalidate} />}
      {managingRoles && <RolesDialog staff={managingRoles} onClose={() => setManagingRoles(null)} onChanged={invalidate} />}
      {removing && <RemoveStaffDialog staff={removing.staff} mode={removing.mode} onClose={() => setRemoving(null)} onDone={invalidate} />}
    </div>
  );
}

function NewStaffDialog({ businessUnitId, onCreated }: { businessUnitId: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [employeeNumber, setEmployeeNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [hireDate, setHireDate] = useState("");
  const [responsibilities, setResponsibilities] = useState("");
  const { filterPropertyId } = usePropertyContext();

  const create = useMutation({
    mutationFn: () =>
      createStaff({
        fullName,
        jobTitle: jobTitle || undefined,
        employeeNumber: employeeNumber || undefined,
        phone: phone || undefined,
        email: email || undefined,
        hireDate: hireDate || undefined,
        primaryPropertyId: filterPropertyId || undefined,
        primaryBusinessUnitId: businessUnitId,
        responsibilities: responsibilities
          .split(",")
          .map((r) => r.trim())
          .filter(Boolean),
      }),
    onSuccess: () => {
      toast.success("Staff member added");
      onCreated();
      setOpen(false);
      setFullName("");
      setJobTitle("");
      setEmployeeNumber("");
      setPhone("");
      setEmail("");
      setHireDate("");
      setResponsibilities("");
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not add this staff member."),
  });

  const submit = () => {
    if (!fullName.trim()) {
      toast.error("Enter their full name.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Add staff member
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Add a staff member</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Just their profile. Most staff never need a login. Grant system access separately, only for the few who do.
        </p>
        <div className="grid gap-4">
          <div>
            <Label>Full name</Label>
            <Input className="mt-1.5" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Maria Njeri" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Job title (optional)</Label>
              <Input className="mt-1.5" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Waiter" />
            </div>
            <div>
              <Label>Employee # (optional)</Label>
              <Input className="mt-1.5" value={employeeNumber} onChange={(e) => setEmployeeNumber(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Phone (optional)</Label>
              <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <Label>Email (optional)</Label>
              <Input type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Hire date (optional)</Label>
            <Input type="date" className="mt-1.5" value={hireDate} onChange={(e) => setHireDate(e.target.value)} />
          </div>
          <div>
            <Label>Responsibilities (optional, comma-separated)</Label>
            <Input className="mt-1.5" value={responsibilities} onChange={(e) => setResponsibilities(e.target.value)} placeholder="Check-in, Night audit" />
          </div>
          <button onClick={submit} disabled={create.isPending || !fullName.trim()} className="btn-primary mt-2 justify-center disabled:opacity-50">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add staff member"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditStaffDialog({ staff, onClose, onUpdated }: { staff: Staff; onClose: () => void; onUpdated: () => void }) {
  const [fullName, setFullName] = useState(staff.fullName);
  const [jobTitle, setJobTitle] = useState(staff.jobTitle ?? "");
  const [employeeNumber, setEmployeeNumber] = useState(staff.employeeNumber ?? "");
  const [phone, setPhone] = useState(staff.phone ?? "");
  const [email, setEmail] = useState(staff.email ?? "");
  const [hireDate, setHireDate] = useState(staff.hireDate ? staff.hireDate.slice(0, 10) : "");
  const [responsibilities, setResponsibilities] = useState(staff.responsibilities.join(", "));
  const [status, setStatus] = useState<EmploymentStatus>(staff.employmentStatus);

  const save = useMutation({
    mutationFn: async () => {
      await updateStaff(staff.id, {
        fullName: fullName || undefined,
        jobTitle: jobTitle || undefined,
        employeeNumber: employeeNumber || undefined,
        phone: phone || undefined,
        email: email || undefined,
        hireDate: hireDate || undefined,
        responsibilities: responsibilities
          .split(",")
          .map((r) => r.trim())
          .filter(Boolean),
      });
      if (status !== staff.employmentStatus) {
        await updateStaffStatus(staff.id, status);
      }
    },
    onSuccess: () => {
      toast.success("Staff profile updated");
      onUpdated();
      onClose();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not update this staff member."),
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Edit: {staff.fullName}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          <div>
            <Label>Full name</Label>
            <Input className="mt-1.5" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Job title</Label>
              <Input className="mt-1.5" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
            </div>
            <div>
              <Label>Employee #</Label>
              <Input className="mt-1.5" value={employeeNumber} onChange={(e) => setEmployeeNumber(e.target.value)} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Phone</Label>
              <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <Label>Email</Label>
              <Input type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <div>
            <Label>Hire date</Label>
            <Input type="date" className="mt-1.5" value={hireDate} onChange={(e) => setHireDate(e.target.value)} />
          </div>
          <div>
            <Label>Responsibilities (comma-separated)</Label>
            <Input className="mt-1.5" value={responsibilities} onChange={(e) => setResponsibilities(e.target.value)} />
          </div>
          <div>
            <Label>Employment status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as EmploymentStatus)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(STATUS_LABEL) as EmploymentStatus[]).map((s) => (
                  <SelectItem key={s} value={s} disabled={s === "TERMINATED" && staff.employmentStatus !== "TERMINATED"}>
                    {STATUS_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="mt-1.5 text-[11px] text-subtle">To remove someone who has left, use the remove button on their row. It asks you to confirm.</p>
          </div>
          <button onClick={() => save.mutate()} disabled={save.isPending} className="btn-primary mt-2 justify-center">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save changes"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function GrantAccessDialog({ staff, onClose, onGranted }: { staff: Staff; onClose: () => void; onGranted: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<string>("FRONT_DESK");
  const assignableRoles = useAssignableRoles();

  const grant = useMutation({
    mutationFn: () => grantStaffSystemAccess(staff.id, { email, password, role }),
    onSuccess: () => {
      toast.success(`${staff.fullName} can now log in`);
      onGranted();
      onClose();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not grant system access."),
  });

  const submit = () => {
    if (!/.+@.+\..+/.test(email)) {
      toast.error("Enter a valid email.");
      return;
    }
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters.");
      return;
    }
    grant.mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Grant system access: {staff.fullName}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">They'll sign in with this email and password at the same login page you use.</p>
        <div className="grid gap-4">
          <div>
            <Label>Email</Label>
            <Input type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <Label>Temporary password</Label>
            <Input type="password" className="mt-1.5" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div>
            <Label>Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {assignableRoles.map((r) => (
                  <SelectItem key={r.key} value={r.key}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <button onClick={submit} disabled={grant.isPending} className="btn-primary mt-2 justify-center">
            {grant.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Grant access"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// WP-8C — a manager's view of one person's roles, using the same section the
// Owner sees. Offering a branch or role is never a promise: the server decides
// (grant ceiling, branch scope, no self-grant).
function RolesDialog({ staff, onClose, onChanged }: { staff: Staff; onClose: () => void; onChanged: () => void }) {
  const { properties } = usePropertyContext();
  const roles = useQuery({ queryKey: ["roles"], queryFn: listRoles, staleTime: 60_000 });
  const units = useQueries({
    queries: properties.map((p) => ({ queryKey: ["my-business-units", p.id], queryFn: () => getMyBusinessUnits(p.id) })),
  });
  const activeUnitsByProperty = Object.fromEntries(properties.map((p, i) => [p.id, (units[i]?.data ?? []).map((u) => u.id)]));
  const list = (roles.data ?? []).map((r) => ({ key: r.key, name: r.isSystem ? roleLabel(r.key) : r.name || roleLabel(r.key), isSystem: r.isSystem, bypasses: r.bypassesPermissionChecks }));
  const roleName = (key: string) => list.find((r) => r.key === key)?.name ?? roleLabel(key);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans">Roles &amp; access: {staff.fullName}</DialogTitle>
        </DialogHeader>
        {roles.isLoading ? (
          <Loader2 className="h-4 w-4 animate-spin text-subtle" aria-label="Loading roles" />
        ) : (
          <StaffRoleAssignments staff={staff} properties={properties} roles={list} roleName={roleName} activeUnitsByProperty={activeUnitsByProperty} onChanged={onChanged} />
        )}
      </DialogContent>
    </Dialog>
  );
}
