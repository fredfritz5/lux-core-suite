import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Gauge, Loader2, WifiOff } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { GuardedLink } from "@/components/management/ManagementKit";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { getRestaurantOperations } from "@/lib/api/restaurantOps";
import { currency } from "@/lib/format";

// P4-05 - the Restaurant Manager's operations view: what is happening in THIS restaurant right now, for THIS branch only.
// Every figure is a count or sum of real records from GET /restaurant/operations. A block the viewer's keys do not open is absent,
// never shown as zero. "Waiting long" is just the oldest open orders with their age - the manager judges what is too long; no
// threshold is invented here. Room-charge postings are receivables and are not counted as collected money.
export const Route = createFileRoute("/dashboard/restaurant-ops")({
  head: () => ({ meta: [{ title: "Restaurant Operations" }, { name: "robots", content: "noindex" }] }),
  component: () => <RestaurantOpsPage />,
});

const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");
const TABLE_LABEL: Record<string, string> = { AVAILABLE: "Free", OCCUPIED: "Seated", RESERVED: "Reserved", CLEANING: "Being cleaned", OUT_OF_SERVICE: "Out of service" };

function Row({ label, value, warn }: { label: string; value: number | string; warn?: boolean }) {
  return <li className="flex items-center justify-between gap-3 px-4 py-2 text-sm"><span>{label}</span><span className={`font-semibold tabular-nums ${warn && Number(value) > 0 ? "text-destructive" : ""}`}>{value}</span></li>;
}

function RestaurantOpsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const q = useQuery({ queryKey: ["restaurant-ops"], queryFn: getRestaurantOperations, enabled: isReady, refetchInterval: 30_000, refetchIntervalInBackground: false });

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  const d = q.data;
  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3"><Gauge className="h-5 w-5 text-primary" /><h1 className="font-sans text-2xl font-semibold tracking-tight">Restaurant Operations</h1></div>
      {d && <p className="mt-1 text-xs text-subtle">{d.today.date} · {d.today.basis}</p>}
      {(q.isError || q.fetchStatus === "paused") && d && <p role="alert" className="mt-3 flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900" data-testid="stale-banner"><WifiOff className="h-4 w-4" />Cannot reach the server. These figures may be out of date.</p>}
      {q.isLoading ? <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
        : q.isError && !d ? <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="ops-error">{errText(q.error)} <button className="underline" onClick={() => q.refetch()}>Try again</button></p>
        : d && (
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="ops-panels">
            <Panel title="Orders right now" action={<GuardedLink to="/dashboard/kds">Kitchen</GuardedLink>}>
              <ul className="divide-y divide-hairline" data-testid="ops-orders">
                <Row label="Open orders" value={d.service.openOrders} />
                <Row label="Waiting for the kitchen" value={d.service.pending} />
                <Row label="Being prepared" value={d.service.preparing} />
                <Row label="Ready, not yet served" value={d.service.ready} warn />
                <Row label="Served, waiting to be paid" value={d.service.servedAwaitingPayment} />
                <Row label="On hold" value={d.service.onHold} />
              </ul>
            </Panel>
            <Panel title="Oldest open orders" action={<GuardedLink to="/dashboard/floor">Floor</GuardedLink>}>
              {d.service.longestWaiting.length === 0 ? <p className="p-4 text-sm text-subtle" data-testid="ops-nowait">No orders are waiting.</p> : (
                <ul className="divide-y divide-hairline" data-testid="ops-longest">
                  {d.service.longestWaiting.map((o) => <li key={o.id} className="flex justify-between gap-2 px-4 py-2 text-sm"><span>#{o.ref} · {o.table ? `Table ${o.table}` : "No table"} · {o.status.toLowerCase()}{o.server ? ` · ${o.server}` : ""}</span><b className="tabular-nums">{o.ageMinutes} min</b></li>)}
                </ul>
              )}
            </Panel>
            <Panel title="Tables" action={<GuardedLink to="/dashboard/floor">Open floor</GuardedLink>}>
              <ul className="divide-y divide-hairline" data-testid="ops-tables">
                {Object.keys(TABLE_LABEL).map((s) => <Row key={s} label={TABLE_LABEL[s]} value={d.service.tables[s] ?? 0} />)}
              </ul>
            </Panel>
            <Panel title="Money today" action={<GuardedLink to="/dashboard/reports">Reports</GuardedLink>}>
              <ul className="divide-y divide-hairline" data-testid="ops-money">
                <Row label="Collected" value={currency(d.today_sales.collected)} />
                <Row label="Payments taken" value={d.today_sales.payments} />
                <Row label="Waiting for confirmation" value={d.today_sales.pendingPayments} />
              </ul>
              <p className="px-4 pb-3 text-xs text-subtle">{d.today_sales.basis}</p>
            </Panel>
            {(d.cashiers || d.approvals) && (
              <Panel title="Cashiers and approvals" action={<GuardedLink to="/dashboard/approvals">Approvals</GuardedLink>}>
                <ul className="divide-y divide-hairline" data-testid="ops-cashiers">
                  {d.cashiers && <Row label="Cashier sessions open now" value={d.cashiers.openSessions} />}
                  {d.cashiers && <Row label="Cashier differences to review" value={d.cashiers.discrepanciesToReview} warn />}
                  {d.approvals && <Row label="Requests waiting for your decision" value={d.approvals.waitingForYou} warn />}
                </ul>
              </Panel>
            )}
            <Panel title="Manage">
              <ul className="grid gap-2 p-4 text-sm">
                <li><GuardedLink to="/dashboard/restaurant/menu">Menu</GuardedLink></li>
                <li><GuardedLink to="/dashboard/restaurant/tables">Tables set-up</GuardedLink></li>
                <li><GuardedLink to="/dashboard/restaurant/reservations">Reservations</GuardedLink></li>
                <li><GuardedLink to="/dashboard/inventory">Stock</GuardedLink></li>
                <li><GuardedLink to="/dashboard/cashier">Cashier sessions</GuardedLink></li>
                <li><GuardedLink to="/dashboard/staff">Staff and shifts</GuardedLink></li>
              </ul>
            </Panel>
          </div>
        )}
    </OpsShell>
  );
}
