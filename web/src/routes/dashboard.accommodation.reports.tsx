import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, TrendingUp } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { getAccommodationSalesReport } from "@/lib/api/reports";
import { currency } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// EPIC1 gap-closure (user feedback, 2026-08-30) — Accommodation's first
// dedicated Reports page with a caller-chosen date range, same pattern
// as Restaurant/Bar/Coffee Shop/Spa/etc's own Reports pages. The
// occupancy/ADR/RevPAR "today" widgets on the Dashboard/Overview page
// stay as they are — this is the range-based counterpart.

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const SOURCE_LABEL: Record<string, string> = {
  DIRECT: "Direct",
  WALK_IN: "Walk-in",
  EXTERNAL_CHANNEL: "OTA channel",
};

export const Route = createFileRoute("/dashboard/accommodation/reports")({
  head: () => ({ meta: [{ title: "Reports | Accommodation" }, { name: "robots", content: "noindex" }] }),
  component: ReportsPage,
});

function ReportsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const [from, setFrom] = useState(daysAgoIso(7));
  const [to, setTo] = useState(todayIso());

  const report = useQuery({
    queryKey: ["accommodation-sales-report", from, to],
    queryFn: () => getAccommodationSalesReport({ from, to: `${to}T23:59:59` }),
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
    <OpsShell brand="Hospitality" role={`Accommodation · ${user!.email}`} items={navItems} propertySwitcher>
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
      <p className="mt-2 text-sm text-subtle">Occupancy, revenue, room types, and booking sources for the selected range.</p>

      {report.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <StatCard label="Revenue collected" value={currency(data.totalSales)} tone="primary" />
            <StatCard label="Occupancy" value={`${data.occupancy}%`} tone="dark" />
            <StatCard label="ADR" value={currency(data.adr)} tone="dark" />
            <StatCard label="RevPAR" value={currency(data.revpar)} tone="dark" />
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-4">
            <StatCard label="Bookings" value={String(data.bookingsCount)} sub={`${data.earnedReservationsCount} earned`} tone="dark" />
            <StatCard label="Nights sold" value={String(data.nightsSold)} tone="dark" />
            <StatCard label="Cancelled" value={String(data.cancelledCount)} tone="dark" />
            <StatCard label="No-shows" value={String(data.noShowCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Revenue by room type">
              {data.salesByRoomType.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No completed or in-progress stays in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.salesByRoomType.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Revenue by booking source">
              {data.salesBySource.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No completed or in-progress stays in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {data.salesBySource.map((row) => (
                    <div key={row.source} className="flex items-center justify-between p-3 text-sm">
                      <span>{SOURCE_LABEL[row.source] ?? row.source}</span>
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

            <Panel title="Discounts & refunds">
              <div className="divide-y divide-hairline">
                <div className="flex items-center justify-between p-3 text-sm">
                  <span>Discounts given</span>
                  <span className="font-medium tabular-nums">{currency(data.totalDiscounts)}</span>
                </div>
                <div className="flex items-center justify-between p-3 text-sm">
                  <span>Refunds</span>
                  <span className="font-medium tabular-nums">{currency(data.totalRefunds)}</span>
                </div>
              </div>
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
