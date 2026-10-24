import { useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ArrowRight, Building2, CircleDollarSign, DoorOpen, Layers, Loader2, MapPin, ShieldCheck, Users } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import {
  AttentionList,
  CollectedBasisNote,
  GuardedLink,
  ManagementSection,
  RecentAuditPanel,
  RecentNotificationsPanel,
  RevenueByUnitTable,
  moneyLabel,
  type AttentionItem,
} from "@/components/management/ManagementKit";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { getMyTenant, listProperties, listRooms } from "@/lib/api/tenants";
import { getManagementSummary, type ManagementSummaryUnitRow } from "@/lib/api/reports";
import { getMySubscription } from "@/lib/api/subscriptions";
import { getMyBusinessUnits } from "@/lib/api/businessUnits";
import { listStaff } from "@/lib/api/staff";
import { listLeaveRequests } from "@/lib/api/leave";
import { listWorkAssignments } from "@/lib/api/workAssignments";
import { useNavForRole } from "@/lib/role-nav";
import { businessUnitName } from "@/lib/business-unit-names";
import { landingForBranch } from "@/lib/post-auth-routing";
import { SetupBanner } from "@/components/accommodation/SetupBanner";

gsap.registerPlugin(useGSAP);

export const Route = createFileRoute("/dashboard/owner/")({
  head: () => ({ meta: [{ title: "Owner Portfolio | Razzo Stay" }, { name: "robots", content: "noindex" }] }),
  component: OwnerPage,
});

// P1-A — the Owner's organization overview. Everything here is
// organization-wide by design (the route is only reachable with the
// server-reported portfolio capability, and the layout guarantees no
// branch header is attached). Business-Unit-neutral: room metrics appear
// only for branches where Accommodation is actually active, so a
// Restaurant-only or Spa-only organization sees no hotel widgets.
function OwnerPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const navigate = useNavigate();
  const { setSelectedPropertyId } = usePropertyContext();
  const pageRef = useRef<HTMLDivElement>(null);
  const [enterId, setEnterId] = useState<string>("");
  const [entering, setEntering] = useState(false);

  const tenant = useQuery({ queryKey: ["tenants", "me"], queryFn: getMyTenant, enabled: isReady });
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  const subscription = useQuery({ queryKey: ["my-subscription"], queryFn: getMySubscription, enabled: isReady });
  const summary = useQuery({ queryKey: ["management-summary", "portfolio"], queryFn: () => getManagementSummary(), enabled: isReady });
  const staff = useQuery({ queryKey: ["staff", "portfolio"], queryFn: () => listStaff(), enabled: isReady });
  const pendingLeave = useQuery({ queryKey: ["leave-requests", "portfolio", "PENDING"], queryFn: () => listLeaveRequests({ status: "PENDING" }), enabled: isReady });
  const workAssignments = useQuery({ queryKey: ["work-assignments", "owner-rollup"], queryFn: () => listWorkAssignments(), enabled: isReady });

  const propertyList = properties.data ?? [];
  const unitsByProperty = useQueries({
    queries: propertyList.map((p) => ({
      queryKey: ["my-business-units", p.id],
      queryFn: () => getMyBusinessUnits(p.id),
      enabled: isReady,
    })),
  });
  const unitIdsFor = (index: number) => (unitsByProperty[index]?.data ?? []).map((u) => u.id);
  const anyAccommodation = unitsByProperty.some((q) => (q.data ?? []).some((u) => u.id === "accommodation"));
  // Rooms are an Accommodation concept and are served per branch (a portfolio-wide
  // GET /rooms is refused with 403), so ask once per branch that runs Accommodation.
  const accommodationBranches = propertyList.filter((_, index) => unitIdsFor(index).includes("accommodation"));
  const roomQueries = useQueries({
    queries: accommodationBranches.map((p) => ({ queryKey: ["rooms", p.id], queryFn: () => listRooms(p.id), enabled: isReady })),
  });
  const rooms = { data: anyAccommodation ? roomQueries.flatMap((q) => q.data ?? []) : undefined };

  const rows = useMemo(
    () =>
      propertyList.map((property, index) => {
        const unitIds = unitIdsFor(index);
        const hasAccommodation = unitIds.includes("accommodation");
        const propertyRooms = hasAccommodation ? (rooms.data ?? []).filter((r) => r.propertyId === property.id) : [];
        const occupied = propertyRooms.filter((r) => r.status === "OCCUPIED").length;
        const money = summary.data?.byProperty.find((r) => r.propertyId === property.id);
        const staffHere = (staff.data ?? []).filter((s) => s.primaryPropertyId === property.id && s.employmentStatus !== "TERMINATED");
        return {
          property,
          unitIds,
          unitsLoaded: Boolean(unitsByProperty[index]?.data),
          hasAccommodation,
          rooms: propertyRooms.length,
          occupancy: propertyRooms.length > 0 ? (occupied / propertyRooms.length) * 100 : null,
          unavailableRooms: propertyRooms.filter((r) => r.status === "OUT_OF_SERVICE" || r.status === "OUT_OF_ORDER").length,
          collectedToday: money?.today ?? { total: 0, count: 0 },
          collected30: money?.last30Days ?? { total: 0, count: 0 },
          pendingPayments: money?.pendingPayments ?? 0,
          staff: staffHere.length,
          logins: staffHere.filter((s) => s.user).length,
          pendingLeave: (pendingLeave.data ?? []).filter((l) => l.propertyId === property.id).length,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [propertyList, unitsByProperty.map((q) => q.dataUpdatedAt).join(","), roomQueries.map((q) => q.dataUpdatedAt).join(","), summary.data, staff.data, pendingLeave.data],
  );

  // Portfolio-wide revenue by Business Unit, from the same server summary.
  const unitTotals = useMemo<ManagementSummaryUnitRow[]>(() => {
    const map = new Map<string, ManagementSummaryUnitRow>();
    for (const p of summary.data?.byProperty ?? []) {
      for (const u of p.byBusinessUnit) {
        const acc = map.get(u.businessUnitId) ?? { businessUnitId: u.businessUnitId, today: { total: 0, count: 0 }, last7Days: { total: 0, count: 0 }, last30Days: { total: 0, count: 0 } };
        for (const k of ["today", "last7Days", "last30Days"] as const) {
          acc[k] = { total: acc[k].total + u[k].total, count: acc[k].count + u[k].count };
        }
        map.set(u.businessUnitId, acc);
      }
    }
    return [...map.values()].sort((a, b) => b.last30Days.total - a.last30Days.total);
  }, [summary.data]);

  const sub = subscription.data ?? null;
  const activeStaff = (staff.data ?? []).filter((s) => s.employmentStatus !== "TERMINATED");
  const unassigned = activeStaff.filter((s) => !s.primaryPropertyId);

  const attention = useMemo<AttentionItem[]>(() => {
    const items: AttentionItem[] = [];
    if (sub && ["PAST_DUE", "SUSPENDED", "CANCELLED", "EXPIRED"].includes(sub.status)) {
      items.push({ key: "sub", tone: "critical", title: `Subscription is ${sub.status.toLowerCase().replace("_", " ")}`, detail: "Plan changes and billing are handled by the platform team.", to: "/dashboard/subscription", linkLabel: "Subscription" });
    }
    if (propertyList.length > 1 && unassigned.length > 0) {
      const withLogin = unassigned.filter((s) => s.user).length;
      items.push({
        key: "unassigned",
        tone: withLogin > 0 ? "critical" : "warning",
        title: `${unassigned.length} staff member${unassigned.length === 1 ? " has" : "s have"} no branch assigned`,
        detail: withLogin > 0 ? `${withLogin} of them can sign in but will be refused everywhere until a branch is assigned.` : "Assign each person to the branch they work at.",
        to: "/dashboard/owner/staff",
        linkLabel: "Assign",
      });
    }
    for (const row of rows) {
      if (row.property.status === "INACTIVE") items.push({ key: `inactive-${row.property.id}`, tone: "warning", title: `${row.property.name} is inactive`, to: "/dashboard/properties", linkLabel: "Branches" });
      if (row.unitsLoaded && row.unitIds.length === 0)
        items.push({ key: `units-${row.property.id}`, tone: "warning", title: `${row.property.name} has no active Business Unit`, detail: "Activate what this branch operates from Subscription & Business Units after entering the branch." });
      if (row.pendingLeave > 0) items.push({ key: `leave-${row.property.id}`, tone: "info", title: `${row.pendingLeave} leave request${row.pendingLeave === 1 ? "" : "s"} awaiting a decision`, detail: row.property.name });
      if (row.unavailableRooms > 0) items.push({ key: `rooms-${row.property.id}`, tone: "warning", title: `${row.unavailableRooms} room${row.unavailableRooms === 1 ? "" : "s"} out of service or out of order`, detail: row.property.name });
      if (row.pendingPayments > 0) items.push({ key: `pay-${row.property.id}`, tone: "info", title: `${row.pendingPayments} card / M-Pesa payment${row.pendingPayments === 1 ? "" : "s"} still pending`, detail: `${row.property.name} · not counted as collected until settled` });
    }
    const overdue = (workAssignments.data ?? []).filter((a) => (a.status === "PENDING" || a.status === "IN_PROGRESS") && a.dueAt && new Date(a.dueAt) < new Date()).length;
    if (overdue > 0) items.push({ key: "overdue", tone: "warning", title: `${overdue} overdue work assignment${overdue === 1 ? "" : "s"}`, to: "/dashboard/owner/staff", linkLabel: "Workforce" });
    const maxProps = sub?.plan.maxProperties ?? null;
    if (maxProps !== null && propertyList.length >= maxProps) items.push({ key: "limit", tone: "info", title: `Branch limit reached (${propertyList.length} of ${maxProps})`, detail: `Your "${sub!.plan.name}" plan allows ${maxProps} branch${maxProps === 1 ? "" : "es"}.` });
    return items;
  }, [rows, sub, propertyList.length, unassigned, workAssignments.data]);

  useGSAP(
    () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      // Keep portfolio text fully visible from the first frame. Hiding the
      // sections with autoAlpha while several portfolio queries settle made
      // the dashboard look washed out on slower connections.
      gsap.from("[data-owner-reveal]", { y: 8, duration: 0.35, stagger: 0.04, ease: "power2.out" });
    },
    { scope: pageRef, dependencies: [rows.length] },
  );

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }

  // Entering a branch = selecting it as the current property context and
  // landing on the first page this user can use there (same as the header
  // switcher and the "Enter a Branch" page). Every request afterwards is
  // scoped to that branch by the server.
  const openBranch = async (propertyId: string) => {
    setEntering(true);
    setSelectedPropertyId(propertyId);
    navigate({ to: await landingForBranch(propertyId) });
  };
  const enterTarget = enterId || rows.find((r) => r.property.status === "ACTIVE")?.property.id || rows[0]?.property.id || "";

  const entitledCount = sub ? sub.entitlements.filter((e) => !e.revokedAt).length : null;
  const activeUnitIds = new Set(rows.flatMap((r) => r.unitIds));

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <SetupBanner />
      <div ref={pageRef}>
        <section data-owner-reveal className="relative overflow-hidden rounded-xl bg-[#123D32] px-6 py-6 text-[#F7F2E8] shadow-[var(--shadow-lg)] sm:px-8 sm:py-7">
          <div className="absolute -right-16 -top-20 h-64 w-64 rounded-full border border-[#D5AA5A]/20" aria-hidden="true" />
          <div className="relative grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,22rem)] lg:items-end">
          <div className="max-w-3xl">
            <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.24em] text-[#E2C182]"><ShieldCheck className="h-4 w-4" /> Organization command center</div>
            <h1 className="mt-3 font-display text-3xl uppercase leading-none tracking-wide sm:text-4xl">{tenant.data?.name ?? "Your portfolio"}</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#DCE7E0]">
              {sub ? `${sub.plan.name} plan · ${sub.status.toLowerCase().replace("_", " ")}` : "No subscription on file (grandfathered: every Business Unit available)"}
              {" · "}Review the organization here; enter a branch to work inside its day-to-day operations.
            </p>
          </div>
          <EnterBranchControl
            branches={rows.map((r) => r.property)}
            loading={properties.isLoading}
            value={enterTarget}
            onChange={setEnterId}
            entering={entering}
            onEnter={(id) => void openBranch(id)}
          />
          </div>
        </section>

        <section data-owner-reveal aria-label="Organization totals" className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Stat icon={Building2} label="Branches" loading={properties.isLoading}
            value={`${rows.filter((r) => r.property.status === "ACTIVE").length} active / ${rows.length}`}
            detail={sub?.plan.maxProperties != null ? `Plan allows ${sub.plan.maxProperties}` : "No branch limit"} />
          <Stat icon={Layers} label="Business Units" loading={unitsByProperty.some((q) => q.isLoading)}
            value={`${activeUnitIds.size} active`}
            detail={entitledCount !== null ? `${entitledCount} in plan${sub?.plan.maxBusinessUnits != null ? ` (max ${sub.plan.maxBusinessUnits})` : ""}` : "All units available"} />
          <Stat icon={Users} label="Staff" loading={staff.isLoading} error={staff.isError}
            value={String(activeStaff.length)}
            detail={`${activeStaff.filter((s) => s.user).length} with a login · ${activeStaff.filter((s) => s.employmentStatus === "ON_LEAVE").length} on leave`} />
          <Stat icon={CircleDollarSign} label="Collected · 30 days" loading={summary.isLoading} error={summary.isError} dark
            value={summary.data ? moneyLabel(summary.data.totals.last30Days, true) : "–"}
            detail={summary.data ? `Today ${moneyLabel(summary.data.totals.today, true)} · completed payments` : undefined} />
        </section>

        <section data-owner-reveal className="mt-5">
          <Panel title={`Needs your attention${attention.length ? ` · ${attention.length}` : ""}`}>
            <AttentionList items={attention} emptyText="No organization-level issues need attention." />
          </Panel>
        </section>

        <section data-owner-reveal className="mt-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-gold-dark">Branch directory</div>
              <h2 className="mt-1 font-sans text-2xl font-semibold tracking-tight">Choose where to work</h2>
              <p className="mt-1 max-w-2xl text-sm text-subtle">Select a branch to enter its operations — front desk, sales, staff rota and its Business Units. Come back any time with the branch switcher in the header (“Portfolio overview”).</p>
            </div>
            <GuardedLink to="/dashboard/properties">Manage branches <ArrowRight className="h-3 w-3" /></GuardedLink>
          </div>
          {properties.isLoading ? (
            <div className="mt-4 grid h-40 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
          ) : rows.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-hairline bg-card p-10 text-center text-sm text-subtle">No branches have been created yet.</div>
          ) : (
            <div className="mt-4 grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
              {rows.map((row) => (
                <button key={row.property.id} type="button" onClick={() => void openBranch(row.property.id)} className="group overflow-hidden rounded-xl border border-hairline bg-card text-left shadow-[var(--shadow-sm)] transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-[var(--shadow-md)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
                  <div className="flex items-start justify-between gap-4 border-b border-hairline p-5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${row.property.status === "ACTIVE" ? "bg-success" : "bg-destructive"}`} /><span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-subtle">{row.property.status}</span></div>
                      <h3 className="mt-3 truncate font-sans text-xl font-semibold">{row.property.name}</h3>
                      <div className="mt-1 flex items-center gap-1.5 truncate text-xs text-subtle"><MapPin className="h-3.5 w-3.5 shrink-0" /> {row.property.address || "Address not added"}</div>
                    </div>
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary-soft text-primary transition-transform duration-200 group-hover:translate-x-0.5"><ArrowRight className="h-4 w-4" /></span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 px-5 pt-4">
                    {!row.unitsLoaded ? (
                      <span className="text-xs text-subtle">Loading units…</span>
                    ) : row.unitIds.length === 0 ? (
                      <span className="text-xs font-medium text-warning">No active Business Unit</span>
                    ) : (
                      row.unitIds.map((id) => <span key={id} className="rounded-full bg-stone px-2 py-0.5 text-[11px] font-medium">{businessUnitName(id)}</span>)
                    )}
                  </div>
                  <div className="grid grid-cols-3 divide-x divide-hairline px-2 py-4">
                    <BranchMetric label="Collected today" value={moneyLabel(row.collectedToday, true)} />
                    <BranchMetric label="30 days" value={moneyLabel(row.collected30, true)} />
                    {row.hasAccommodation && row.occupancy !== null ? (
                      <BranchMetric label="Occupancy" value={`${row.occupancy.toFixed(0)}%`} />
                    ) : (
                      <BranchMetric label="Staff" value={String(row.staff)} />
                    )}
                  </div>
                  <div className="flex items-center justify-between bg-stone/45 px-5 py-3 text-xs">
                    <span className="text-subtle">{row.staff} staff · {row.logins} with login{row.pendingLeave > 0 ? ` · ${row.pendingLeave} leave pending` : ""}</span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 font-semibold text-primary-foreground"><DoorOpen className="h-3.5 w-3.5" aria-hidden="true" /> Enter branch</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section data-owner-reveal className="mt-8 grid gap-5 xl:grid-cols-[1.4fr_1fr]">
          <ManagementSection
            title="Collected by Business Unit"
            query={summary}
            isEmpty={unitTotals.length === 0}
            emptyTitle="No completed payments in the last 30 days"
            action={<GuardedLink to="/dashboard/owner/revenue">Revenue <ArrowRight className="h-3 w-3" /></GuardedLink>}
          >
            <RevenueByUnitTable rows={unitTotals} />
          </ManagementSection>
          <CollectedBasisNote summary={summary.data} />
        </section>

        <section data-owner-reveal className="mt-5 grid gap-5 xl:grid-cols-2">
          <RecentNotificationsPanel />
          <RecentAuditPanel />
        </section>
      </div>
    </OpsShell>
  );
}

function Stat({ icon: Icon, label, value, detail, loading, error, dark = false }: { icon: typeof Building2; label: string; value: string; detail?: string; loading?: boolean; error?: boolean; dark?: boolean }) {
  return (
    <div className={`rounded-xl border p-5 shadow-[var(--shadow-sm)] ${dark ? "border-[#123D32] bg-[#123D32] text-white" : "border-hairline bg-card"}`}>
      <div className="flex items-center justify-between gap-3"><div className={`text-[10px] font-semibold uppercase tracking-[0.18em] ${dark ? "text-[#DCE7E0]" : "text-subtle"}`}>{label}</div><Icon className={`h-4 w-4 ${dark ? "text-[#E2C182]" : "text-primary"}`} aria-hidden="true" /></div>
      <div className="mt-4 font-sans text-2xl font-semibold tracking-tight sm:text-3xl">{loading ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" /> : error ? "Unavailable" : value}</div>
      {detail && !loading && !error && <div className={`mt-1 text-xs ${dark ? "text-[#DCE7E0]" : "text-subtle"}`}>{detail}</div>}
    </div>
  );
}

function BranchMetric({ label, value }: { label: string; value: string }) {
  return <div className="px-3 text-center"><div className="text-[10px] uppercase tracking-[0.14em] text-subtle">{label}</div><div className="mt-1 truncate text-sm font-semibold tabular-nums">{value}</div></div>;
}

// The primary way to start working inside one branch, placed in the
// Portfolio's first screen (not only on the branch pages further down).
function EnterBranchControl({
  branches,
  loading,
  value,
  onChange,
  entering,
  onEnter,
}: {
  branches: { id: string; name: string; status: string }[];
  loading: boolean;
  value: string;
  onChange: (id: string) => void;
  entering: boolean;
  onEnter: (id: string) => void;
}) {
  return (
    <div className="rounded-lg border border-white/15 bg-white/[0.06] p-4">
      <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[#E2C182]">
        <DoorOpen className="h-4 w-4" aria-hidden="true" /> Enter a branch
      </div>
      <p className="mt-1.5 text-xs leading-5 text-[#DCE7E0]">Switch into one branch's day-to-day operations. Every page then shows only that branch.</p>
      {loading ? (
        <Loader2 className="mt-3 h-4 w-4 animate-spin text-[#E2C182]" aria-label="Loading branches" />
      ) : branches.length === 0 ? (
        <p className="mt-3 text-xs text-[#F7F2E8]">No branches yet. Use “Manage branches” below to create the first one.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          {branches.length > 1 && (
            <Select value={value} onValueChange={onChange}>
              <SelectTrigger aria-label="Branch to enter" className="border-white/25 bg-white/10 text-[#F7F2E8] sm:flex-1">
                <SelectValue placeholder="Choose a branch" />
              </SelectTrigger>
              <SelectContent>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>{b.name}{b.status === "ACTIVE" ? "" : " (inactive)"}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <button
            type="button"
            disabled={!value || entering}
            onClick={() => onEnter(value)}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#D5AA5A] px-4 text-sm font-semibold text-[#123D32] transition-colors hover:bg-[#E2C182] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F7F2E8] focus-visible:ring-offset-2 focus-visible:ring-offset-[#123D32] disabled:opacity-60"
          >
            {entering ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <ArrowRight className="h-4 w-4" aria-hidden="true" />}
            {branches.length === 1 ? `Enter ${branches[0].name}` : "Enter branch"}
          </button>
        </div>
      )}
    </div>
  );
}
