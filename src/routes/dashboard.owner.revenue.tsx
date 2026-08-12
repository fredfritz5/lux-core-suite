import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Loader2 } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { listProperties } from "@/lib/api/tenants";
import { listPayments } from "@/lib/api/payments";
import { getDashboardReport } from "@/lib/api/reports";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/dashboard/owner/revenue")({
  head: () => ({ meta: [{ title: "Revenue — Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerRevenuePage,
});

function OwnerRevenuePage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const properties = useQuery({
    queryKey: ["properties"],
    queryFn: listProperties,
    enabled: isReady,
  });
  const payments = useQuery({
    queryKey: ["payments"],
    queryFn: () => listPayments(),
    enabled: isReady,
  });
  const report = useQuery({
    queryKey: ["reports", "dashboard"],
    queryFn: () => getDashboardReport(),
    enabled: isReady,
  });

  const byProperty = useMemo(() => {
    return (properties.data ?? []).map((p) => {
      const completed = (payments.data ?? []).filter(
        (pay) => pay.status === "COMPLETED" && pay.reservation?.propertyId === p.id,
      );
      const pending = (payments.data ?? []).filter(
        (pay) => pay.status === "PENDING" && pay.reservation?.propertyId === p.id,
      ).length;
      return {
        property: p,
        collected: completed.reduce((sum, pay) => sum + Number(pay.amount), 0),
        transactions: completed.length,
        pending,
      };
    });
  }, [properties.data, payments.data]);

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const busy = properties.isLoading || payments.isLoading || report.isLoading;
  const totalCollected = byProperty.reduce((sum, r) => sum + r.collected, 0);
  const totalTransactions = byProperty.reduce((sum, r) => sum + r.transactions, 0);
  const totalPending = byProperty.reduce((sum, r) => sum + r.pending, 0);

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={[]} navRole={user!.role}>
      <div className="flex items-center gap-3">
        <BarChart3 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Revenue</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Portfolio-wide collections, computed live from every property's payments.
      </p>

      {busy ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <StatCard
              label="Total collected"
              value={currency(totalCollected, { compact: true })}
              tone="primary"
            />
            <StatCard
              label="Completed transactions"
              value={String(totalTransactions)}
              tone="dark"
            />
            <StatCard label="Pending payments" value={String(totalPending)} tone="dark" />
          </div>

          <div className="mt-8">
            <Panel title="Portfolio revenue · last 7 days">
              <div className="h-72 p-6">
                {report.data && report.data.revenueByDay.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={report.data.revenueByDay}
                      margin={{ left: -20, right: 8, top: 8, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="ownerRevGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.4} />
                          <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="var(--hairline)" vertical={false} />
                      <XAxis
                        dataKey="day"
                        stroke="var(--subtle)"
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) =>
                          new Date(v).toLocaleDateString(undefined, { weekday: "short" })
                        }
                      />
                      <YAxis
                        stroke="var(--subtle)"
                        fontSize={10}
                        tickLine={false}
                        axisLine={false}
                        tickFormatter={(v) => `${v / 1000}k`}
                      />
                      <Tooltip
                        contentStyle={{
                          background: "var(--card)",
                          border: "1px solid var(--hairline)",
                          fontSize: 12,
                        }}
                        formatter={(v: unknown) =>
                          [currency(Number(v)), "Revenue"] as [string, string]
                        }
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="var(--primary)"
                        strokeWidth={2}
                        fill="url(#ownerRevGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="grid h-full place-items-center text-sm text-subtle">
                    No completed payments in the last 7 days yet.
                  </div>
                )}
              </div>
            </Panel>
          </div>

          <div className="mt-8">
            <Panel title="Revenue by property">
              {byProperty.length === 0 ? (
                <p className="p-8 text-center text-sm text-subtle">No properties yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                        <th className="px-6 py-3">Property</th>
                        <th className="px-6 py-3 text-right">Transactions</th>
                        <th className="px-6 py-3 text-right">Pending</th>
                        <th className="px-6 py-3 text-right">Collected</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-hairline">
                      {byProperty.map((r) => (
                        <tr key={r.property.id} className="hover:bg-stone/60 transition">
                          <td className="px-6 py-3 font-medium">{r.property.name}</td>
                          <td className="px-6 py-3 text-right tabular-nums">{r.transactions}</td>
                          <td className="px-6 py-3 text-right tabular-nums">{r.pending}</td>
                          <td className="px-6 py-3 text-right font-semibold tabular-nums">
                            {currency(r.collected)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}
