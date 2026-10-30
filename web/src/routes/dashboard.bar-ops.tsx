import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Gauge, Loader2, WifiOff } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { GuardedLink } from "@/components/management/ManagementKit";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { getBarOperations } from "@/lib/api/barOps";
import { currency } from "@/lib/format";

// P5-05 - the Bar Manager's operations view: what is happening at THIS bar right now, for THIS branch only. Every figure is a count or
// sum of real records from GET /bar/operations. A block the viewer's keys do not open is absent, never shown as zero. "Waiting long" is the
// oldest open tabs with their age - the manager judges what is too long; no threshold is invented. Room-charge postings are receivables and
// are not counted as collected money. Stock is the branch's food-and-beverage stock (shared with the Restaurant), not a separate Bar ledger.
export const Route = createFileRoute("/dashboard/bar-ops")({
  head: () => ({ meta: [{ title: "Bar Operations" }, { name: "robots", content: "noindex" }] }),
  component: () => <BarOpsPage />,
});

const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");

function Row({ label, value, warn }: { label: string; value: number | string; warn?: boolean }) {
  return <li className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span>{label}</span><span className={`font-semibold tabular-nums ${warn && Number(value) > 0 ? "text-destructive" : ""}`}>{value}</span></li>;
}

function BarOpsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const q = useQuery({ queryKey: ["bar-ops"], queryFn: getBarOperations, enabled: isReady, refetchInterval: 30_000, refetchIntervalInBackground: false });
  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  const d = q.data;
  return (
    <OpsShell brand="Hospitality" role={`Bar · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3"><Gauge className="h-5 w-5 text-primary" /><h1 className="font-sans text-2xl font-semibold tracking-tight">Bar Operations</h1></div>
      {d && <p className="mt-1 text-xs text-subtle">{d.today.date} · {d.today.basis}</p>}
      {(q.isError || q.fetchStatus === "paused") && d && <p role="alert" className="mt-3 flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900" data-testid="stale-banner"><WifiOff className="h-4 w-4" />Cannot reach the server. These figures may be out of date.</p>}
      {q.isLoading ? <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
        : q.isError && !d ? <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="ops-error">{errText(q.error)} <button className="underline" onClick={() => q.refetch()}>Try again</button></p>
        : d && (
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="ops-panels">
            <Panel title="Tabs right now" action={<GuardedLink to="/dashboard/bar-display">Queue</GuardedLink>}>
              <ul className="divide-y divide-hairline" data-testid="ops-orders">
                <Row label="Open tabs (not yet paid)" value={d.service.openTabs} />
                <Row label="Waiting for the bar" value={d.service.waitingForPreparation} />
                <Row label="Being made" value={d.service.preparing} />
                <Row label="Served, waiting to be paid" value={d.service.servedAwaitingPayment} />
                <Row label="On hold" value={d.service.onHold} />
              </ul>
            </Panel>
            <Panel title="Oldest open tabs">
              {d.service.longestWaiting.length === 0 ? <p className="p-4 text-sm text-subtle" data-testid="ops-nowait">No drinks are waiting.</p> : (
                <ul className="divide-y divide-hairline" data-testid="ops-longest">
                  {d.service.longestWaiting.map((o) => <li key={o.id} className="flex justify-between gap-2 px-4 py-2 text-sm"><span>#{o.ref} · {o.place} · {o.status.toLowerCase()}{o.server ? ` · ${o.server}` : ""}</span><b className="tabular-nums">{o.ageMinutes} min</b></li>)}
                </ul>
              )}
            </Panel>
            <Panel title="Money today" action={<GuardedLink to="/dashboard/reports">Reports</GuardedLink>}>
              <ul className="divide-y divide-hairline" data-testid="ops-money">
                <Row label="Collected" value={currency(d.today_sales.collected)} />
                <Row label="Payments taken" value={d.today_sales.payments} />
                <Row label="Waiting for confirmation" value={d.today_sales.pendingPayments} />
              </ul>
              <p className="px-4 pb-3 text-xs text-subtle">{d.today_sales.basis}</p>
            </Panel>
            {d.stock && (
              <Panel title="Stock" action={<GuardedLink to="/dashboard/inventory">Open stock</GuardedLink>}>
                <ul className="divide-y divide-hairline" data-testid="ops-stock">
                  <Row label="Items tracked" value={d.stock.trackedItems} />
                  <Row label="At or below par level" value={d.stock.atOrBelowPar} warn />
                </ul>
                {d.stock.examples.length > 0 && <p className="px-4 pb-1 text-xs">{d.stock.examples.join(", ")}</p>}
                <p className="px-4 pb-3 text-xs text-subtle">{d.stock.basis}</p>
              </Panel>
            )}
            {(d.cashiers || d.approvals) && (
              <Panel title="Cashiers and approvals" action={<GuardedLink to="/dashboard/approvals">Approvals</GuardedLink>}>
                <ul className="divide-y divide-hairline" data-testid="ops-cashiers">
                  {d.cashiers && <Row label="Cashier sessions open now" value={d.cashiers.openSessions} />}
                  {d.cashiers && <Row label="Cashier differences to review" value={d.cashiers.discrepanciesToReview} warn />}
                  {d.approvals && <Row label="Requests waiting for your decision" value={d.approvals.waitingForYou} warn />}
                </ul>
              </Panel>
            )}
            <Panel title="Staff and controls">
              <ul className="grid gap-2 p-4 text-sm">
                <li data-testid="ops-staff">Staff clocked in at the bar: <b>{d.staffOnDuty}</b></li>
                <li><GuardedLink to="/dashboard/bar/drinks">Drinks list</GuardedLink></li>
                <li><GuardedLink to="/dashboard/bar/seating">Tables and seats</GuardedLink></li>
                <li><GuardedLink to="/dashboard/cashier">Cashier sessions</GuardedLink></li>
                <li><GuardedLink to="/dashboard/staff">Staff and shifts</GuardedLink></li>
              </ul>
            </Panel>
          </div>
        )}
    </OpsShell>
  );
}
