import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2, Search, TrendingUp } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { getGymSalesReport } from "@/lib/api/reports";
import { currency } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadReportCsv, filterByName } from "@/lib/report-export";

// EPIC 1 gap-closure — Gym & Fitness' first dedicated Reports page. Four
// distinct transaction types (membership/class/PT/retail), same
// multi-transaction-type shape as Spa's report.

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const Route = createFileRoute("/dashboard/gym/reports")({
  head: () => ({ meta: [{ title: "Reports | Gym" }, { name: "robots", content: "noindex" }] }),
  component: GymReportsPage,
});

function GymReportsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const [from, setFrom] = useState(daysAgoIso(7));
  const [to, setTo] = useState(todayIso());
  const [query, setQuery] = useState("");

  const report = useQuery({
    queryKey: ["gym-sales-report", from, to],
    queryFn: () => getGymSalesReport({ from, to: `${to}T23:59:59` }),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const data = report.data;

  const salesByPlan = data ? filterByName(data.salesByPlan, query, (r) => r.name) : [];
  const salesByTrainer = data ? filterByName(data.salesByTrainer, query, (r) => r.name) : [];
  const salesByProduct = data ? filterByName(data.salesByProduct, query, (r) => r.name) : [];
  const paymentMethods = data ? filterByName(data.paymentMethods, query, (r) => r.method) : [];

  const exportCsv = () => {
    if (!data) return;
    downloadReportCsv(
      `gym-report-${from}-to-${to}.csv`,
      [
        ["From", from],
        ["To", to],
        ["Total sales", data.totalSales],
        ["Active members", data.activeMembers],
        ["Pending members", data.pendingMembers],
        ["New members", data.newMembersCount],
        ["Refunds", data.totalRefunds],
        ["PT sessions paid", data.paidPtAppointmentsCount],
        ["Retail sales", data.retailSalesCount],
        ["Class bookings", data.classBookingsCount],
        ["Classes attended", data.classAttendedCount],
      ],
      [
        { title: "Sales by plan", rows: salesByPlan.map((r) => [r.name, r.amount, r.count]) },
        { title: "Sales by trainer (PT)", rows: salesByTrainer.map((r) => [r.name, r.amount]) },
        { title: "Retail product sales", rows: salesByProduct.map((r) => [r.name, r.amount, r.quantity]) },
        { title: "Payment methods", rows: paymentMethods.map((r) => [r.method, r.amount]) },
      ],
    );
  };

  return (
    <OpsShell brand="Hospitality" role={`Gym · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <TrendingUp className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Reports</h1>
        </div>
        <div className="flex items-end gap-3">
          <div className="flex items-center gap-2 border border-hairline px-3 h-8 w-48">
            <Search className="h-3.5 w-3.5 text-subtle" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search…"
              className="bg-transparent outline-none text-xs flex-1"
            />
          </div>
          <div>
            <Label className="text-[11px]">From</Label>
            <Input type="date" className="mt-1 h-8 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <Label className="text-[11px]">To</Label>
            <Input type="date" className="mt-1 h-8 text-xs" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <button onClick={exportCsv} disabled={!data} className="btn-ghost h-8 text-xs disabled:opacity-50">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Membership, class, PT, and retail revenue for the selected range.</p>

      {report.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <StatCard label="Total sales" value={currency(data.totalSales)} tone="primary" />
            <StatCard label="Active members" value={String(data.activeMembers)} sub={`${data.pendingMembers} pending`} tone="dark" />
            <StatCard label="New members" value={String(data.newMembersCount)} tone="dark" />
            <StatCard label="Refunds" value={currency(data.totalRefunds)} tone="dark" />
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-4">
            <StatCard label="PT sessions paid" value={String(data.paidPtAppointmentsCount)} tone="dark" />
            <StatCard label="Retail sales" value={String(data.retailSalesCount)} tone="dark" />
            <StatCard label="Class bookings" value={String(data.classBookingsCount)} tone="dark" />
            <StatCard label="Classes attended" value={String(data.classAttendedCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Sales by plan">
              {salesByPlan.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No active memberships in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {salesByPlan.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>
                        {row.name} <span className="text-[11px] text-subtle">({row.count} sold)</span>
                      </span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Sales by trainer (PT)">
              {salesByTrainer.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No paid PT sessions in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {salesByTrainer.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Retail product sales">
              {salesByProduct.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No retail sales in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {salesByProduct.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>
                        {row.name} <span className="text-[11px] text-subtle">({row.quantity} units)</span>
                      </span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Payment methods">
              {paymentMethods.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No completed payments in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {paymentMethods.map((row) => (
                    <div key={row.method} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.method}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
