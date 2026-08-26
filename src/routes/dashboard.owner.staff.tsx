import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Users } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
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
import { createStaff, listStaff, updateStaff, updateStaffStatus } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import { roleLabel } from "@/lib/format";
import type { EmploymentStatus, StaffUser, UserRole } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/owner/staff")({
  head: () => ({ meta: [{ title: "Staff — Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerStaffPage,
});

const ASSIGNABLE_ROLES: UserRole[] = ["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"];

const STATUS_LABEL: Record<EmploymentStatus, string> = { ACTIVE: "Active", ON_LEAVE: "On leave", TERMINATED: "Terminated" };
const STATUS_TONE: Record<EmploymentStatus, string> = {
  ACTIVE: "bg-primary text-primary-foreground",
  ON_LEAVE: "bg-amber-500/15 text-amber-600",
  TERMINATED: "bg-destructive/15 text-destructive",
};

function OwnerStaffPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const queryClient = useQueryClient();
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => listStaff(), enabled: isReady });
  const [editing, setEditing] = useState<StaffUser | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["staff"] });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={useNavForRole(user!.role)} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff</h1>
        </div>
        <NewStaffDialog onCreated={invalidate} />
      </div>
      <p className="mt-2 text-sm text-subtle">Staff accounts, profiles, and access across your branches.</p>

      <div className="mt-8">
        <Panel title={`Staff · ${(staff.data ?? []).length}`}>
          {staff.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (staff.data ?? []).length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No staff accounts yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Name / Email</th>
                    <th className="px-6 py-3">Role</th>
                    <th className="px-6 py-3">Job title</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Added</th>
                    <th className="px-6 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {(staff.data ?? []).map((s) => (
                    <tr key={s.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3">
                        <div className="font-medium">{s.fullName ?? s.email}</div>
                        {s.fullName && <div className="text-[11px] text-subtle">{s.email}</div>}
                      </td>
                      <td className="px-6 py-3">
                        <span
                          className={`inline-block px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
                            s.role === "OWNER" ? "bg-ink text-white" : "bg-stone text-foreground"
                          }`}
                        >
                          {roleLabel(s.role)}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-subtle">{s.jobTitle ?? "—"}</td>
                      <td className="px-6 py-3">
                        <span className={`inline-block px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[s.employmentStatus ?? "ACTIVE"]}`}>
                          {STATUS_LABEL[s.employmentStatus ?? "ACTIVE"]}
                        </span>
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
    </OpsShell>
  );
}

function NewStaffDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("FRONT_DESK");
  const [fullName, setFullName] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [employeeNumber, setEmployeeNumber] = useState("");
  const [phone, setPhone] = useState("");

  const create = useMutation({
    mutationFn: createStaff,
    onSuccess: () => {
      toast.success("Staff account created");
      onCreated();
      setOpen(false);
      setEmail("");
      setPassword("");
      setRole("FRONT_DESK");
      setFullName("");
      setJobTitle("");
      setEmployeeNumber("");
      setPhone("");
    },
    onError: (error: unknown) =>
      toast.error(
        error instanceof ApiError && error.status === 409
          ? "A user with this email already exists"
          : "Could not create the staff account.",
      ),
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
    create.mutate({
      email,
      password,
      role,
      fullName: fullName || undefined,
      jobTitle: jobTitle || undefined,
      employeeNumber: employeeNumber || undefined,
      phone: phone || undefined,
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New staff account
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New staff account</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">They'll sign in with this email and password at the same login page you use.</p>
        <div className="grid gap-4">
          <div>
            <Label>Full name (optional)</Label>
            <Input className="mt-1.5" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Amina Hassan" />
          </div>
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
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Job title (optional)</Label>
              <Input className="mt-1.5" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Front Desk Agent" />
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
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create account"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditStaffDialog({ staff, onClose, onUpdated }: { staff: StaffUser; onClose: () => void; onUpdated: () => void }) {
  const [fullName, setFullName] = useState(staff.fullName ?? "");
  const [jobTitle, setJobTitle] = useState(staff.jobTitle ?? "");
  const [employeeNumber, setEmployeeNumber] = useState(staff.employeeNumber ?? "");
  const [phone, setPhone] = useState(staff.phone ?? "");
  const [status, setStatus] = useState<EmploymentStatus>(staff.employmentStatus ?? "ACTIVE");

  const save = useMutation({
    mutationFn: async () => {
      await updateStaff(staff.id, {
        fullName: fullName || undefined,
        jobTitle: jobTitle || undefined,
        employeeNumber: employeeNumber || undefined,
        phone: phone || undefined,
      });
      if (status !== (staff.employmentStatus ?? "ACTIVE")) {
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
          <DialogTitle className="font-sans">Edit — {staff.fullName ?? staff.email}</DialogTitle>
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
