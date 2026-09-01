import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, TrendingUp } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { getRestaurantSalesReport } from "@/lib/api/reports";
import { currency } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// EPIC 1 gap-closure — Restaurant's first dedicated Reports page. Every
// existing "reporting" for Restaurant before this was the Overview
// dashboard's fixed "today" widgets — this adds a real caller-chosen
// date range and the breakdowns the brief calls for (sales by category/
// item/table, payment methods, discounts, voids, cancellations).

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const Route = createFileRoute("/dashboard/restaurant/reports")({
  head: () => ({ meta: [{ title: "Reports | Restaurant" }, { name: "robots", content: "noindex" }] }),
  component: ReportsPage,
});

function ReportsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const [from, setFrom] = useState(daysAgoIso(7));
  const [to, setTo] = useState(todayIso());

  const report = useQuery({
    queryKey: ["restaurant-sales-report", from, to],
    queryFn: () => getRestaurantSalesReport({ from, to: `${to}T23:59:59` }),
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

  return (
    <OpsShell brand="Hospitality" role={`Restaurant · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <TrendingUp className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Reports</h1>
        </div>
        <div className="flex items-end gap-3">
          <div>
            <Label className="text-[11px]">From</Label>
            <Input type="date" className="mt-1 h-8 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <Label className="text-[11px]">To</Label>
            <Input type="date" className="mt-1 h-8 text-xs" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Sales, top items, categories, tables, and payment methods for the selected range.</p>

      {report.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <StatCard label="Total sales" value={currency(data.totalSales)} tone="primary" />
            <StatCard label="Orders" value={String(data.activeOrdersCount)} sub={`${data.ordersCount} total, ${data.cancelledCount} cancelled`} tone="dark" />
            <StatCard label="Average order value" value={currency(data.averageOrderValue)} tone="dark" />
            <StatCard label="Discounts given" value={currency(data.totalDiscounts)} tone="dark" />
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            <StatCard label="Refunds" value={currency(data.totalRefunds)} tone="dark" />
            <StatCard label="Voided orders" value={String(data.voidedCount)} tone="dark" />
            <StatCard label="Voided lines" value={String(data.voidedLineCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Top items">
              {data.topItems.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No sales in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.topItems.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Sales by category">
              {data.salesByCategory.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No sales in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.salesByCategory.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Sales by table">
              {data.salesByTable.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No dine-in sales in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.salesByTable.map((row) => (
                    <div key={row.label} className="flex items-center justify-between p-3 text-sm">
                      <span>
                        {row.label} <span className="text-[11px] text-subtle">({row.orders} order{row.orders === 1 ? "" : "s"})</span>
                      </span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Payment methods">
              {data.paymentMethods.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No completed payments in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.paymentMethods.map((row) => (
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
