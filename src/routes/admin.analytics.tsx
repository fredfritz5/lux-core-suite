import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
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
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { KpiCard } from "@/components/hospitality/kpi-card";
import { PageHeader } from "@/components/hospitality/app-shell";
import { RestrictedNotice } from "@/components/hospitality/restricted-notice";
import { useAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { getDashboardReport } from "@/lib/api/reports";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/admin/analytics")({
  component: Analytics,
});

const SOURCE_COLORS: Record<string, string> = {
  DIRECT: "var(--emerald)",
  WALK_IN: "var(--gold)",
  EXTERNAL_CHANNEL: "oklch(0.55 0.15 250)",
};

const SOURCE_LABELS: Record<string, string> = {
  DIRECT: "Direct",
  WALK_IN: "Walk-in",
  EXTERNAL_CHANNEL: "External channel",
};

function Analytics() {
  const { data: auth } = useAuth();
  const allowed = auth?.user.role === "OWNER" || auth?.user.role === "GM";
  const { selectedPropertyId } = usePropertyContext();

  const report = useQuery({
    queryKey: ["reports", "dashboard", selectedPropertyId],
    queryFn: () => getDashboardReport(selectedPropertyId),
    enabled: allowed,
  });

  if (!allowed) {
    return <RestrictedNotice />;
  }

  if (report.isLoading || !report.data) {
    return (
      <div className="grid h-96 place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const {
    occupancy,
    adr,
    revpar,
    revenueToday,
    revenueByDay,
    bookingSources,
    cancellationAnalysis,
    staffProductivity,
  } = report.data;
  const totalBookings = bookingSources.reduce((sum, s) => sum + s.count, 0);
  const sortedStaff = [...staffProductivity].sort(
    (a, b) => b.roomsCleaned + b.checkInsHandled - (a.roomsCleaned + a.checkInsHandled),
  );

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Insights"
        title="Analytics"
        description="Occupancy, rate and channel mix — computed live from your reservations and payments."
      />

      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Occupancy" value={`${occupancy}%`} progress={occupancy} />
        <KpiCard label="Avg daily rate" value={currency(adr)} />
        <KpiCard label="RevPAR" value={currency(revpar)} />
        <KpiCard label="Today's revenue" value={currency(revenueToday, { compact: true })} accent="gold" />
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-6">
            <div className="text-eyebrow">Revenue</div>
            <h2 className="mt-1 font-display text-xl font-medium tracking-tight">Last 7 days</h2>
          </div>
          <div className="h-72">
            {revenueByDay.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={revenueByDay} margin={{ left: -20, right: 8, top: 8, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis
                    dataKey="day"
                    stroke="rgba(255,255,255,0.35)"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => new Date(v).toLocaleDateString(undefined, { weekday: "short" })}
                  />
                  <YAxis stroke="rgba(255,255,255,0.35)" fontSize={10} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: "oklch(0.19 0.035 260)",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    formatter={(v: unknown) => [currency(Number(v)), "Revenue"] as [string, string]}
                  />
                  <Bar dataKey="revenue" fill="var(--emerald)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="grid h-full place-items-center text-sm text-muted-foreground">
                No completed payments in the last 7 days yet.
              </div>
            )}
          </div>
        </GlassPanel>

        <GlassPanel className="p-6">
          <div className="mb-6">
            <div className="text-eyebrow">Channel mix</div>
            <h2 className="mt-1 font-display text-lg font-medium">Booking sources</h2>
          </div>
          {totalBookings === 0 ? (
            <p className="text-sm text-muted-foreground">No reservations yet.</p>
          ) : (
            <>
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
                        <Cell key={s.source} fill={SOURCE_COLORS[s.source] ?? "var(--muted)"} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        background: "oklch(0.19 0.035 260)",
                        border: "1px solid rgba(255,255,255,0.1)",
                        borderRadius: 8,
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
                        style={{ background: SOURCE_COLORS[s.source] ?? "var(--muted)" }}
                      />
                      {SOURCE_LABELS[s.source] ?? s.source}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {s.count} · {Math.round((s.count / totalBookings) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </GlassPanel>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <GlassPanel className="p-6">
          <div className="mb-6">
            <div className="text-eyebrow">Last 30 days</div>
            <h2 className="mt-1 font-display text-lg font-medium">Cancellation analysis</h2>
          </div>
          {cancellationAnalysis.totalReservations === 0 ? (
            <p className="text-sm text-muted-foreground">No reservations in the last 30 days yet.</p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-eyebrow">Cancellation rate</div>
                  <div className="mt-1 font-display text-2xl font-medium tabular-nums">
                    {cancellationAnalysis.cancellationRate}%
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {cancellationAnalysis.cancelled} of {cancellationAnalysis.totalReservations}
                  </div>
                </div>
                <div>
                  <div className="text-eyebrow">No-show rate</div>
                  <div className="mt-1 font-display text-2xl font-medium tabular-nums">
                    {cancellationAnalysis.noShowRate}%
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {cancellationAnalysis.noShow} of {cancellationAnalysis.totalReservations}
                  </div>
                </div>
              </div>
            </div>
          )}
        </GlassPanel>

        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-6">
            <div className="text-eyebrow">Last 30 days</div>
            <h2 className="mt-1 font-display text-lg font-medium">Staff productivity</h2>
          </div>
          {sortedStaff.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No completed staff work (rooms cleaned, check-ins processed) in the last 30 days yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                    <th className="py-2 pr-4">Staff member</th>
                    <th className="py-2 pr-4">Role</th>
                    <th className="py-2 pr-4 text-right">Rooms cleaned</th>
                    <th className="py-2 text-right">Check-ins handled</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {sortedStaff.map((s) => (
                    <tr key={s.userId}>
                      <td className="py-2 pr-4 font-medium">{s.email}</td>
                      <td className="py-2 pr-4 text-muted-foreground">{s.role.replace("_", " ")}</td>
                      <td className="py-2 pr-4 text-right tabular-nums">{s.roomsCleaned}</td>
                      <td className="py-2 text-right tabular-nums">{s.checkInsHandled}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
