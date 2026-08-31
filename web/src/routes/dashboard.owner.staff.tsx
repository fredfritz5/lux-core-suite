import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardList, KeyRound, Loader2, Pencil, Plus, Users } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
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
import { listWorkAssignments } from "@/lib/api/workAssignments";
import { listProperties } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import { roleLabel } from "@/lib/format";
import type { EmploymentStatus, Staff, UserRole } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/owner/staff")({
  head: () => ({ meta: [{ title: "Staff — Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerStaffPage,
});

const ASSIGNABLE_ROLES: UserRole[] = ["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"];

const STATUS_LABEL: Record<EmploymentStatus, string> = { ACTIVE: "Active", ON_LEAVE: "On leave", TERMINATED: "Terminated" };
const STATUS_VARIANT: Record<EmploymentStatus, "success" | "warning" | "error"> = {
  ACTIVE: "success",
  ON_LEAVE: "warning",
  TERMINATED: "error",
};

function OwnerStaffPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => listStaff(), enabled: isReady });
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  // Phase 8 (2026-08-31) — the first frontend surface for Phase 3's
  // WorkAssignment model: an open-workload rollup per branch, not a
  // per-assignment management UI (that belongs on each Business Unit's
  // own operational page, not here). No status filter — PENDING and
  // IN_PROGRESS are both "still open" for this summary; overdue is
  // derived client-side from dueAt.
  const workAssignments = useQuery({
    queryKey: ["work-assignments", "owner-rollup"],
    queryFn: () => listWorkAssignments(),
    enabled: isReady,
  });
  const [editing, setEditing] = useState<Staff | null>(null);
  const [grantingAccess, setGrantingAccess] = useState<Staff | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["staff"] });

  const openAssignments = useMemo(
    () => (workAssignments.data ?? []).filter((a) => a.status === "PENDING" || a.status === "IN_PROGRESS"),
    [workAssignments.data],
  );
  const overdueAssignments = useMemo(
    () => openAssignments.filter((a) => a.dueAt && new Date(a.dueAt) < new Date()),
    [openAssignments],
  );
  const workloadByProperty = useMemo(() => {
    return (properties.data ?? [])
      .map((p) => {
        const forProperty = openAssignments.filter((a) => a.propertyId === p.id);
        return {
          property: p,
          open: forProperty.length,
          overdue: forProperty.filter((a) => a.dueAt && new Date(a.dueAt) < new Date()).length,
        };
      })
      .filter((r) => r.open > 0);
  }, [properties.data, openAssignments]);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff</h1>
        </div>
        <NewStaffDialog onCreated={invalidate} />
      </div>
      <p className="mt-2 text-sm text-subtle">
        Every person who works here — most don't need to log in. Grant system access only to those who do.
      </p>

      {!workAssignments.isLoading && openAssignments.length > 0 && (
        <div className="mt-8">
          <div className="flex items-center gap-3">
            <ClipboardList className="h-4 w-4 text-primary" />
            <h2 className="font-sans text-lg font-semibold tracking-tight">Workforce</h2>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <StatCard label="Open work assignments" value={String(openAssignments.length)} tone="dark" />
            <StatCard label="Overdue" value={String(overdueAssignments.length)} tone={overdueAssignments.length > 0 ? "primary" : "dark"} />
          </div>
          {workloadByProperty.length > 0 && (
            <div className="mt-4">
              <Panel title="Open work by branch">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                        <th className="px-6 py-3">Branch</th>
                        <th className="px-6 py-3 text-right">Open</th>
                        <th className="px-6 py-3 text-right">Overdue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {workloadByProperty.map((r) => (
                        <tr key={r.property.id} className="hover:bg-stone/60 transition">
                          <td className="px-6 py-3 font-medium">{r.property.name}</td>
                          <td className="px-6 py-3 text-right tabular-nums">{r.open}</td>
                          <td className={`px-6 py-3 text-right tabular-nums ${r.overdue > 0 ? "text-destructive font-semibold" : ""}`}>{r.overdue}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          )}
        </div>
      )}

      <div className="mt-8">
        <Panel title={`Staff · ${(staff.data ?? []).length}`}>
          {staff.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (staff.data ?? []).length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No staff yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Name</th>
                    <th className="px-6 py-3">Job title</th>
                    <th className="px-6 py-3">System access</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Added</th>
                    <th className="px-6 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {(staff.data ?? []).map((s) => (
                    <tr key={s.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3">
                        <div className="font-medium">{s.fullName}</div>
                        {s.phone && <div className="text-[11px] text-subtle">{s.phone}</div>}
                      </td>
                      <td className="px-6 py-3 text-subtle">{s.jobTitle ?? "—"}</td>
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
                      <td className="px-6 py-3 text-subtle">{new Date(s.createdAt).toLocaleDateString()}</td>
                      <td className="px-6 py-3 text-right">
                        <button onClick={() => setEditing(s)} className="text-subtle hover:text-foreground">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      {editing && <EditStaffDialog staff={editing} onClose={() => setEditing(null)} onUpdated={invalidate} />}
      {grantingAccess && (
        <GrantAccessDialog staff={grantingAccess} onClose={() => setGrantingAccess(null)} onGranted={invalidate} />
      )}
    </OpsShell>
  );
}

// Phase D3.1 — deliberately no email/password here. A staff member is a
// complete workforce record without a login; access is a separate,
// explicit step per person (GrantAccessDialog below) for the few who
// actually need to sign in.
function NewStaffDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [employeeNumber, setEmployeeNumber] = useState("");
  const [phone, setPhone] = useState("");

  const create = useMutation({
    mutationFn: createStaff,
    onSuccess: () => {
      toast.success("Staff member added");
      onCreated();
      setOpen(false);
      setFullName("");
      setJobTitle("");
      setEmployeeNumber("");
      setPhone("");
    },
    onError: () => toast.error("Could not add this staff member."),
  });

  const submit = () => {
    if (!fullName.trim()) {
      toast.error("Enter their full name.");
      return;
    }
    create.mutate({
      fullName,
      jobTitle: jobTitle || undefined,
      employeeNumber: employeeNumber || undefined,
      phone: phone || undefined,
    });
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
          Just their profile — most staff never need a login. Grant system access separately, only for the few who do.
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
          <div>
            <Label>Phone (optional)</Label>
            <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} />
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
  const [status, setStatus] = useState<EmploymentStatus>(staff.employmentStatus);

  const save = useMutation({
    mutationFn: async () => {
      await updateStaff(staff.id, {
        fullName: fullName || undefined,
        jobTitle: jobTitle || undefined,
        employeeNumber: employeeNumber || undefined,
        phone: phone || undefined,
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
          <DialogTitle className="font-sans">Edit — {staff.fullName}</DialogTitle>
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
          <div>
            <Label>Phone</Label>
            <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </div>
          <div>
            <Label>Employment status</Label>
            <Select value={status} onValueChange={(v) => setStatus(v as EmploymentStatus)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(STATUS_LABEL) as EmploymentStatus[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
  const [role, setRole] = useState<UserRole>("FRONT_DESK");

  const grant = useMutation({
    mutationFn: () => grantStaffSystemAccess(staff.id, { email, password, role }),
    onSuccess: () => {
      toast.success(`${staff.fullName} can now log in`);
      onGranted();
      onClose();
    },
    onError: (error: unknown) =>
      toast.error(error instanceof ApiError ? error.message : "Could not grant system access."),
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
          <DialogTitle className="font-sans">Grant system access — {staff.fullName}</DialogTitle>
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
            <Select value={role} onValueChange={(v) => setRole(v as UserRole)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ASSIGNABLE_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {roleLabel(r)}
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
