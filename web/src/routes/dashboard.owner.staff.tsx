import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, KeyRound, Loader2, Pencil, Search, UserPlus, Users } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { EMPLOYMENT_LABEL, ManagementSection, StaffRosterTable } from "@/components/management/ManagementKit";
import { useRequireAuth } from "@/hooks/use-auth";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ApiError } from "@/lib/api/client";
import { createStaff, listStaff, updateStaff, updateStaffStatus, grantStaffSystemAccess } from "@/lib/api/staff";
import { listWorkAssignments } from "@/lib/api/workAssignments";
import { listStaffShifts } from "@/lib/api/staffShifts";
import { decideLeaveRequest, listLeaveRequests } from "@/lib/api/leave";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { listProperties } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import { businessUnitName } from "@/lib/business-unit-names";
import { useAssignableRoles } from "@/hooks/use-assignable-roles";
import type { EmploymentStatus, Property, Staff } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/owner/staff")({
  head: () => ({ meta: [{ title: "Staff | Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerStaffPage,
});

const NO_BRANCH = "__none__";
const ALL = "__all__";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

// P1-A — the Owner's workforce oversight across every branch: directory
// with filters, onboarding (staff record first, login optional), profile
// with branch / Business Unit assignment, access provisioning, today's
// attendance and leave oversight. Every action calls an existing endpoint
// that enforces `staff` (Owner: bypass) plus property context and, for
// logins, the WP-8A1 grant ceiling; server messages are shown as-is.
function OwnerStaffPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const queryClient = useQueryClient();
  const staff = useQuery({ queryKey: ["staff", "portfolio"], queryFn: () => listStaff(), enabled: isReady });
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  const workAssignments = useQuery({ queryKey: ["work-assignments", "owner-rollup"], queryFn: () => listWorkAssignments(), enabled: isReady });
  const shiftsToday = useQuery({ queryKey: ["staff-shifts", "portfolio", todayIso()], queryFn: () => listStaffShifts({ date: todayIso() }), enabled: isReady });
  const pendingLeave = useQuery({ queryKey: ["leave-requests", "portfolio", "PENDING"], queryFn: () => listLeaveRequests({ status: "PENDING" }), enabled: isReady });

  const [branch, setBranch] = useState<string>(ALL);
  const [status, setStatus] = useState<string>(ALL);
  const [access, setAccess] = useState<string>(ALL);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Staff | null>(null);
  const [grantingAccess, setGrantingAccess] = useState<Staff | null>(null);
  const [creating, setCreating] = useState(false);
  const [viewing, setViewing] = useState<Staff | null>(null);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["staff"] });
    queryClient.invalidateQueries({ queryKey: ["role-catalog"] });
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (staff.data ?? []).filter((s) => {
      if (branch === NO_BRANCH && s.primaryPropertyId) return false;
      if (branch !== ALL && branch !== NO_BRANCH && s.primaryPropertyId !== branch) return false;
      if (status !== ALL && s.employmentStatus !== status) return false;
      if (access === "login" && !s.user) return false;
      if (access === "none" && s.user) return false;
      if (q && !`${s.fullName} ${s.jobTitle ?? ""} ${s.user?.email ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [staff.data, branch, status, access, search]);

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "APPROVED" | "REJECTED" }) => decideLeaveRequest(id, decision),
    onSuccess: (_d, v) => {
      toast.success(v.decision === "APPROVED" ? "Leave approved" : "Leave rejected");
      queryClient.invalidateQueries({ queryKey: ["leave-requests"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not record the decision."),
  });

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }

  const propertyList = properties.data ?? [];
  const active = (staff.data ?? []).filter((s) => s.employmentStatus !== "TERMINATED");
  const openAssignments = (workAssignments.data ?? []).filter((a) => a.status === "PENDING" || a.status === "IN_PROGRESS");
  const overdue = openAssignments.filter((a) => a.dueAt && new Date(a.dueAt) < new Date());
  const shifts = shiftsToday.data ?? [];
  const branchName = (id: string) => propertyList.find((p) => p.id === id)?.name ?? "Unknown branch";

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff</h1>
        </div>
        <button type="button" onClick={() => setCreating(true)} className="btn-primary">
          <UserPlus className="h-4 w-4" /> Add staff member
        </button>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-subtle">
        Everyone who works for the organization, across every branch and Business Unit. A staff record does not need a login; grant
        system access only to people who use the system. Each person belongs to one branch — the server confines a login to that branch.
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active staff" value={staff.isLoading ? "…" : String(active.length)} sub={`${active.filter((s) => s.user).length} with a login`} />
        <StatCard label="On shift today" value={shiftsToday.isLoading ? "…" : shiftsToday.isError ? "–" : String(shifts.filter((s) => s.status === "PRESENT" || s.status === "LATE").length)} sub={`${shifts.length} scheduled · ${shifts.filter((s) => s.status === "ABSENT").length} absent`} />
        <StatCard label="Leave awaiting decision" value={pendingLeave.isLoading ? "…" : String(pendingLeave.data?.length ?? 0)} />
        <StatCard label="Open work · overdue" value={workAssignments.isLoading ? "…" : `${openAssignments.length} · ${overdue.length}`} tone={overdue.length > 0 ? "primary" : "default"} />
      </div>

      <div className="mt-6 grid gap-5 xl:grid-cols-2">
        <ManagementSection title="Attendance today by branch" query={shiftsToday} isEmpty={shifts.length === 0} emptyTitle="No shifts scheduled today" emptyDescription="Shifts are scheduled per branch on the Staff page inside each branch.">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-hairline text-left text-[10px] uppercase tracking-widest text-subtle">
                  <th scope="col" className="px-5 py-3">Branch</th>
                  <th scope="col" className="px-5 py-3 text-right">Scheduled</th>
                  <th scope="col" className="px-5 py-3 text-right">Present</th>
                  <th scope="col" className="px-5 py-3 text-right">Late</th>
                  <th scope="col" className="px-5 py-3 text-right">Absent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {[...new Set(shifts.map((s) => s.propertyId))].map((pid) => {
                  const here = shifts.filter((s) => s.propertyId === pid);
                  return (
                    <tr key={pid}>
                      <th scope="row" className="px-5 py-3 text-left font-medium">{branchName(pid)}</th>
                      <td className="px-5 py-3 text-right tabular-nums">{here.length}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{here.filter((s) => s.status === "PRESENT").length}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{here.filter((s) => s.status === "LATE").length}</td>
                      <td className={`px-5 py-3 text-right tabular-nums ${here.some((s) => s.status === "ABSENT") ? "font-semibold text-destructive" : ""}`}>{here.filter((s) => s.status === "ABSENT").length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </ManagementSection>

        <ManagementSection title="Leave awaiting a decision" query={pendingLeave} isEmpty={(pendingLeave.data ?? []).length === 0} emptyTitle="No pending leave requests">
          <ul className="divide-y divide-hairline">
            {(pendingLeave.data ?? []).map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium">{l.staff?.fullName ?? "Staff member"} · {l.type.toLowerCase()}</div>
                  <div className="text-xs text-subtle">
                    {new Date(l.startDate).toLocaleDateString()} – {new Date(l.endDate).toLocaleDateString()} · {branchName(l.propertyId)}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost text-xs" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, decision: "REJECTED" })}>Reject</button>
                  <button type="button" className="btn-primary text-xs" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, decision: "APPROVED" })}>Approve</button>
                </div>
              </li>
            ))}
          </ul>
        </ManagementSection>
      </div>

      <div className="mt-6">
        <Panel title={`Staff directory · ${filtered.length} of ${(staff.data ?? []).length}`}>
          <div className="grid gap-3 border-b border-hairline p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Label htmlFor="staff-search" className="sr-only">Search staff</Label>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
              <Input id="staff-search" placeholder="Search name, title, email" className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <FilterSelect label="Branch" value={branch} onChange={setBranch} options={[[ALL, "All branches"], ...propertyList.map((p) => [p.id, p.name] as [string, string]), [NO_BRANCH, "No branch assigned"]]} />
            <FilterSelect label="Status" value={status} onChange={setStatus} options={[[ALL, "Any status"], ["ACTIVE", "Active"], ["ON_LEAVE", "On leave"], ["TERMINATED", "Terminated"]]} />
            <FilterSelect label="System access" value={access} onChange={setAccess} options={[[ALL, "Any access"], ["login", "Has a login"], ["none", "No login"]]} />
          </div>
          {staff.isLoading ? (
            <div className="grid h-48 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
          ) : staff.isError ? (
            <p className="p-8 text-center text-sm text-destructive">{staff.error instanceof ApiError ? staff.error.message : "Could not load staff."}</p>
          ) : filtered.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">{(staff.data ?? []).length === 0 ? "No staff yet. Add the first person above." : "Nobody matches these filters."}</p>
          ) : (
            <StaffRosterTable
              staff={filtered}
              properties={propertyList}
              showBranch
              actions={(s) => (
                <div className="flex items-center justify-end gap-1">
                  <button type="button" onClick={() => setViewing(s)} className="btn-ghost px-2 py-1 text-[11px]" aria-label={`View ${s.fullName}`}>View</button>
                  {!s.user && s.employmentStatus !== "TERMINATED" && (
                    <button type="button" onClick={() => setGrantingAccess(s)} className="btn-ghost px-2 py-1 text-[11px]">
                      <KeyRound className="h-3 w-3" /> Grant access
                    </button>
                  )}
                  <button type="button" onClick={() => setEditing(s)} className="text-subtle hover:text-foreground" aria-label={`Edit ${s.fullName}`}>
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            />
          )}
        </Panel>
      </div>

      {creating && <StaffFormDialog properties={propertyList} onClose={() => setCreating(false)} onSaved={invalidate} />}
      {editing && <StaffFormDialog staff={editing} properties={propertyList} onClose={() => setEditing(null)} onSaved={invalidate} />}
      {grantingAccess && <GrantAccessDialog staff={grantingAccess} onClose={() => setGrantingAccess(null)} onGranted={invalidate} />}
      {viewing && <StaffProfileDialog staff={viewing} properties={propertyList} onClose={() => setViewing(null)} />}
    </OpsShell>
  );
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div>
      <Label className="sr-only">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

// Create (no `staff` prop) or edit. Branch and Business Unit assignment
// are real fields on Staff (primaryPropertyId / primaryBusinessUnitId);
// the Business Unit list comes from what is active at the chosen branch.
function StaffFormDialog({ staff, properties, onClose, onSaved }: { staff?: Staff; properties: Property[]; onClose: () => void; onSaved: () => void }) {
  const [fullName, setFullName] = useState(staff?.fullName ?? "");
  const [jobTitle, setJobTitle] = useState(staff?.jobTitle ?? "");
  const [employeeNumber, setEmployeeNumber] = useState(staff?.employeeNumber ?? "");
  const [phone, setPhone] = useState(staff?.phone ?? "");
  const [email, setEmail] = useState(staff?.email ?? "");
  const [hireDate, setHireDate] = useState(staff?.hireDate ? staff.hireDate.slice(0, 10) : "");
  const [propertyId, setPropertyId] = useState<string>(staff?.primaryPropertyId ?? (properties.length === 1 ? properties[0].id : ""));
  const [businessUnitId, setBusinessUnitId] = useState<string>(staff?.primaryBusinessUnitId ?? NO_BRANCH);
  const [status, setStatus] = useState<EmploymentStatus>(staff?.employmentStatus ?? "ACTIVE");
  const units = useQuery({ queryKey: ["my-business-units", propertyId], queryFn: () => getMyBusinessUnits(propertyId), enabled: Boolean(propertyId) });

  const save = useMutation({
    mutationFn: async () => {
      const unit = businessUnitId === NO_BRANCH ? undefined : businessUnitId;
      if (!staff) {
        await createStaff({
          fullName: fullName.trim(),
          jobTitle: jobTitle || undefined,
          employeeNumber: employeeNumber || undefined,
          phone: phone || undefined,
          email: email || undefined,
          hireDate: hireDate || undefined,
          primaryPropertyId: propertyId || undefined,
          primaryBusinessUnitId: unit,
        });
        return;
      }
      await updateStaff(staff.id, {
        fullName: fullName.trim() || undefined,
        jobTitle: jobTitle || undefined,
        employeeNumber: employeeNumber || undefined,
        phone: phone || undefined,
        email: email || undefined,
        hireDate: hireDate || undefined,
        primaryPropertyId: propertyId || null,
        primaryBusinessUnitId: unit ?? null,
      });
      if (status !== staff.employmentStatus) await updateStaffStatus(staff.id, status);
    },
    onSuccess: () => {
      toast.success(staff ? "Staff profile updated" : "Staff member added");
      onSaved();
      onClose();
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not save this staff member."),
  });

  const submit = () => {
    if (!fullName.trim()) return void toast.error("Enter the person's full name.");
    if (email && !/.+@.+\..+/.test(email)) return void toast.error("Enter a valid contact email or leave it blank.");
    if (properties.length > 1 && !propertyId) return void toast.error("Choose the branch this person works at.");
    if (staff && status === "TERMINATED" && staff.employmentStatus !== "TERMINATED" && staff.user) {
      if (!window.confirm(`Terminating ${staff.fullName} also signs them out everywhere and blocks their login. Continue?`)) return;
    }
    save.mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans">{staff ? `Edit: ${staff.fullName}` : "Add a staff member"}</DialogTitle>
          <DialogDescription>{staff ? "Changes are recorded in the audit log." : "Creates the staff record only. Grant a login afterwards if they need one."}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div><Label htmlFor="sf-name">Full name</Label><Input id="sf-name" className="mt-1.5" value={fullName} onChange={(e) => setFullName(e.target.value)} /></div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><Label htmlFor="sf-title">Job title</Label><Input id="sf-title" className="mt-1.5" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} /></div>
            <div><Label htmlFor="sf-num">Employee #</Label><Input id="sf-num" className="mt-1.5" value={employeeNumber} onChange={(e) => setEmployeeNumber(e.target.value)} /></div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div><Label htmlFor="sf-phone">Phone</Label><Input id="sf-phone" className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
            <div><Label htmlFor="sf-email">Contact email</Label><Input id="sf-email" type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          </div>
          <div><Label htmlFor="sf-hire">Hire date</Label><Input id="sf-hire" type="date" className="mt-1.5" value={hireDate} onChange={(e) => setHireDate(e.target.value)} /></div>
          <div>
            <Label>Branch</Label>
            <Select value={propertyId || NO_BRANCH} onValueChange={(v) => { setPropertyId(v === NO_BRANCH ? "" : v); setBusinessUnitId(NO_BRANCH); }}>
              <SelectTrigger className="mt-1.5" aria-label="Branch"><SelectValue placeholder="Choose a branch" /></SelectTrigger>
              <SelectContent>
                {properties.length !== 1 && <SelectItem value={NO_BRANCH}>No branch (cannot sign in at a multi-branch organization)</SelectItem>}
                {properties.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Business Unit</Label>
            <Select value={businessUnitId} onValueChange={setBusinessUnitId} disabled={!propertyId}>
              <SelectTrigger className="mt-1.5" aria-label="Business Unit"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_BRANCH}>Not tied to one unit</SelectItem>
                {(units.data ?? []).map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="mt-1 text-[11px] text-subtle">Organizational only: it groups people on unit staff pages. It does not limit what their login can do.</p>
          </div>
          {staff && (
            <div>
              <Label>Employment status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as EmploymentStatus)}>
                <SelectTrigger className="mt-1.5" aria-label="Employment status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(EMPLOYMENT_LABEL) as EmploymentStatus[]).map((s) => <SelectItem key={s} value={s}>{EMPLOYMENT_LABEL[s]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          <button type="button" onClick={submit} disabled={save.isPending} className="btn-primary mt-2 justify-center">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : staff ? "Save changes" : "Add staff member"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function StaffProfileDialog({ staff, properties, onClose }: { staff: Staff; properties: Property[]; onClose: () => void }) {
  const leave = useQuery({ queryKey: ["leave-requests", "staff", staff.id], queryFn: () => listLeaveRequests({ staffId: staff.id }) });
  const work = useQuery({ queryKey: ["work-assignments", "staff", staff.id], queryFn: () => listWorkAssignments({ staffId: staff.id }) });
  const branch = staff.primaryPropertyId ? (properties.find((p) => p.id === staff.primaryPropertyId)?.name ?? "Unknown branch") : "No branch assigned";
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-sans">{staff.fullName}</DialogTitle>
          <DialogDescription>{staff.jobTitle ?? "No job title"} · {branch}</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Fact label="Status" value={EMPLOYMENT_LABEL[staff.employmentStatus]} />
          <Fact label="Business Unit" value={staff.primaryBusinessUnitId ? businessUnitName(staff.primaryBusinessUnitId) : "–"} />
          <Fact label="Employee #" value={staff.employeeNumber ?? "–"} />
          <Fact label="Hire date" value={staff.hireDate ? new Date(staff.hireDate).toLocaleDateString() : "–"} />
          <Fact label="Phone" value={staff.phone ?? "–"} />
          <Fact label="Contact email" value={staff.email ?? "–"} />
          <Fact label="Login" value={staff.user ? `${staff.user.email}` : "No login"} />
          <Fact label="Added" value={new Date(staff.createdAt).toLocaleDateString()} />
        </dl>
        <div className="mt-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-widest text-subtle"><CalendarCheck className="h-3.5 w-3.5" /> Leave history</div>
          {leave.isLoading ? <Loader2 className="mt-2 h-4 w-4 animate-spin" /> : leave.isError ? <p className="mt-2 text-xs text-destructive">Could not load leave.</p> : (leave.data ?? []).length === 0 ? <p className="mt-2 text-xs text-subtle">No leave requests.</p> : (
            <ul className="mt-2 divide-y divide-hairline text-sm">
              {(leave.data ?? []).slice(0, 8).map((l) => (
                <li key={l.id} className="flex items-center justify-between py-2">
                  <span>{l.type.toLowerCase()} · {new Date(l.startDate).toLocaleDateString()} – {new Date(l.endDate).toLocaleDateString()}</span>
                  <Badge variant={l.status === "APPROVED" ? "success" : l.status === "REJECTED" ? "error" : "warning"}>{l.status.toLowerCase()}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="mt-4">
          <div className="text-xs font-semibold uppercase tracking-widest text-subtle">Open work assignments</div>
          {work.isLoading ? <Loader2 className="mt-2 h-4 w-4 animate-spin" /> : work.isError ? <p className="mt-2 text-xs text-destructive">Could not load work assignments.</p> : (
            <p className="mt-2 text-sm">{(work.data ?? []).filter((a) => a.status === "PENDING" || a.status === "IN_PROGRESS").length} open · {(work.data ?? []).filter((a) => a.status === "COMPLETED").length} completed</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-widest text-subtle">{label}</dt>
      <dd className="mt-0.5 break-words">{value}</dd>
    </div>
  );
}

function GrantAccessDialog({ staff, onClose, onGranted }: { staff: Staff; onClose: () => void; onGranted: () => void }) {
  const [email, setEmail] = useState(staff.email ?? "");
  const [password, setPassword] = useState("");
  const assignableRoles = useAssignableRoles();
  const [role, setRole] = useState<string>("");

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
    if (!/.+@.+\..+/.test(email)) return void toast.error("Enter a valid email.");
    if (password.length < 8) return void toast.error("Password must be at least 8 characters.");
    if (!role) return void toast.error("Choose a role.");
    grant.mutate();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Grant system access: {staff.fullName}</DialogTitle>
          <DialogDescription>
            They sign in with this email and password. The login works only at their assigned branch
            {staff.primaryPropertyId ? "" : " — this person has no branch yet, so assign one first in a multi-branch organization"}.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div><Label htmlFor="ga-email">Login email</Label><Input id="ga-email" type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><Label htmlFor="ga-pw">Temporary password</Label><Input id="ga-pw" type="password" className="mt-1.5" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
          <div>
            <Label>Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger className="mt-1.5" aria-label="Role"><SelectValue placeholder="Choose a role" /></SelectTrigger>
              <SelectContent>
                {assignableRoles.map((r) => <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="mt-1 text-[11px] text-subtle">Review what each role can do under Staff Permissions.</p>
          </div>
          <button type="button" onClick={submit} disabled={grant.isPending} className="btn-primary mt-2 justify-center">
            {grant.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Grant access"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
