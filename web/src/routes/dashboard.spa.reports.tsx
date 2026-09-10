import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2, Search, TrendingUp } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { getSpaSalesReport } from "@/lib/api/reports";
import { currency } from "@/lib/format";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { downloadReportCsv, filterByName } from "@/lib/report-export";

// EPIC 1 gap-closure — Spa's first dedicated Reports page, mirroring
// dashboard.bar.reports.tsx's structure but with Spa's own breakdowns
// (treatment/therapist/package/product instead of item/category/table).

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export const Route = createFileRoute("/dashboard/spa/reports")({
  head: () => ({ meta: [{ title: "Reports | Spa" }, { name: "robots", content: "noindex" }] }),
  component: SpaReportsPage,
});

function SpaReportsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const [from, setFrom] = useState(daysAgoIso(7));
  const [to, setTo] = useState(todayIso());
  const [query, setQuery] = useState("");

  const report = useQuery({
    queryKey: ["spa-sales-report", from, to],
    queryFn: () => getSpaSalesReport({ from, to: `${to}T23:59:59` }),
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

  const salesByTreatment = data ? filterByName(data.salesByTreatment, query, (r) => r.name) : [];
  const salesByTherapist = data ? filterByName(data.salesByTherapist, query, (r) => r.name) : [];
  const salesByPackage = data ? filterByName(data.salesByPackage, query, (r) => r.name) : [];
  const salesByProduct = data ? filterByName(data.salesByProduct, query, (r) => r.name) : [];
  const paymentMethods = data ? filterByName(data.paymentMethods, query, (r) => r.method) : [];

  const exportCsv = () => {
    if (!data) return;
    downloadReportCsv(
      `spa-report-${from}-to-${to}.csv`,
      [
        ["From", from],
        ["To", to],
        ["Total sales", data.totalSales],
        ["Appointments (paid / total)", `${data.paidAppointmentsCount} / ${data.appointmentsCount}`],
        ["Average appointment value", data.averageAppointmentValue],
        ["Refunds", data.totalRefunds],
        ["Packages sold", data.packagesSoldCount],
        ["Retail sales", data.retailSalesCount],
        ["No-shows", data.noShowCount],
        ["Voided", data.voidedCount],
        ["Cancelled", data.cancelledCount],
      ],
      [
        { title: "Sales by treatment", rows: salesByTreatment.map((r) => [r.name, r.amount]) },
        { title: "Sales by therapist", rows: salesByTherapist.map((r) => [r.name, r.amount]) },
        { title: "Package sales", rows: salesByPackage.map((r) => [r.name, r.amount, r.count]) },
        { title: "Retail product sales", rows: salesByProduct.map((r) => [r.name, r.amount, r.quantity]) },
        { title: "Payment methods", rows: paymentMethods.map((r) => [r.method, r.amount]) },
      ],
    );
  };

  return (
    <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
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
      <p className="mt-2 text-sm text-subtle">Appointments, package sales, retail sales, and payment methods for the selected range.</p>

      {report.isLoading || !data ? (
        <div className="mt-16 grid h-48 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <StatCard label="Total sales" value={currency(data.totalSales)} tone="primary" />
            <StatCard label="Paid appointments" value={String(data.paidAppointmentsCount)} sub={`${data.appointmentsCount} total`} tone="dark" />
            <StatCard label="Average appointment value" value={currency(data.averageAppointmentValue)} tone="dark" />
            <StatCard label="Refunds" value={currency(data.totalRefunds)} tone="dark" />
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-4">
            <StatCard label="Packages sold" value={String(data.packagesSoldCount)} tone="dark" />
            <StatCard label="Retail sales" value={String(data.retailSalesCount)} tone="dark" />
            <StatCard label="No-shows" value={String(data.noShowCount)} tone="dark" />
            <StatCard label="Voided" value={String(data.voidedCount)} tone="dark" />
          </div>

          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            <Panel title="Sales by treatment">
              {salesByTreatment.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No paid appointments in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {salesByTreatment.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Sales by therapist">
              {salesByTherapist.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No paid appointments in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {salesByTherapist.map((row) => (
                    <div key={row.name} className="flex items-center justify-between p-3 text-sm">
                      <span>{row.name}</span>
                      <span className="font-medium tabular-nums">{currency(row.amount)}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>

            <Panel title="Package sales">
              {salesByPackage.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No packages sold in this range.</p>
              ) : (
                <div className="divide-y divide-hairline">
                  {salesByPackage.map((row) => (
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
