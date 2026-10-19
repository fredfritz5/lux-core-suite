import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Building2, Loader2, MapPin, Pencil } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import {
  AccessScopeNote,
  CollectedBasisNote,
  GuardedLink,
  ManagementSection,
  RecentNotificationsPanel,
  RevenueByUnitTable,
  StaffRosterTable,
} from "@/components/management/ManagementKit";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useActiveBusinessUnits, useCanAny, useHasDerived } from "@/hooks/use-capabilities";
import { ApiError } from "@/lib/api/client";
import { updateProperty } from "@/lib/api/tenants";
import { listStaff } from "@/lib/api/staff";
import { clockIn, clockOut, listStaffShifts, markShiftAttendance } from "@/lib/api/staffShifts";
import { getManagementSummary } from "@/lib/api/reports";
import { listMaintenanceTasks } from "@/lib/api/maintenance";
import { listSecurityLogs } from "@/lib/api/security";
import type { Property, StaffShift } from "@/lib/api/types";
import { useNavForRole } from "@/lib/role-nav";
import { BUSINESS_UNIT_HOME } from "@/lib/business-unit-names";

export const Route = createFileRoute("/dashboard/property")({
  head: () => ({ meta: [{ title: "Property Overview | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: PropertyOverviewPage,
});

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

// P1-C — the Branch / Property Manager workspace: property-oriented
// administration of ONE branch (profile, installed units, the people
// assigned there, today's attendance with real clock-in / clock-out /
// absence actions, open operational issues, sales by unit, notifications).
//
// Branch Manager is NOT a built-in role. It is a custom-role
// configuration (see the role manager): what makes it property-scoped is
// the server, not this page — every non-Owner login is confined by
// attachPropertyContext to its Staff.primaryPropertyId, so a "Branch
// Manager" can never read or act on another branch however the screen is
// manipulated. What the server does NOT enforce, and this page therefore
// does not pretend to offer: a manager of several branches, or a manager
// limited to some Business Units of a branch (Role.scope/businessUnitId
// are stored but unenforced). Every section requires the key its own API
// checks, so a role with only some keys sees only those sections.
function PropertyOverviewPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const queryClient = useQueryClient();
  const { filterPropertyId, properties } = usePropertyContext();
  const portfolio = useHasDerived("platform.portfolio");
  const { units } = useActiveBusinessUnits();
  const needsBranch = portfolio && !filterPropertyId && properties.length > 1;
  const property = properties.find((p) => p.id === filterPropertyId) ?? (properties.length === 1 ? properties[0] : undefined);
  const scopeKey = filterPropertyId ?? "own";
  const enabled = isReady && !needsBranch;

  const canStaff = useCanAny("staff");
  const canReports = useCanAny("reports");
  const canProperties = useCanAny("properties");
  const canMaintenance = useCanAny("maintenance_report");
  const canSecurity = useCanAny("security");

  const staff = useQuery({ queryKey: ["staff", "property", scopeKey], queryFn: () => listStaff(filterPropertyId), enabled: enabled && canStaff });
  const shifts = useQuery({ queryKey: ["staff-shifts", scopeKey, todayIso()], queryFn: () => listStaffShifts({ propertyId: filterPropertyId, date: todayIso() }), enabled: enabled && canStaff });
  const summary = useQuery({ queryKey: ["management-summary", scopeKey], queryFn: () => getManagementSummary(filterPropertyId), enabled: enabled && canReports });
  const maintenance = useQuery({ queryKey: ["maintenance-tasks", scopeKey, "management"], queryFn: () => listMaintenanceTasks({ propertyId: filterPropertyId }), enabled: enabled && canMaintenance });
  const security = useQuery({ queryKey: ["security-logs", scopeKey], queryFn: () => listSecurityLogs(filterPropertyId), enabled: enabled && canSecurity });

  const attendance = useMutation({
    mutationFn: async ({ shift, action }: { shift: StaffShift; action: "in" | "out" | "absent" }) => {
      if (action === "in") return clockIn(shift.id);
      if (action === "out") return clockOut(shift.id);
      return markShiftAttendance(shift.id, "ABSENT");
    },
    onSuccess: (_d, v) => {
      toast.success(v.action === "in" ? "Clocked in" : v.action === "out" ? "Clocked out" : "Marked absent");
      queryClient.invalidateQueries({ queryKey: ["staff-shifts"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not update attendance."),
  });

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }

  const activeUnits = units ?? [];
  const staffRows = (staff.data ?? []).filter((s) => s.employmentStatus !== "TERMINATED");
  const shiftRows = shifts.data ?? [];
  const openMaintenance = (maintenance.data ?? []).filter((t) => t.status === "REPORTED" || t.status === "ASSIGNED" || t.status === "IN_PROGRESS");
  const openIncidents = (security.data ?? []).filter((l) => !l.resolvedAt);
  const branchMoney = summary.data?.byProperty[0];

  return (
    <OpsShell brand="Hospitality" role={`Property · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Building2 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Property overview</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Your branch at a glance: its details, what it operates, its people today and what needs fixing.</p>

      {needsBranch ? (
        <div className="mt-8 rounded-xl border border-dashed border-hairline bg-card p-8 text-center">
          <p className="text-sm font-medium">Select a branch to see its property overview.</p>
          <Link to="/dashboard/owner" className="btn-primary mt-4 inline-flex">Open portfolio <ArrowRight className="h-4 w-4" /></Link>
        </div>
      ) : (
        <>
          <section className="mt-6 grid gap-5 xl:grid-cols-[1.3fr_1fr]">
            <PropertyProfile property={property} canEdit={canProperties} />
            <Panel title={`Business Units here · ${activeUnits.length}`}>
              {activeUnits.length === 0 ? (
                <p className="p-5 text-sm text-subtle">No Business Unit is active at this branch.{canProperties ? " Activate one from Branches." : ""}</p>
              ) : (
                <ul className="divide-y divide-hairline">
                  {activeUnits.map((u) => (
                    <li key={u.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                      <span className="font-medium">{u.name}</span>
                      {BUSINESS_UNIT_HOME[u.id] && <GuardedLink to={BUSINESS_UNIT_HOME[u.id]}>Open <ArrowRight className="h-3 w-3" /></GuardedLink>}
                    </li>
                  ))}
                </ul>
              )}
              <div className="border-t border-hairline px-5 py-3"><GuardedLink to="/dashboard/properties">Branch settings <ArrowRight className="h-3 w-3" /></GuardedLink></div>
            </Panel>
          </section>

          {canStaff && (
            <section className="mt-5 grid gap-5 xl:grid-cols-2">
              <ManagementSection
                title={`Attendance today · ${shiftRows.length} scheduled`}
                query={shifts}
                isEmpty={shiftRows.length === 0}
                emptyTitle="No shifts scheduled today"
                emptyDescription="Schedule shifts on the Staff page."
                action={<GuardedLink to="/dashboard/staff">Shifts <ArrowRight className="h-3 w-3" /></GuardedLink>}
              >
                <ul className="divide-y divide-hairline">
                  {shiftRows.map((s) => (
                    <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                      <div className="min-w-0">
                        <div className="text-sm font-medium">{s.staff?.fullName ?? "Staff member"}</div>
                        <div className="text-xs text-subtle">
                          {s.period.toLowerCase()}
                          {s.actualClockIn ? ` · in ${new Date(s.actualClockIn).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
                          {s.actualClockOut ? ` · out ${new Date(s.actualClockOut).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
                          {s.lateMinutes ? ` · ${s.lateMinutes} min late` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant={s.status === "PRESENT" ? "success" : s.status === "ABSENT" ? "error" : s.status === "LATE" ? "warning" : "neutral"}>{s.status.toLowerCase().replace("_", " ")}</Badge>
                        {!s.actualClockIn && s.status !== "ABSENT" && s.status !== "ON_LEAVE" && (
                          <>
                            <button type="button" className="btn-primary px-2 py-1 text-[11px]" disabled={attendance.isPending} onClick={() => attendance.mutate({ shift: s, action: "in" })}>Clock in</button>
                            <button type="button" className="btn-ghost px-2 py-1 text-[11px]" disabled={attendance.isPending} onClick={() => attendance.mutate({ shift: s, action: "absent" })}>Absent</button>
                          </>
                        )}
                        {s.actualClockIn && !s.actualClockOut && (
                          <button type="button" className="btn-ghost px-2 py-1 text-[11px]" disabled={attendance.isPending} onClick={() => attendance.mutate({ shift: s, action: "out" })}>Clock out</button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </ManagementSection>

              <ManagementSection
                title={`Staff assigned here · ${staffRows.length}`}
                query={staff}
                isEmpty={staffRows.length === 0}
                emptyTitle="Nobody is assigned to this branch yet"
                action={<GuardedLink to="/dashboard/staff-leave">Leave <ArrowRight className="h-3 w-3" /></GuardedLink>}
              >
                <StaffRosterTable staff={staffRows} />
              </ManagementSection>
            </section>
          )}

          {(canMaintenance || canSecurity) && (
            <section className="mt-5 grid gap-5 xl:grid-cols-2">
              {canMaintenance && (
                <ManagementSection
                  title={`Open maintenance · ${openMaintenance.length}`}
                  query={maintenance}
                  isEmpty={openMaintenance.length === 0}
                  emptyTitle="No open maintenance tasks"
                  action={<GuardedLink to="/dashboard/maintenance">Maintenance <ArrowRight className="h-3 w-3" /></GuardedLink>}
                >
                  <ul className="divide-y divide-hairline">
                    {openMaintenance.slice(0, 8).map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{t.description}</div>
                          <div className="text-xs text-subtle">{t.category.toLowerCase()}{t.room ? ` · Room ${t.room.label}` : ""} · {t.assignedTo?.fullName ?? "unassigned"}</div>
                        </div>
                        <Badge variant={t.priority === "URGENT" ? "error" : t.priority === "HIGH" ? "warning" : "neutral"}>{t.priority.toLowerCase()}</Badge>
                      </li>
                    ))}
                  </ul>
                </ManagementSection>
              )}
              {canSecurity && (
                <ManagementSection
                  title={`Unresolved security log entries · ${openIncidents.length}`}
                  query={security}
                  isEmpty={openIncidents.length === 0}
                  emptyTitle="Nothing unresolved"
                  action={<GuardedLink to="/dashboard/security">Security <ArrowRight className="h-3 w-3" /></GuardedLink>}
                >
                  <ul className="divide-y divide-hairline">
                    {openIncidents.slice(0, 8).map((l) => (
                      <li key={l.id} className="px-5 py-3 text-sm">
                        <div className="font-medium">{l.type.toLowerCase()}</div>
                        <div className="line-clamp-2 text-xs text-subtle">{l.description}</div>
                      </li>
                    ))}
                  </ul>
                </ManagementSection>
              )}
            </section>
          )}

          {canReports && (
            <section className="mt-5 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
              <ManagementSection title="Sales by Business Unit (collected)" query={summary} isEmpty={(branchMoney?.byBusinessUnit.length ?? 0) === 0} emptyTitle="No completed payments in the last 30 days">
                <RevenueByUnitTable rows={branchMoney?.byBusinessUnit ?? []} />
              </ManagementSection>
              <CollectedBasisNote summary={summary.data} />
            </section>
          )}

          <section className="mt-5 grid gap-5 xl:grid-cols-2">
            <RecentNotificationsPanel />
            <div className="grid gap-4">
              <AccessScopeNote />
              <div className="rounded-lg border border-hairline bg-card p-4 text-xs leading-5 text-subtle">
                <div className="font-medium text-foreground">Not available in this workspace yet</div>
                <ul className="mt-1.5 list-disc space-y-1 pl-5">
                  <li>Managing more than one branch from one login (needs scoped multi-branch assignment).</li>
                  <li>A manager limited to some Business Units of this branch (unit-scoped roles are not enforced).</li>
                  <li>Creating branches, changing plans or editing roles — Owner only.</li>
                </ul>
              </div>
            </div>
          </section>
        </>
      )}
    </OpsShell>
  );
}

function PropertyProfile({ property, canEdit }: { property?: Property; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", address: "", phone: "", email: "" });
  const save = useMutation({
    mutationFn: () =>
      updateProperty(property!.id, {
        name: form.name.trim(),
        address: form.address.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
      }),
    onSuccess: () => {
      toast.success("Branch details saved");
      queryClient.invalidateQueries({ queryKey: ["properties"] });
      setOpen(false);
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not save the branch details."),
  });

  if (!property) {
    return <Panel title="Branch"><p className="p-5 text-sm text-subtle">No branch is resolved for your account.</p></Panel>;
  }
  return (
    <Panel
      title={property.name}
      action={
        canEdit ? (
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => {
              setForm({ name: property.name, address: property.address ?? "", phone: property.phone ?? "", email: property.email ?? "" });
              setOpen(true);
            }}
          >
            <Pencil className="h-3.5 w-3.5" /> Edit
          </button>
        ) : undefined
      }
    >
      <dl className="grid gap-3 p-5 text-sm sm:grid-cols-2">
        <div><dt className="text-[10px] uppercase tracking-widest text-subtle">Status</dt><dd className="mt-0.5"><Badge variant={property.status === "ACTIVE" ? "success" : "error"}>{property.status.toLowerCase()}</Badge></dd></div>
        <div><dt className="text-[10px] uppercase tracking-widest text-subtle">Address</dt><dd className="mt-0.5 flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />{property.address || "Not added"}</dd></div>
        <div><dt className="text-[10px] uppercase tracking-widest text-subtle">Phone</dt><dd className="mt-0.5">{property.phone || "Not added"}</dd></div>
        <div><dt className="text-[10px] uppercase tracking-widest text-subtle">Email</dt><dd className="mt-0.5 break-all">{property.email || "Not added"}</dd></div>
      </dl>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-sans">Edit branch details</DialogTitle>
            <DialogDescription>Only your own branch can be changed; the change is recorded in the audit log.</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (!form.name.trim()) return void toast.error("A branch needs a name.");
              if (form.email.trim() && !/.+@.+\..+/.test(form.email.trim())) return void toast.error("Enter a valid email.");
              save.mutate();
            }}
          >
            {(["name", "address", "phone", "email"] as const).map((field) => (
              <div key={field}>
                <Label htmlFor={`pp-${field}`} className="capitalize">{field}</Label>
                <Input id={`pp-${field}`} className="mt-1.5" type={field === "email" ? "email" : "text"} value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} />
              </div>
            ))}
            <button type="submit" disabled={save.isPending} className="btn-primary mt-2 justify-center">
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
