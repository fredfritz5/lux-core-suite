import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarCheck, KeyRound, Loader2, Pencil, Search, ShieldCheck, UserPlus, Users } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PermissionGrid } from "@/components/ops/PermissionGrid";
import { RoleManager } from "@/components/management/RoleManager";
import { StaffRoleAssignments } from "@/components/management/StaffRoleAssignments";
import { EMPLOYMENT_LABEL, EMPLOYMENT_VARIANT, ManagementSection } from "@/components/management/ManagementKit";
import { RemoveStaffDialog, type RemoveStaffMode } from "@/components/management/RemoveStaffDialog";
import { useAuth, useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ApiError } from "@/lib/api/client";
import { createStaff, listStaff, updateStaff, updateStaffStatus, grantStaffSystemAccess } from "@/lib/api/staff";
import { listWorkAssignments } from "@/lib/api/workAssignments";
import { listStaffShifts } from "@/lib/api/staffShifts";
import { decideLeaveRequest, listLeaveRequests } from "@/lib/api/leave";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { getRoleCatalog, listRoles, resourceLabel, type RoleAuthorityEntry } from "@/lib/api/permissions";
import { listProperties } from "@/lib/api/tenants";
import { useNavForRole } from "@/lib/role-nav";
import { businessUnitName } from "@/lib/business-unit-names";
import { roleLabel } from "@/lib/format";
import {
  EMPTY_FILTER,
  FILTER_ALL,
  FILTER_NONE,
  filterStaff,
  grantBlockedReason,
  summarizeRoleAccess,
  unitFilterOptions,
  validateGrantForm,
  type GrantFormErrors,
  type StaffDirectoryFilter,
} from "@/lib/staff-access";
import type { EmploymentStatus, Property, Staff } from "@/lib/api/types";

type StaffTab = "people" | "roles" | "attendance";
interface StaffSearch {
  tab?: StaffTab;
  // Roles tab: open this role's permissions (deep link from a profile, or
  // from the old /dashboard/permissions URL).
  role?: string;
}

export const Route = createFileRoute("/dashboard/owner/staff")({
  head: () => ({ meta: [{ title: "Staff & Permissions | Owner" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): StaffSearch => ({
    tab: search.tab === "people" || search.tab === "roles" || search.tab === "attendance" ? search.tab : undefined,
    role: typeof search.role === "string" && /^[A-Z0-9_]+$/.test(search.role) ? search.role : undefined,
  }),
  component: OwnerStaffPage,
});

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

interface RoleInfo {
  key: string;
  name: string;
  isSystem: boolean;
  bypasses: boolean;
  authority?: RoleAuthorityEntry;
}

// Staff & Permissions — the Owner's single workspace for every person in
// every branch and Business Unit: who they are, where they work, whether
// they have a login, which role that login holds and what that role can
// actually do. It merges the former Owner Staff page and the Staff
// Permissions page (/dashboard/permissions now redirects to the Roles tab).
//
// Nothing here is a new permission system: roles and their effective keys
// come from GET /permissions/catalog/roles (WP-8A2), edits go through the
// existing RoleManager / PermissionGrid, logins through POST
// /staff/:id/grant-access (WP-8A1 grant ceiling). The server enforces every
// rule; this page explains them.
function OwnerStaffPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const queryClient = useQueryClient();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: StaffTab = search.tab ?? "people";

  // The directory keeps removed people (with their history) so they can be reactivated; its own key, so it never mixes
  // with the Owner dashboard's list, which leaves them out.
  const staff = useQuery({ queryKey: ["staff", "portfolio", "with-removed"], queryFn: () => listStaff(undefined, undefined, true), enabled: isReady });
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  const catalog = useQuery({ queryKey: ["role-catalog"], queryFn: getRoleCatalog, enabled: isReady });
  const roles = useQuery({ queryKey: ["roles"], queryFn: listRoles, enabled: isReady, staleTime: 60_000 });
  const workAssignments = useQuery({ queryKey: ["work-assignments", "owner-rollup"], queryFn: () => listWorkAssignments(), enabled: isReady });
  const shiftsToday = useQuery({ queryKey: ["staff-shifts", "portfolio", todayIso()], queryFn: () => listStaffShifts({ date: todayIso() }), enabled: isReady });
  const pendingLeave = useQuery({ queryKey: ["leave-requests", "portfolio", "PENDING"], queryFn: () => listLeaveRequests({ status: "PENDING" }), enabled: isReady });

  const propertyList = properties.data ?? [];
  // Business Units ACTIVE at each branch — same query (and cache entry) the
  // Portfolio uses. Drives the unit filter and "takes effect here".
  const unitQueries = useQueries({
    queries: propertyList.map((p) => ({ queryKey: ["my-business-units", p.id], queryFn: () => getMyBusinessUnits(p.id), enabled: isReady })),
  });
  const unitsKey = unitQueries.map((q) => q.dataUpdatedAt).join(",");
  const activeUnitsByProperty = useMemo(() => {
    const map: Record<string, string[]> = {};
    propertyList.forEach((p, i) => {
      const data = unitQueries[i]?.data;
      if (data) map[p.id] = data.map((u) => u.id);
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [propertyList, unitsKey]);

  const roleInfo = useMemo(() => {
    const map = new Map<string, RoleInfo>();
    for (const r of roles.data ?? []) map.set(r.key, { key: r.key, name: r.isSystem ? roleLabel(r.key) : r.name || roleLabel(r.key), isSystem: r.isSystem, bypasses: r.bypassesPermissionChecks });
    for (const r of catalog.data?.roles ?? []) {
      const prev = map.get(r.key);
      map.set(r.key, { key: r.key, name: r.name, isSystem: r.isSystem, bypasses: prev?.bypasses ?? false, authority: r });
    }
    return map;
  }, [roles.data, catalog.data]);
  const roleName = (key: string) => roleInfo.get(key)?.name ?? roleLabel(key);

  const [filter, setFilter] = useState<StaffDirectoryFilter>(EMPTY_FILTER);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [creating, setCreating] = useState(false);
  const [viewingId, setViewingId] = useState<string | null>(null);
  const viewing = (staff.data ?? []).find((s) => s.id === viewingId) ?? null;

  const setTab = (next: StaffTab, role?: string) => navigate({ search: { tab: next === "people" ? undefined : next, role }, replace: true });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["staff"] });
    queryClient.invalidateQueries({ queryKey: ["role-catalog"] });
  };

  const filtered = useMemo(() => filterStaff(staff.data ?? [], filter), [staff.data, filter]);
  const unitOptions = useMemo(() => unitFilterOptions(staff.data ?? [], activeUnitsByProperty, filter.branch), [staff.data, activeUnitsByProperty, filter.branch]);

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

  const all = staff.data ?? [];
  const active = all.filter((s) => s.employmentStatus !== "TERMINATED");
  const openAssignments = (workAssignments.data ?? []).filter((a) => a.status === "PENDING" || a.status === "IN_PROGRESS");
  const overdue = openAssignments.filter((a) => a.dueAt && new Date(a.dueAt) < new Date());
  const shifts = shiftsToday.data ?? [];
  const branchName = (id: string | null) => (id ? (propertyList.find((p) => p.id === id)?.name ?? "Unknown branch") : "No branch assigned");
  const unassignedWithLogin = active.filter((s) => !s.primaryPropertyId && s.user).length;

  // Role filter: every role the organization has, plus any role a login
  // holds that the catalog didn't list (never hide a person).
  const roleKeys = [...new Set([...roleInfo.keys(), ...all.flatMap((s) => (s.user ? [s.user.role] : []))])].sort((a, b) => roleName(a).localeCompare(roleName(b)));
  const holders = (key: string) => all.filter((s) => s.user?.role === key).length;
  const multiBranch = propertyList.length > 1;
  const showUnitColumn = Object.values(activeUnitsByProperty).some((units) => units.length > 0) || all.some((s) => s.primaryBusinessUnitId);
  const filtersActive = (Object.keys(EMPTY_FILTER) as (keyof StaffDirectoryFilter)[]).some((k) => filter[k] !== EMPTY_FILTER[k]);

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Users className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Staff &amp; Permissions</h1>
        </div>
        <button type="button" onClick={() => setCreating(true)} className="btn-primary">
          <UserPlus className="h-4 w-4" /> Add staff member
        </button>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-subtle">
        Everyone who works for the organization — every branch, every Business Unit — in one place. Add the person, give them a login with a
        role, and the role decides what they can do. Each login works only at the person's own branch; the server enforces it.
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active staff" value={staff.isLoading ? "…" : String(active.length)} sub={`${active.filter((s) => s.user).length} with a login`} />
        <StatCard label="On shift today" value={shiftsToday.isLoading ? "…" : shiftsToday.isError ? "–" : String(shifts.filter((s) => s.status === "PRESENT" || s.status === "LATE").length)} sub={`${shifts.length} scheduled · ${shifts.filter((s) => s.status === "ABSENT").length} absent`} />
        <StatCard label="Leave awaiting decision" value={pendingLeave.isLoading ? "…" : String(pendingLeave.data?.length ?? 0)} />
        <StatCard label="Open work · overdue" value={workAssignments.isLoading ? "…" : `${openAssignments.length} · ${overdue.length}`} tone={overdue.length > 0 ? "primary" : "default"} />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as StaffTab)} className="mt-8">
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="people">Staff directory</TabsTrigger>
          <TabsTrigger value="roles">Roles &amp; permissions</TabsTrigger>
          <TabsTrigger value="attendance">Attendance &amp; leave</TabsTrigger>
        </TabsList>

        <TabsContent value="people" className="mt-5">
          <ol className="grid gap-2 rounded-xl border border-hairline bg-stone/40 p-4 text-xs leading-5 text-subtle sm:grid-cols-3">
            <li><strong className="text-foreground">1 · Add the person.</strong> A staff record with their branch and Business Unit. No login needed.</li>
            <li><strong className="text-foreground">2 · Give them a login.</strong> Choose its role; you see exactly what that role can do before you grant it.</li>
            <li><strong className="text-foreground">3 · Adjust the role.</strong> Its permissions are edited under Roles &amp; permissions and apply to everyone holding it.</li>
          </ol>

          {multiBranch && unassignedWithLogin > 0 && (
            <div role="status" className="mt-4 flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-bg p-4 text-sm">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <span className="font-medium">{unassignedWithLogin} login{unassignedWithLogin === 1 ? " has" : "s have"} no branch</span> and {unassignedWithLogin === 1 ? "is" : "are"} refused
                everywhere until one is assigned.
              </div>
              <button type="button" className="btn-ghost shrink-0 text-xs" onClick={() => setFilter({ ...EMPTY_FILTER, branch: FILTER_NONE })}>Show them</button>
            </div>
          )}

          <div className="mt-4">
            <Panel
              title={`Staff · ${filtered.length} of ${all.length}`}
              action={
                filtersActive && (
                  <button type="button" className="text-xs font-semibold text-primary hover:underline" onClick={() => setFilter(EMPTY_FILTER)}>Clear filters</button>
                )
              }
            >
              {/* 3 columns at lg: five equal columns left each dropdown too narrow for labels such as
                  "All Business Units" at 1024px; five only fit from xl. */}
              <div className="grid gap-3 border-b border-hairline p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                <div className="relative sm:col-span-2 lg:col-span-1">
                  <Label htmlFor="staff-search" className="sr-only">Search staff</Label>
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" aria-hidden="true" />
                  <Input id="staff-search" placeholder="Name, title, employee #, email" className="pl-9" value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
                </div>
                {propertyList.length > 1 && (
                  <FilterSelect
                    label="Branch"
                    value={filter.branch}
                    onChange={(v) => setFilter({ ...filter, branch: v, unit: FILTER_ALL })}
                    options={[[FILTER_ALL, "All branches"], ...propertyList.map((p) => [p.id, p.name] as [string, string]), [FILTER_NONE, "No branch assigned"]]}
                  />
                )}
                {showUnitColumn && (
                  <FilterSelect
                    label="Business Unit"
                    value={filter.unit}
                    onChange={(v) => setFilter({ ...filter, unit: v })}
                    options={[[FILTER_ALL, "All Business Units"], ...unitOptions.map((u) => [u, businessUnitName(u)] as [string, string]), [FILTER_NONE, "Not tied to a unit"]]}
                  />
                )}
                <FilterSelect
                  label="Role"
                  value={filter.role}
                  onChange={(v) => setFilter({ ...filter, role: v })}
                  options={[[FILTER_ALL, "Any role or none"], ...roleKeys.map((k) => [k, `${roleName(k)} (${holders(k)})`] as [string, string]), [FILTER_NONE, "No login yet"]]}
                />
                <FilterSelect
                  label="Status"
                  value={filter.status}
                  onChange={(v) => setFilter({ ...filter, status: v })}
                  options={[[FILTER_ALL, "Any status"], ["ACTIVE", "Active"], ["ON_LEAVE", "On leave"], ["TERMINATED", "Terminated"]]}
                />
              </div>
              {staff.isLoading ? (
                <div className="grid h-48 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
              ) : staff.isError ? (
                <p className="p-8 text-center text-sm text-destructive">{staff.error instanceof ApiError ? staff.error.message : "Could not load staff."}</p>
              ) : filtered.length === 0 ? (
                <p className="p-8 text-center text-sm text-subtle">{all.length === 0 ? "No staff yet. Add the first person above." : "Nobody matches these filters."}</p>
              ) : (
                <div className="relative overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Staff across every branch and Business Unit</caption>
                    <thead>
                      <tr className="border-b border-hairline text-left text-[10px] uppercase tracking-widest text-subtle">
                        <th scope="col" className="px-5 py-3">Person</th>
                        {propertyList.length > 1 && <th scope="col" className="px-5 py-3">Branch</th>}
                        {showUnitColumn && <th scope="col" className="px-5 py-3">Business Unit</th>}
                        <th scope="col" className="px-5 py-3">Role · login</th>
                        <th scope="col" className="px-5 py-3">Status</th>
                        <th scope="col" className="px-5 py-3"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {filtered.map((s) => {
                        const info = s.user ? roleInfo.get(s.user.role) : undefined;
                        const canGrant = !grantBlockedReason(s, propertyList.length);
                        return (
                          <tr key={s.id} className="transition hover:bg-stone/60">
                            <th scope="row" className="px-5 py-3 text-left font-normal">
                              <button type="button" onClick={() => setViewingId(s.id)} className="text-left font-medium hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                                {s.fullName}
                              </button>
                              <div className="text-[11px] text-subtle">{s.jobTitle ?? "No job title"}{s.employeeNumber ? ` · #${s.employeeNumber}` : ""}</div>
                            </th>
                            {propertyList.length > 1 && (
                              <td className={`px-5 py-3 ${s.primaryPropertyId ? "text-subtle" : "font-medium text-warning"}`}>{branchName(s.primaryPropertyId)}</td>
                            )}
                            {showUnitColumn && <td className="px-5 py-3 text-subtle">{s.primaryBusinessUnitId ? businessUnitName(s.primaryBusinessUnitId) : "–"}</td>}
                            <td className="px-5 py-3">
                              {s.user ? (
                                <div>
                                  <span className="inline-flex items-center gap-1.5">
                                    <Badge variant={info?.isSystem === false ? "gold" : "neutral"}>{roleName(s.user.role)}</Badge>
                                    {info?.isSystem === false && <span className="text-[10px] uppercase tracking-wide text-subtle">custom</span>}
                                  </span>
                                  <div className="mt-0.5 text-[11px] text-subtle">{s.user.email}</div>
                                </div>
                              ) : (
                                <span className="text-xs text-subtle">No login</span>
                              )}
                            </td>
                            <td className="px-5 py-3"><Badge variant={EMPLOYMENT_VARIANT[s.employmentStatus]}>{EMPLOYMENT_LABEL[s.employmentStatus]}</Badge></td>
                            <td className="px-5 py-3 text-right">
                              <div className="flex items-center justify-end gap-1">
                                {canGrant && (
                                  <button type="button" onClick={() => setViewingId(s.id)} className="btn-ghost px-2 py-1 text-[11px]">
                                    <KeyRound className="h-3 w-3" /> Give login
                                  </button>
                                )}
                                <button type="button" onClick={() => setViewingId(s.id)} className="btn-ghost px-2 py-1 text-[11px]" aria-label={`Manage ${s.fullName}`}>Manage</button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </TabsContent>

        <TabsContent value="roles" className="mt-5">
          <p className="max-w-3xl text-sm text-subtle">
            A role is a named set of permissions, shared by every login that holds it. Owner always has full access, and nothing here can lock you
            out of your own account. Changes reach signed-in staff within about 30 seconds.
          </p>
          <div className="mt-4">
            <RoleManager
              onShowHolders={(key) => {
                setFilter({ ...EMPTY_FILTER, role: key });
                setTab("people");
              }}
            />
          </div>
          <h2 className="mt-10 font-sans text-lg font-semibold tracking-tight">Permissions by role</h2>
          <p className="mt-1 text-sm text-subtle">
            Open a role to grant or remove permissions. Ticked = granted directly; “Effective (implied)” = still held through an older, broader
            permission.
          </p>
          <div className="mt-4">
            <PermissionGrid focusRole={search.role} />
          </div>
        </TabsContent>

        <TabsContent value="attendance" className="mt-5">
          <div className="grid gap-5 xl:grid-cols-2">
            <ManagementSection title="Attendance today by branch" query={shiftsToday} isEmpty={shifts.length === 0} emptyTitle="No shifts scheduled today" emptyDescription="Shifts are scheduled per branch on the Staff page inside each branch.">
              <div className="relative overflow-x-auto">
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
        </TabsContent>
      </Tabs>

      {creating && <StaffFormDialog properties={propertyList} onClose={() => setCreating(false)} onSaved={invalidate} />}
      {editing && <StaffFormDialog staff={editing} properties={propertyList} onClose={() => setEditing(null)} onSaved={invalidate} />}
      <StaffSheet
        staff={viewing}
        properties={propertyList}
        activeUnitsByProperty={activeUnitsByProperty}
        roleInfo={roleInfo}
        roleName={roleName}
        holders={holders}
        catalogLoading={catalog.isLoading}
        onClose={() => setViewingId(null)}
        onEdit={(s) => setEditing(s)}
        onGranted={invalidate}
        onEditRole={(key) => {
          setViewingId(null);
          setTab("roles", key);
        }}
      />
    </OpsShell>
  );
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="min-w-0 max-w-full">
      <Select value={value} onValueChange={onChange}>
        {/* fills its grid cell (the cell width, not a fixed minimum, keeps labels like "All Business Units" readable) */}
        <SelectTrigger aria-label={label} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>
          {options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

// ---------------------------------------------------------------- profile

function StaffSheet({
  staff,
  properties,
  activeUnitsByProperty,
  roleInfo,
  roleName,
  holders,
  catalogLoading,
  onClose,
  onEdit,
  onGranted,
  onEditRole,
}: {
  staff: Staff | null;
  properties: Property[];
  activeUnitsByProperty: Readonly<Record<string, readonly string[]>>;
  roleInfo: Map<string, RoleInfo>;
  roleName: (key: string) => string;
  holders: (key: string) => number;
  catalogLoading: boolean;
  onClose: () => void;
  onEdit: (s: Staff) => void;
  onGranted: () => void;
  onEditRole: (key: string) => void;
}) {
  return (
    <Sheet open={staff !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        {staff && (
          <StaffSheetBody
            key={staff.id}
            staff={staff}
            properties={properties}
            activeUnitsByProperty={activeUnitsByProperty}
            roleInfo={roleInfo}
            roleName={roleName}
            holders={holders}
            catalogLoading={catalogLoading}
            onEdit={onEdit}
            onGranted={onGranted}
            onEditRole={onEditRole}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function StaffSheetBody({
  staff,
  properties,
  activeUnitsByProperty,
  roleInfo,
  roleName,
  holders,
  catalogLoading,
  onEdit,
  onGranted,
  onEditRole,
}: {
  staff: Staff;
  properties: Property[];
  activeUnitsByProperty: Readonly<Record<string, readonly string[]>>;
  roleInfo: Map<string, RoleInfo>;
  roleName: (key: string) => string;
  holders: (key: string) => number;
  catalogLoading: boolean;
  onEdit: (s: Staff) => void;
  onGranted: () => void;
  onEditRole: (key: string) => void;
}) {
  const leave = useQuery({ queryKey: ["leave-requests", "staff", staff.id], queryFn: () => listLeaveRequests({ staffId: staff.id }) });
  const work = useQuery({ queryKey: ["work-assignments", "staff", staff.id], queryFn: () => listWorkAssignments({ staffId: staff.id }) });

  // The branch whose Business Units this person's login works in. A
  // single-branch organization resolves a branch-less record to its only
  // branch, exactly as the server does.
  const effectiveBranchId = staff.primaryPropertyId ?? (properties.length === 1 ? properties[0].id : null);
  const branch = properties.find((p) => p.id === effectiveBranchId);
  const unitIds = effectiveBranchId ? activeUnitsByProperty[effectiveBranchId] : undefined;
  const activeUnits = unitIds ? new Set(unitIds) : null;
  const blocked = grantBlockedReason(staff, properties.length);
  const info = staff.user ? roleInfo.get(staff.user.role) : undefined;
  // Removing someone who has left. Hidden on your own record (the server refuses that too) and for people without the staff permission.
  const myUserId = useAuth().data?.user.id;
  const canRemove = canPerform(useCapabilities(), "staff.remove") && staff.user?.id !== myUserId;
  const [confirming, setConfirming] = useState<RemoveStaffMode | null>(null);

  return (
    <>
      <SheetHeader>
        <SheetTitle className="font-sans">{staff.fullName}</SheetTitle>
        <SheetDescription>
          {staff.jobTitle ?? "No job title"} · {branch?.name ?? "No branch assigned"}
          {staff.primaryBusinessUnitId ? ` · ${businessUnitName(staff.primaryBusinessUnitId)}` : ""}
        </SheetDescription>
        <div><Badge variant={EMPLOYMENT_VARIANT[staff.employmentStatus]}>{EMPLOYMENT_LABEL[staff.employmentStatus]}</Badge></div>
      </SheetHeader>

      <SheetSection title="Where they work" action={<button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={() => onEdit(staff)}><Pencil className="h-3 w-3" /> Edit profile</button>}>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          <Fact label="Branch" value={staff.primaryPropertyId ? (branch?.name ?? "Unknown branch") : properties.length === 1 ? `${properties[0].name} (only branch)` : "No branch assigned"} warn={!staff.primaryPropertyId && properties.length > 1} />
          <Fact label="Business Unit" value={staff.primaryBusinessUnitId ? businessUnitName(staff.primaryBusinessUnitId) : "Not tied to one unit"} />
          <Fact label="Employee #" value={staff.employeeNumber ?? "–"} />
          <Fact label="Hire date" value={staff.hireDate ? new Date(staff.hireDate).toLocaleDateString() : "–"} />
          <Fact label="Phone" value={staff.phone ?? "–"} />
          <Fact label="Contact email" value={staff.email ?? "–"} />
        </dl>
        <p className="mt-3 text-[11px] leading-5 text-subtle">
          The Business Unit groups people on each unit's staff page. It does not limit what a login can do — the role does, across every unit
          active at the branch.
        </p>
      </SheetSection>

      <SheetSection title="Login and role">
        {staff.user ? (
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              <span className="text-sm">Current role</span>
              <Badge variant={info?.isSystem === false ? "gold" : "neutral"} className="text-xs">{roleName(staff.user.role)}</Badge>
              <span className="text-[11px] text-subtle">{info ? (info.isSystem ? "built-in" : "custom") : ""}</span>
            </div>
            <div className="mt-1 text-xs text-subtle">Signs in as {staff.user.email}</div>
            <div className="mt-4">
              <RoleAccessView info={info} loading={catalogLoading} activeUnits={activeUnits} branchLabel={branch?.name} />
            </div>
            {info && !info.bypasses && (
              <div className="mt-4 rounded-lg border border-hairline p-3 text-xs leading-5 text-subtle">
                {holders(staff.user.role) > 1
                  ? `${holders(staff.user.role) - 1} other ${holders(staff.user.role) - 1 === 1 ? "person holds" : "people hold"} this role. Editing its permissions changes access for all of them.`
                  : "Nobody else holds this role."}
                <div className="mt-2">
                  <button type="button" className="btn-ghost px-2 py-1 text-[11px]" onClick={() => onEditRole(staff.user!.role)}>
                    Edit {roleName(staff.user.role)} permissions
                  </button>
                </div>
              </div>
            )}
            <div className="mt-5 border-t border-hairline pt-4">
              <StaffRoleAssignments
                staff={staff}
                properties={properties}
                roles={[...roleInfo.values()]}
                roleName={roleName}
                activeUnitsByProperty={activeUnitsByProperty}
                onChanged={onGranted}
              />
            </div>
          </div>
        ) : blocked ? (
          <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning-bg p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
            <div>
              <p>{blocked}</p>
              {staff.employmentStatus !== "TERMINATED" && (
                <button type="button" className="btn-ghost mt-2 px-2 py-1 text-[11px]" onClick={() => onEdit(staff)}>Assign a branch</button>
              )}
            </div>
          </div>
        ) : (
          <GrantAccessForm staff={staff} roleInfo={roleInfo} catalogLoading={catalogLoading} activeUnits={activeUnits} branchLabel={branch?.name} onGranted={onGranted} />
        )}
      </SheetSection>

      <SheetSection title="Leave and work">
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
        <div className="mt-4 text-xs font-semibold uppercase tracking-widest text-subtle">Work assignments</div>
        {work.isLoading ? <Loader2 className="mt-2 h-4 w-4 animate-spin" /> : work.isError ? <p className="mt-2 text-xs text-destructive">Could not load work assignments.</p> : (
          <p className="mt-2 text-sm">{(work.data ?? []).filter((a) => a.status === "PENDING" || a.status === "IN_PROGRESS").length} open · {(work.data ?? []).filter((a) => a.status === "COMPLETED").length} completed</p>
        )}
      </SheetSection>

      {canRemove && (
        <SheetSection title={staff.employmentStatus === "TERMINATED" ? "Employment" : "No longer working here?"}>
          {staff.employmentStatus === "TERMINATED" ? (
            <>
              <p className="text-sm text-subtle">This person was removed from staff. They can't sign in, and they don't show in active lists. Their history is kept.</p>
              <button type="button" className="btn-ghost mt-3 px-3 py-1.5 text-xs" onClick={() => setConfirming("reactivate")}>Reactivate</button>
            </>
          ) : (
            <>
              <p className="text-sm text-subtle">
                Remove them when they have left. {staff.user ? "Their login stops working straight away. " : ""}Their payments, orders and records stay, so your history is not lost.
              </p>
              <button type="button" className="mt-3 inline-flex items-center rounded-md border border-destructive/50 px-3 py-1.5 text-xs font-semibold text-destructive hover:bg-destructive/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-destructive" onClick={() => setConfirming("remove")}>
                Remove from staff
              </button>
            </>
          )}
        </SheetSection>
      )}
      {confirming && <RemoveStaffDialog staff={staff} mode={confirming} onClose={() => setConfirming(null)} onDone={onGranted} />}
    </>
  );
}

function SheetSection({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-6 border-t border-hairline pt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-subtle">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

// What a role can actually do for this person: the server's effective keys
// for the role, split into what takes effect at their branch (platform keys
// + units active there) and what has no effect there.
function RoleAccessView({ info, loading, activeUnits, branchLabel }: { info?: RoleInfo; loading: boolean; activeUnits: ReadonlySet<string> | null; branchLabel?: string }) {
  if (info?.bypasses) {
    return <p className="text-sm">Full access — this role bypasses permission checks.</p>;
  }
  if (loading) return <Loader2 className="h-4 w-4 animate-spin text-subtle" aria-label="Loading permissions" />;
  if (!info?.authority) return <p className="text-xs text-subtle">This role's permissions could not be loaded.</p>;
  const role = info.authority;
  const summary = summarizeRoleAccess(role.effective, activeUnits);
  return (
    <div>
      <div className="text-sm font-medium">
        {summary.appliesCount === 0 ? "This role grants no permissions" : `${summary.appliesCount} permission${summary.appliesCount === 1 ? "" : "s"} in effect`}
        {branchLabel ? ` at ${branchLabel}` : ""}
      </div>
      {summary.applies.length > 0 && (
        <ul className="mt-2 divide-y divide-hairline rounded-lg border border-hairline">
          {summary.applies.map((group) => (
            <li key={group.unitId ?? "platform"}>
              <details className="group px-3 py-2">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                  <span>{group.label}</span>
                  <span className="text-xs tabular-nums text-subtle">{group.keys.length} <span className="ml-1 inline-block transition-transform group-open:rotate-90" aria-hidden="true">›</span></span>
                </summary>
                <ul className="mt-2 space-y-1 pb-1 text-xs">
                  {group.keys.map((key) => (
                    <li key={key}>
                      {resourceLabel(key)}
                      {!role.explicit.includes(key) && <span className="ml-1 text-warning">(implied by an older, broader permission)</span>}
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          ))}
        </ul>
      )}
      {summary.inactiveCount > 0 && (
        <p className="mt-2 text-[11px] leading-5 text-subtle">
          {summary.inactiveCount} more permission{summary.inactiveCount === 1 ? "" : "s"} in this role have no effect here because{" "}
          {summary.inactive.map((g) => g.label).join(", ")} {summary.inactive.length === 1 ? "is" : "are"} not active at {branchLabel ?? "this branch"}.
        </p>
      )}
    </div>
  );
}

function GrantAccessForm({
  staff,
  roleInfo,
  catalogLoading,
  activeUnits,
  branchLabel,
  onGranted,
}: {
  staff: Staff;
  roleInfo: Map<string, RoleInfo>;
  catalogLoading: boolean;
  activeUnits: ReadonlySet<string> | null;
  branchLabel?: string;
  onGranted: () => void;
}) {
  const [email, setEmail] = useState(staff.email ?? "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<string>("");
  const [errors, setErrors] = useState<GrantFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  // Bypass roles (Owner, AI service) are never offered; the server refuses them anyway.
  const options = [...roleInfo.values()].filter((r) => !r.bypasses).sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name));

  const grant = useMutation({
    mutationFn: () => grantStaffSystemAccess(staff.id, { email: email.trim(), password, role }),
    onSuccess: () => {
      setServerError(null);
      toast.success(`${staff.fullName} can now sign in as ${options.find((o) => o.key === role)?.name ?? role}`);
      onGranted();
    },
    onError: (error: unknown) => {
      const message = error instanceof ApiError ? error.message : "Could not grant system access. Check your connection and try again.";
      setServerError(message);
      toast.error(message);
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);
    const next = validateGrantForm({ email, password, role });
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    grant.mutate();
  };

  const selected = role ? roleInfo.get(role) : undefined;

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <p className="text-xs leading-5 text-subtle">
        No login yet. Give {staff.fullName} a login: they sign in with this email and temporary password, and the role decides what they can
        do{branchLabel ? ` at ${branchLabel}` : ""}.
      </p>
      <div>
        <Label htmlFor="ga-role">Role for this login</Label>
        <Select value={role} onValueChange={(v) => { setRole(v); setErrors({ ...errors, role: undefined }); }}>
          <SelectTrigger id="ga-role" className="mt-1.5" aria-invalid={Boolean(errors.role)} aria-describedby={errors.role ? "ga-role-error" : undefined}>
            <SelectValue placeholder="Choose a role" />
          </SelectTrigger>
          <SelectContent>
            {options.map((r) => (
              <SelectItem key={r.key} value={r.key}>
                {r.name}{r.isSystem ? "" : " (custom)"}{r.authority ? ` · ${r.authority.effective.length} permissions` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.role && <p id="ga-role-error" className="mt-1 text-xs text-destructive">{errors.role}</p>}
        {!catalogLoading && options.length === 0 && (
          <p className="mt-1 text-xs text-destructive">The organization's roles could not be loaded. Refresh the page to try again.</p>
        )}
      </div>
      {selected && (
        <div className="rounded-lg border border-hairline bg-stone/40 p-3">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-subtle">What {selected.name} can do</div>
          <RoleAccessView info={selected} loading={catalogLoading} activeUnits={activeUnits} branchLabel={branchLabel} />
        </div>
      )}
      <div>
        <Label htmlFor="ga-email">Login email</Label>
        <Input id="ga-email" type="email" autoComplete="off" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "ga-email-error" : undefined} />
        {errors.email && <p id="ga-email-error" className="mt-1 text-xs text-destructive">{errors.email}</p>}
      </div>
      <div>
        <Label htmlFor="ga-pw">Temporary password</Label>
        <Input id="ga-pw" type="password" autoComplete="new-password" className="mt-1.5" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? "ga-pw-error" : "ga-pw-hint"} />
        {errors.password ? <p id="ga-pw-error" className="mt-1 text-xs text-destructive">{errors.password}</p> : <p id="ga-pw-hint" className="mt-1 text-[11px] text-subtle">At least 8 characters. Share it with them privately.</p>}
      </div>
      {serverError && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-error-bg p-3 text-sm text-destructive">{serverError}</p>
      )}
      <button type="submit" disabled={grant.isPending} className="btn-primary justify-center">
        {grant.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <><KeyRound className="h-4 w-4" /> Give login{selected ? ` as ${selected.name}` : ""}</>}
      </button>
      <p className="text-[11px] leading-5 text-subtle">The server checks every grant: a role with more access than the person granting it is refused.</p>
    </form>
  );
}

function Fact({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-widest text-subtle">{label}</dt>
      <dd className={`mt-0.5 break-words ${warn ? "font-medium text-warning" : ""}`}>{value}</dd>
    </div>
  );
}

// ---------------------------------------------------------------- staff record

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
  const [businessUnitId, setBusinessUnitId] = useState<string>(staff?.primaryBusinessUnitId ?? FILTER_NONE);
  const [status, setStatus] = useState<EmploymentStatus>(staff?.employmentStatus ?? "ACTIVE");
  const [formError, setFormError] = useState<string | null>(null);
  const units = useQuery({ queryKey: ["my-business-units", propertyId], queryFn: () => getMyBusinessUnits(propertyId), enabled: Boolean(propertyId) });

  const save = useMutation({
    mutationFn: async () => {
      const unit = businessUnitId === FILTER_NONE ? undefined : businessUnitId;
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
    onError: (error: unknown) => {
      const message = error instanceof ApiError ? error.message : "Could not save this staff member.";
      setFormError(message);
      toast.error(message);
    },
  });

  const submit = () => {
    setFormError(null);
    if (!fullName.trim()) return void setFormError("Enter the person's full name.");
    if (email && !/.+@.+\..+/.test(email)) return void setFormError("Enter a valid contact email or leave it blank.");
    if (properties.length > 1 && !propertyId) return void setFormError("Choose the branch this person works at.");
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
          <DialogDescription>{staff ? "Changes are recorded in the audit log." : "Creates the staff record only. Give them a login afterwards from their profile if they need one."}</DialogDescription>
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
            <Label htmlFor="sf-branch">Branch</Label>
            <Select value={propertyId || FILTER_NONE} onValueChange={(v) => { setPropertyId(v === FILTER_NONE ? "" : v); setBusinessUnitId(FILTER_NONE); }}>
              <SelectTrigger id="sf-branch" className="mt-1.5"><SelectValue placeholder="Choose a branch" /></SelectTrigger>
              <SelectContent>
                {properties.length !== 1 && <SelectItem value={FILTER_NONE}>No branch (cannot sign in at a multi-branch organization)</SelectItem>}
                {properties.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="sf-unit">Business Unit</Label>
            <Select value={businessUnitId} onValueChange={setBusinessUnitId} disabled={!propertyId}>
              <SelectTrigger id="sf-unit" className="mt-1.5"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={FILTER_NONE}>Not tied to one unit</SelectItem>
                {(units.data ?? []).map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <p className="mt-1 text-[11px] text-subtle">Organizational only: it groups people on unit staff pages. It does not limit what their login can do.</p>
          </div>
          {staff && (
            <div>
              <Label htmlFor="sf-status">Employment status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as EmploymentStatus)}>
                <SelectTrigger id="sf-status" className="mt-1.5"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(EMPLOYMENT_LABEL) as EmploymentStatus[]).map((s) => <SelectItem key={s} value={s} disabled={s === "TERMINATED" && staff.employmentStatus !== "TERMINATED"}>{EMPLOYMENT_LABEL[s]}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-[11px] text-subtle">To remove someone who has left, open their profile and choose "Remove from staff". It asks you to confirm.</p>
            </div>
          )}
          {formError && <p role="alert" className="rounded-md border border-destructive/30 bg-error-bg p-3 text-sm text-destructive">{formError}</p>}
          <button type="button" onClick={submit} disabled={save.isPending} className="btn-primary mt-2 justify-center">
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : staff ? "Save changes" : "Add staff member"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
