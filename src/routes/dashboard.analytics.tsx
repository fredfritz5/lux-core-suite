import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Loader2 } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import { getDashboardReport } from "@/lib/api/reports";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import type { DashboardReport } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/analytics")({
  head: () => ({ meta: [{ title: "Analytics — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <AnalyticsPage />
    </PropertyProvider>
  ),
});

const SOURCE_COLORS: Record<string, string> = {
  DIRECT: "var(--primary)",
  WALK_IN: "var(--ink)",
  EXTERNAL_CHANNEL: "var(--subtle)",
};

const SOURCE_LABELS: Record<string, string> = {
  DIRECT: "Direct",
  WALK_IN: "Walk-in",
  EXTERNAL_CHANNEL: "External channel",
};

function AnalyticsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const { filterPropertyId } = usePropertyContext();

  const report = useQuery({
    queryKey: ["reports", "dashboard", filterPropertyId],
    queryFn: () => getDashboardReport(filterPropertyId),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <BarChart3 className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Analytics</h1>
        </div>
        <PropertySwitcher />
      </div>
      <p className="mt-2 text-sm text-subtle">
        Occupancy, rate and channel mix — computed live from your reservations and payments.
      </p>

      {report.isLoading || !report.data ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <AnalyticsBody data={report.data} />
      )}
    </OpsShell>
  );
}

function AnalyticsBody({ data }: { data: DashboardReport }) {
  const {
    occupancy,
    adr,
    revpar,
    revenueToday,
    revenueByDay,
    bookingSources,
    cancellationAnalysis,
    staffProductivity,
  } = data;
  const totalBookings = bookingSources.reduce((sum, s) => sum + s.count, 0);
  const sortedStaff = [...staffProductivity].sort(
    (a, b) => b.roomsCleaned + b.checkInsHandled - (a.roomsCleaned + a.checkInsHandled),
  );

  return (
    <>
      <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Occupancy" value={`${occupancy}%`} tone="primary" />
        <StatCard label="Avg daily rate" value={currency(adr)} />
        <StatCard label="RevPAR" value={currency(revpar)} />
        <StatCard
          label="Today's revenue"
          value={currency(revenueToday, { compact: true })}
          tone="dark"
        />
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Panel title="Revenue · last 7 days">
            <div className="h-72 p-6">
              {revenueByDay.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={revenueByDay} margin={{ left: -20, right: 8, top: 8, bottom: 0 }}>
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
                    <YAxis stroke="var(--subtle)" fontSize={10} tickLine={false} axisLine={false} />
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
                    <Bar dataKey="revenue" fill="var(--primary)" />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <div className="grid h-full place-items-center text-sm text-subtle">
                  No completed payments in the last 7 days yet.
                </div>
              )}
            </div>
          </Panel>
        </div>

        <Panel title="Booking sources">
          {totalBookings === 0 ? (
            <p className="p-6 text-sm text-subtle">No reservations yet.</p>
          ) : (
            <div className="p-6">
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={bookingSources}
                      dataKey="count"
                      nameKey="source"
                      innerRadius={45}
                      outerRadius={70}
                      paddingAngle={2}
                    >
                      {bookingSources.map((s) => (
                        <Cell key={s.source} fill={SOURCE_COLORS[s.source] ?? "var(--subtle)"} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: "var(--card)",
                        border: "1px solid var(--hairline)",
                        fontSize: 12,
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-4 space-y-2">
                {bookingSources.map((s) => (
                  <li key={s.source} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: SOURCE_COLORS[s.source] ?? "var(--subtle)" }}
                      />
                      {SOURCE_LABELS[s.source] ?? s.source}
                    </span>
                    <span className="tabular-nums text-subtle">
                      {s.count} · {Math.round((s.count / totalBookings) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <Panel title="Cancellation analysis · last 30 days">
          {cancellationAnalysis.totalReservations === 0 ? (
            <p className="p-6 text-sm text-subtle">No reservations in the last 30 days yet.</p>
          ) : (
            <div className="grid grid-cols-2 gap-4 p-6">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-subtle">
                  Cancellation rate
                </div>
                <div className="mt-1 font-semibold text-2xl tabular-nums">
                  {cancellationAnalysis.cancellationRate}%
                </div>
                <div className="mt-0.5 text-[11px] text-subtle">
                  {cancellationAnalysis.cancelled} of {cancellationAnalysis.totalReservations}
                </div>
              </div>
              <div>
                <div className="text-[10px] uppercase tracking-widest text-subtle">
                  No-show rate
                </div>
                <div className="mt-1 font-semibold text-2xl tabular-nums">
                  {cancellationAnalysis.noShowRate}%
                </div>
                <div className="mt-0.5 text-[11px] text-subtle">
                  {cancellationAnalysis.noShow} of {cancellationAnalysis.totalReservations}
                </div>
              </div>
            </div>
          )}
        </Panel>

        <div className="xl:col-span-2">
          <Panel title="Staff productivity · last 30 days">
            {sortedStaff.length === 0 ? (
              <p className="p-6 text-sm text-subtle">
                No completed staff work (rooms cleaned, check-ins processed) in the last 30 days
                yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                      <th className="px-6 py-3">Staff member</th>
                      <th className="px-6 py-3">Role</th>
                      <th className="px-6 py-3 text-right">Rooms cleaned</th>
                      <th className="px-6 py-3 text-right">Check-ins handled</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {sortedStaff.map((s) => (
                      <tr key={s.userId}>
                        <td className="px-6 py-3 font-medium">{s.email}</td>
                        <td className="px-6 py-3 text-subtle">{s.role.replace(/_/g, " ")}</td>
                        <td className="px-6 py-3 text-right tabular-nums">{s.roomsCleaned}</td>
                        <td className="px-6 py-3 text-right tabular-nums">{s.checkInsHandled}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
