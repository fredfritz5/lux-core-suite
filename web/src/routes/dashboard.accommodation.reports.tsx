import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2, Search, TrendingUp } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { getAccommodationSalesReport } from "@/lib/api/reports";
import { currency } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadReportCsv, filterByName } from "@/lib/report-export";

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
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const [from, setFrom] = useState(daysAgoIso(7));
  const [to, setTo] = useState(todayIso());
  const [query, setQuery] = useState("");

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

  const salesByRoomType = data ? filterByName(data.salesByRoomType, query, (r) => r.name) : [];
  const salesBySource = data ? filterByName(data.salesBySource, query, (r) => SOURCE_LABEL[r.source] ?? r.source) : [];
  const paymentMethods = data ? filterByName(data.paymentMethods, query, (r) => r.method) : [];

  const exportCsv = () => {
    if (!data) return;
    downloadReportCsv(
      `accommodation-report-${from}-to-${to}.csv`,
      [
        ["From", from],
        ["To", to],
        ["Revenue collected", data.totalSales],
        ["Occupancy", `${data.occupancy}%`],
        ["ADR", data.adr],
        ["RevPAR", data.revpar],
        ["Bookings", data.bookingsCount],
        ["Earned reservations", data.earnedReservationsCount],
        ["Nights sold", data.nightsSold],
        ["Cancelled", data.cancelledCount],
        ["No-shows", data.noShowCount],
        ["Discounts given", data.totalDiscounts],
        ["Refunds", data.totalRefunds],
      ],
      [
        { title: "Revenue by room type", rows: salesByRoomType.map((r) => [r.name, r.amount]) },
        { title: "Revenue by booking source", rows: salesBySource.map((r) => [SOURCE_LABEL[r.source] ?? r.source, r.amount]) },
        { title: "Payment methods", rows: paymentMethods.map((r) => [r.method, r.amount]) },
      ],
    );
  };

  return (
    <OpsShell brand="Hospitality" role={`Accommodation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <TrendingUp className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Reports</h1>
        </div>
        {/* wraps on narrow screens: a 610px single row used to push the To date and Export CSV off-screen */}
        <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
          <div className="flex h-8 w-full items-center gap-2 border border-hairline px-3 sm:w-48">
            <Search className="h-3.5 w-3.5 text-subtle" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search…"
              className="bg-transparent outline-none text-xs flex-1"
            />
          </div>
          <div className="min-w-0 flex-1 sm:flex-none">
            <Label className="text-[11px]">From</Label>
            <Input type="date" className="mt-1 h-8 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="min-w-0 flex-1 sm:flex-none">
            <Label className="text-[11px]">To</Label>
            <Input type="date" className="mt-1 h-8 text-xs" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <button onClick={exportCsv} disabled={!data} className="btn-ghost h-8 text-xs disabled:opacity-50">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </button>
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
              {salesByRoomType.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No completed or in-progress stays in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {salesByRoomType.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Revenue by booking source">
              {salesBySource.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No completed or in-progress stays in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {salesBySource.map((row) => (
                    <div key={row.source} className="flex items-center justify-between p-3 text-sm">
                      <span>{SOURCE_LABEL[row.source] ?? row.source}</span>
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
