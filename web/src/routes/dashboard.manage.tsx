import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Gauge, Loader2, RefreshCw } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import {
  AccessScopeNote,
  AttentionList,
  CollectedBasisNote,
  GuardedLink,
  ManagementSection,
  RecentAuditPanel,
  RecentNotificationsPanel,
  moneyLabel,
  useCanOpen,
  type AttentionItem,
} from "@/components/management/ManagementKit";
import { OperationsExceptionsPanel } from "@/components/management/OperationsExceptionsPanel";
import { UnitOverviewCard } from "@/components/management/UnitOverview";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useActiveBusinessUnits, useCanAny, useHasDerived } from "@/hooks/use-capabilities";
import { ApiError } from "@/lib/api/client";
import { getManagementSummary } from "@/lib/api/reports";
import { listStaffShifts } from "@/lib/api/staffShifts";
import { decideLeaveRequest, listLeaveRequests } from "@/lib/api/leave";
import { listWorkAssignments } from "@/lib/api/workAssignments";
import { listMaintenanceTasks } from "@/lib/api/maintenance";
import { listSecurityLogs } from "@/lib/api/security";
import { listGuestRequestsQueue } from "@/lib/api/guestRequests";
import { listInventoryItems } from "@/lib/api/inventory";
import { useNavForRole } from "@/lib/role-nav";
import { BUSINESS_UNIT_REPORTS, businessUnitName } from "@/lib/business-unit-names";

export const Route = createFileRoute("/dashboard/manage")({
  head: () => ({ meta: [{ title: "Management Overview | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: ManagementOverviewPage,
});

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

// P1-B — the General Manager's operational management workspace for ONE
// branch, across every Business Unit active there (it does not assume
// Accommodation: a Restaurant-only branch gets Restaurant cards only).
//
// Route requirement: `reports` + `staff` (registry). Each section below is
// additionally shown only when the user holds the key the server checks on
// that section's own API, so the same page works for the built-in GM, for
// an Owner who has entered a branch, and for a custom "Branch Manager"
// role with fewer keys. Branch scope is the server's: a non-Owner is
// confined to their own branch by attachPropertyContext whatever is
// selected here.
function ManagementOverviewPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const queryClient = useQueryClient();
  const canOpen = useCanOpen();
  const { filterPropertyId, properties } = usePropertyContext();
  const portfolio = useHasDerived("platform.portfolio");
  const { units } = useActiveBusinessUnits();
  const needsBranch = portfolio && !filterPropertyId && properties.length > 1;
  const enabled = isReady && !needsBranch;
  const scopeKey = filterPropertyId ?? "own";

  const canMaintenance = useCanAny("maintenance_report");
  const canSecurity = useCanAny("security");
  const canGuestQueue = useCanAny("guest_requests_queue");
  const canInventory = useCanAny("inventory_report");

  const summary = useQuery({ queryKey: ["management-summary", scopeKey], queryFn: () => getManagementSummary(filterPropertyId), enabled });
  const shifts = useQuery({ queryKey: ["staff-shifts", scopeKey, todayIso()], queryFn: () => listStaffShifts({ propertyId: filterPropertyId, date: todayIso() }), enabled });
  const pendingLeave = useQuery({ queryKey: ["leave-requests", scopeKey, "PENDING"], queryFn: () => listLeaveRequests({ propertyId: filterPropertyId, status: "PENDING" }), enabled });
  const work = useQuery({ queryKey: ["work-assignments", scopeKey], queryFn: () => listWorkAssignments(), enabled });
  const maintenance = useQuery({ queryKey: ["maintenance-tasks", scopeKey, "management"], queryFn: () => listMaintenanceTasks({ propertyId: filterPropertyId }), enabled: enabled && canMaintenance });
  const security = useQuery({ queryKey: ["security-logs", scopeKey], queryFn: () => listSecurityLogs(filterPropertyId), enabled: enabled && canSecurity });
  const guestQueue = useQuery({ queryKey: ["guest-requests", scopeKey], queryFn: () => listGuestRequestsQueue({ propertyId: filterPropertyId }), enabled: enabled && canGuestQueue });
  const inventory = useQuery({ queryKey: ["inventory-items", scopeKey, "management"], queryFn: () => listInventoryItems({ propertyId: filterPropertyId }), enabled: enabled && canInventory });

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "APPROVED" | "REJECTED" }) => decideLeaveRequest(id, decision),
    onSuccess: (_d, v) => {
      toast.success(v.decision === "APPROVED" ? "Leave approved" : "Leave rejected");
      queryClient.invalidateQueries({ queryKey: ["leave-requests"] });
    },
    // e.g. 403 "You can't approve or reject your own leave request."
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not record the decision."),
  });

  const branchRow = summary.data?.byProperty[0];
  const shiftRows = shifts.data ?? [];

  const attention = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];
    const absent = shiftRows.filter((s) => s.status === "ABSENT").length;
    const late = shiftRows.filter((s) => s.status === "LATE").length;
    if (absent > 0) items.push({ key: "absent", tone: "critical", title: `${absent} staff absent today`, to: "/dashboard/staff", linkLabel: "Shifts" });
    if (late > 0) items.push({ key: "late", tone: "warning", title: `${late} staff late today`, to: "/dashboard/staff", linkLabel: "Shifts" });
    const urgent = (maintenance.data ?? []).filter((t) => (t.status === "REPORTED" || t.status === "ASSIGNED" || t.status === "IN_PROGRESS") && (t.priority === "URGENT" || t.priority === "HIGH"));
    if (urgent.length > 0) items.push({ key: "maint", tone: "critical", title: `${urgent.length} urgent / high-priority maintenance task${urgent.length === 1 ? "" : "s"} open`, to: "/dashboard/maintenance", linkLabel: "Maintenance" });
    const unassignedMaint = (maintenance.data ?? []).filter((t) => t.status === "REPORTED").length;
    if (unassignedMaint > 0) items.push({ key: "maint-unassigned", tone: "warning", title: `${unassignedMaint} maintenance report${unassignedMaint === 1 ? "" : "s"} not yet assigned`, to: "/dashboard/maintenance", linkLabel: "Assign" });
    const incidents = (security.data ?? []).filter((l) => l.type === "INCIDENT" && !l.resolvedAt).length;
    if (incidents > 0) items.push({ key: "sec", tone: "critical", title: `${incidents} unresolved security incident${incidents === 1 ? "" : "s"}`, to: "/dashboard/security", linkLabel: "Security" });
    const openRequests = (guestQueue.data ?? []).filter((r) => r.isOpen).length;
    if (openRequests > 0) items.push({ key: "guest", tone: "info", title: `${openRequests} open guest request${openRequests === 1 ? "" : "s"}`, to: "/dashboard/guest-requests", linkLabel: "Queue" });
    const low = (inventory.data ?? []).filter((i) => Number(i.parLevel) > 0 && Number(i.currentQuantity) <= Number(i.parLevel)).length;
    if (low > 0) items.push({ key: "stock", tone: "warning", title: `${low} stock item${low === 1 ? "" : "s"} at or below par level`, to: "/dashboard/inventory", linkLabel: "Inventory" });
    const overdue = (work.data ?? []).filter((a) => (a.status === "PENDING" || a.status === "IN_PROGRESS") && a.dueAt && new Date(a.dueAt) < new Date()).length;
    if (overdue > 0) items.push({ key: "work", tone: "warning", title: `${overdue} overdue work assignment${overdue === 1 ? "" : "s"}` });
    if ((branchRow?.pendingPayments ?? 0) > 0) items.push({ key: "pay", tone: "info", title: `${branchRow!.pendingPayments} card / M-Pesa payment${branchRow!.pendingPayments === 1 ? "" : "s"} pending`, detail: "Not counted as collected until settled.", to: "/dashboard/payments", linkLabel: "Master POS" });
    return items;
  }, [shiftRows, maintenance.data, security.data, guestQueue.data, inventory.data, work.data, branchRow]);

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }

  const branch = properties.find((p) => p.id === filterPropertyId) ?? (properties.length === 1 ? properties[0] : undefined);
  const activeUnits = units ?? [];
  const refresh = () => {
    for (const key of ["management-summary", "staff-shifts", "leave-requests", "work-assignments", "maintenance-tasks", "security-logs", "guest-requests", "inventory-items", "notifications", "reports", "reservations", "restaurant", "bar", "coffee-shop", "gym"]) {
      queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  return (
    <OpsShell brand="Hospitality" role={`Management · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <Gauge className="h-5 w-5 text-primary" />
            <h1 className="font-sans text-2xl font-semibold tracking-tight">Management overview</h1>
          </div>
          <p className="mt-2 text-sm text-subtle">{branch ? `${branch.name} · today across every active Business Unit.` : "Today across every active Business Unit at your branch."}</p>
        </div>
        {!needsBranch && (
          <Button variant="outline" size="sm" onClick={refresh}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
        )}
      </div>

      {needsBranch ? (
        <div className="mt-8 rounded-xl border border-dashed border-hairline bg-card p-8 text-center">
          <p className="text-sm font-medium">Select a branch to see its management overview.</p>
          <p className="mt-1 text-sm text-subtle">Use the branch switcher above, or review the whole organization on the Portfolio.</p>
          <Link to="/dashboard/owner" className="btn-primary mt-4 inline-flex">Open portfolio <ArrowRight className="h-4 w-4" /></Link>
        </div>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-1.5" aria-label="Active Business Units">
            {activeUnits.length === 0 ? (
              <span className="text-xs font-medium text-warning">No Business Unit is active at this branch.</span>
            ) : (
              activeUnits.map((u) => <span key={u.id} className="rounded-full bg-stone px-2.5 py-0.5 text-[11px] font-medium">{u.name}</span>)
            )}
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Collected today" value={summary.isLoading ? "…" : summary.isError ? "Unavailable" : moneyLabel(summary.data!.totals.today, true)} sub="Completed payments, all units" tone="primary" />
            <StatCard label="Collected · 7 days" value={summary.isLoading ? "…" : summary.isError ? "Unavailable" : moneyLabel(summary.data!.totals.last7Days, true)} sub={summary.data ? `Refunded 30 days: ${moneyLabel(summary.data.totals.refundedLast30Days, true)}` : undefined} />
            <StatCard
              label="Staff on duty"
              value={shifts.isLoading ? "…" : shifts.isError ? "–" : String(shiftRows.filter((s) => s.status === "PRESENT" || s.status === "LATE").length)}
              sub={`${shiftRows.length} scheduled · ${shiftRows.filter((s) => s.status === "ABSENT").length} absent`}
            />
            <StatCard label="Awaiting your decision" value={pendingLeave.isLoading ? "…" : String(pendingLeave.data?.length ?? 0)} sub="Leave requests" tone="dark" />
          </div>

          <div className="mt-5">
            <Panel title={`Needs attention${attention.length ? ` · ${attention.length}` : ""}`}>
              <AttentionList items={attention} emptyText="Nothing at this branch needs attention right now." />
            </Panel>
          </div>

          <OperationsExceptionsPanel propertyId={filterPropertyId} enabled={enabled} />

          <section className="mt-8" aria-labelledby="units-heading">
            <h2 id="units-heading" className="font-sans text-lg font-semibold tracking-tight">Business Units today</h2>
            {activeUnits.length === 0 ? (
              <p className="mt-2 text-sm text-subtle">Activate what this branch operates under Branches or Subscription & Business Units.</p>
            ) : (
              <div className="mt-3 grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
                {activeUnits.map((u) => (
                  <UnitOverviewCard key={u.id} unitId={u.id} propertyId={filterPropertyId} money={branchRow?.byBusinessUnit.find((r) => r.businessUnitId === u.id)} />
                ))}
              </div>
            )}
            <div className="mt-4"><CollectedBasisNote summary={summary.data} /></div>
          </section>

          <section className="mt-8 grid gap-5 xl:grid-cols-2">
            <ManagementSection
              title="Shifts today"
              query={shifts}
              isEmpty={shiftRows.length === 0}
              emptyTitle="No shifts scheduled today"
              action={<GuardedLink to="/dashboard/staff">Manage shifts <ArrowRight className="h-3 w-3" /></GuardedLink>}
            >
              <ul className="divide-y divide-hairline">
                {shiftRows.slice(0, 12).map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{s.staff?.fullName ?? "Staff member"}</div>
                      <div className="text-xs text-subtle">{s.period.toLowerCase()}{s.staff?.jobTitle ? ` · ${s.staff.jobTitle}` : ""}</div>
                    </div>
                    <Badge variant={s.status === "PRESENT" ? "success" : s.status === "ABSENT" ? "error" : s.status === "LATE" ? "warning" : "neutral"}>{s.status.toLowerCase().replace("_", " ")}</Badge>
                  </li>
                ))}
              </ul>
            </ManagementSection>

            <ManagementSection
              title="Leave awaiting a decision"
              query={pendingLeave}
              isEmpty={(pendingLeave.data ?? []).length === 0}
              emptyTitle="No pending leave requests"
              action={<GuardedLink to="/dashboard/staff-leave">All leave <ArrowRight className="h-3 w-3" /></GuardedLink>}
            >
              <ul className="divide-y divide-hairline">
                {(pendingLeave.data ?? []).map((l) => (
                  <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{l.staff?.fullName ?? "Staff member"} · {l.type.toLowerCase()}</div>
                      <div className="text-xs text-subtle">{new Date(l.startDate).toLocaleDateString()} – {new Date(l.endDate).toLocaleDateString()}{l.reason ? ` · ${l.reason}` : ""}</div>
                    </div>
                    <div className="flex gap-2">
                      <button type="button" className="btn-ghost text-xs" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, decision: "REJECTED" })}>Reject</button>
                      <button type="button" className="btn-primary text-xs" disabled={decide.isPending} onClick={() => decide.mutate({ id: l.id, decision: "APPROVED" })}>Approve</button>
                    </div>
                  </li>
                ))}
              </ul>
            </ManagementSection>
          </section>

          <section className="mt-5 grid gap-5 xl:grid-cols-2">
            <RecentNotificationsPanel />
            <Panel title="Reports">
              <ul className="divide-y divide-hairline">
                {[
                  ["/dashboard/reports", "Exports (reservations, payments, guests, revenue by department)"],
                  // Occupancy/booking analytics only mean something where rooms are sold.
                  ...(activeUnits.some((u) => u.id === "accommodation") ? [["/dashboard/analytics", "Accommodation analytics"] as [string, string]] : []),
                  ["/dashboard/payments", "Master POS — every payment at this branch"],
                  ...activeUnits.filter((u) => BUSINESS_UNIT_REPORTS[u.id]).map((u) => [BUSINESS_UNIT_REPORTS[u.id], `${businessUnitName(u.id)} sales report`] as [string, string]),
                ]
                  .filter(([to]) => canOpen(to))
                  .map(([to, label]) => (
                    <li key={to}>
                      <Link to={to} className="flex items-center justify-between px-5 py-3 text-sm hover:bg-stone/60">
                        {label} <ArrowRight className="h-3.5 w-3.5 text-subtle" />
                      </Link>
                    </li>
                  ))}
              </ul>
            </Panel>
          </section>

          <section className="mt-5 grid gap-5 xl:grid-cols-2">
            <RecentAuditPanel />
            <AccessScopeNote />
          </section>
        </>
      )}
    </OpsShell>
  );
}
