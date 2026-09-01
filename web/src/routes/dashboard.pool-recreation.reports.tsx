import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, TrendingUp } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { getPoolRecreationSalesReport } from "@/lib/api/reports";
import { currency } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// EPIC 1 gap-closure — Pool & Recreation's first dedicated Reports page.
// Cart-shaped, mirrors Bar/Coffee Shop's report structure with
// resource-type breakdowns instead of by-table.

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const Route = createFileRoute("/dashboard/pool-recreation/reports")({
  head: () => ({ meta: [{ title: "Reports | Pool & Recreation" }, { name: "robots", content: "noindex" }] }),
  component: PoolReportsPage,
});

function PoolReportsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const [from, setFrom] = useState(daysAgoIso(7));
  const [to, setTo] = useState(todayIso());

  const report = useQuery({
    queryKey: ["pool-recreation-sales-report", from, to],
    queryFn: () => getPoolRecreationSalesReport({ from, to: `${to}T23:59:59` }),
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
    <OpsShell brand="Hospitality" role={`Pool & Recreation · ${user!.email}`} items={navItems} propertySwitcher>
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
      <p className="mt-2 text-sm text-subtle">Sales by activity, cabana, and equipment for the selected range.</p>

      {report.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <StatCard label="Total sales" value={currency(data.totalSales)} tone="primary" />
            <StatCard label="Bookings" value={String(data.activeBookingsCount)} sub={`${data.bookingsCount} total, ${data.cancelledCount} cancelled`} tone="dark" />
            <StatCard label="Average booking value" value={currency(data.averageBookingValue)} tone="dark" />
            <StatCard label="Refunds" value={currency(data.totalRefunds)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Sales by activity">
              {data.salesByActivity.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No activity sales in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.salesByActivity.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Sales by cabana">
              {data.salesByCabana.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No cabana sales in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.salesByCabana.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Sales by equipment">
              {data.salesByEquipment.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No equipment sales in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.salesByEquipment.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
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
