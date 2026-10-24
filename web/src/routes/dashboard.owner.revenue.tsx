import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Loader2 } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { CollectedBasisNote, ManagementSection, RevenueByUnitTable, moneyLabel } from "@/components/management/ManagementKit";
import { useRequireAuth } from "@/hooks/use-auth";
import { listProperties } from "@/lib/api/tenants";
import { getDashboardReport, getManagementSummary, type ManagementSummaryUnitRow } from "@/lib/api/reports";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/owner/revenue")({
  head: () => ({ meta: [{ title: "Revenue | Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerRevenuePage,
});

// P1-A — portfolio collections on ONE labelled basis (GET
// /reports/management-summary). This page previously summed only payments
// linked to a room reservation (pay.reservation.propertyId), silently
// dropping every Restaurant, Bar, Spa, Gym... payment, while the Portfolio
// page counted them — two different "revenue" totals for the same branch.
// Both now read the same server aggregation.
function OwnerRevenuePage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  const summary = useQuery({ queryKey: ["management-summary", "portfolio"], queryFn: () => getManagementSummary(), enabled: isReady });
  // revenueByDay = completed payments per UTC day, all units — the same
  // basis as "Collected" (the ADR/RevPAR fields of this report are NOT used).
  const report = useQuery({ queryKey: ["reports", "dashboard", "owner-portfolio"], queryFn: () => getDashboardReport(), enabled: isReady });

  const unitTotals = useMemo<ManagementSummaryUnitRow[]>(() => {
    const map = new Map<string, ManagementSummaryUnitRow>();
    for (const p of summary.data?.byProperty ?? []) {
      for (const u of p.byBusinessUnit) {
        const acc = map.get(u.businessUnitId) ?? { businessUnitId: u.businessUnitId, today: { total: 0, count: 0 }, last7Days: { total: 0, count: 0 }, last30Days: { total: 0, count: 0 } };
        for (const k of ["today", "last7Days", "last30Days"] as const) acc[k] = { total: acc[k].total + u[k].total, count: acc[k].count + u[k].count };
        map.set(u.businessUnitId, acc);
      }
    }
    return [...map.values()].sort((a, b) => b.last30Days.total - a.last30Days.total);
  }, [summary.data]);

  if (isLoading || !isReady) {
    return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  }

  const totals = summary.data?.totals;
  const byProperty = (properties.data ?? []).map((p) => ({ property: p, row: summary.data?.byProperty.find((r) => r.propertyId === p.id) }));

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <BarChart3 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Revenue</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Collections across every branch and Business Unit, on one stated basis.</p>

      <div className="mt-6"><CollectedBasisNote summary={summary.data} /></div>

      {summary.isLoading ? (
        <div className="mt-12 grid h-48 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>
      ) : summary.isError || !totals ? (
        <div className="mt-8"><ManagementSection title="Revenue" query={summary}>{null}</ManagementSection></div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Collected today" value={moneyLabel(totals.today, true)} sub={`${totals.today.count} payments`} tone="primary" />
            <StatCard label="Collected · 30 days" value={moneyLabel(totals.last30Days, true)} sub={`${totals.last30Days.count} payments`} tone="dark" />
            <StatCard label="Refunded · 30 days" value={moneyLabel(totals.refundedLast30Days, true)} sub={`${totals.refundedLast30Days.count} payments (excluded above)`} />
            <StatCard label="Pending payments" value={String(totals.pendingPayments)} sub="Card / M-Pesa not yet settled" />
          </div>

          <div className="mt-6">
            <Panel title="Collected per day · last 7 days">
              <div className="h-72 p-6">
                {report.data && report.data.revenueByDay.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={report.data.revenueByDay} margin={{ left: -20, right: 8, top: 8, bottom: 0 }}>
                      <defs>
                        <linearGradient id="ownerRevGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.4} />
                          <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--hairline)" vertical={false} />
                      <XAxis dataKey="day" stroke="var(--subtle)" fontSize={10} tickLine={false} axisLine={false} tickFormatter={(v) => new Date(v).toLocaleDateString(undefined, { weekday: "short" })} />
                      <YAxis stroke="var(--subtle)" fontSize={10} tickLine={false} axisLine={false} tickFormatter={(v) => `${v / 1000}k`} />
                      <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--hairline)", fontSize: 12 }} formatter={(v: unknown) => [currency(Number(v)), "Collected"] as [string, string]} />
                      <Area type="monotone" dataKey="revenue" stroke="var(--primary)" strokeWidth={2} fill="url(#ownerRevGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : report.isError ? (
                  <div className="grid h-full place-items-center text-sm text-subtle">The daily series could not be loaded.</div>
                ) : (
                  <div className="grid h-full place-items-center text-sm text-subtle">No completed payments in the last 7 days yet.</div>
                )}
              </div>
            </Panel>
          </div>

          <div className="mt-6 grid gap-5 xl:grid-cols-2">
            <Panel title="Collected by branch">
              {byProperty.length === 0 ? (
                <p className="p-8 text-center text-sm text-subtle">No branches yet.</p>
              ) : (
                <div className="relative overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-hairline text-left text-[10px] uppercase tracking-widest text-subtle">
                        <th scope="col" className="px-5 py-3">Branch</th>
                        <th scope="col" className="px-5 py-3 text-right">Today</th>
                        <th scope="col" className="px-5 py-3 text-right">30 days</th>
                        <th scope="col" className="px-5 py-3 text-right">Pending</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {byProperty.map(({ property, row }) => (
                        <tr key={property.id}>
                          <th scope="row" className="px-5 py-3 text-left font-medium">{property.name}</th>
                          <td className="px-5 py-3 text-right tabular-nums">{moneyLabel(row?.today ?? { total: 0, count: 0 })}</td>
                          <td className="px-5 py-3 text-right font-semibold tabular-nums">{moneyLabel(row?.last30Days ?? { total: 0, count: 0 })}</td>
                          <td className="px-5 py-3 text-right tabular-nums">{row?.pendingPayments ?? 0}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
            <ManagementSection title="Collected by Business Unit" query={summary} isEmpty={unitTotals.length === 0} emptyTitle="No completed payments in the last 30 days">
              <RevenueByUnitTable rows={unitTotals} />
            </ManagementSection>
          </div>
        </>
      )}
    </OpsShell>
  );
}
