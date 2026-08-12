import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LineChart as LineChartIcon, Loader2 } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { getDashboardReport } from "@/lib/api/reports";
import { useNavForRole } from "@/lib/role-nav";

export const Route = createFileRoute("/dashboard/owner/analytics")({
  head: () => ({ meta: [{ title: "Analytics — Owner" }, { name: "robots", content: "noindex" }] }),
  component: OwnerAnalyticsPage,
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

function OwnerAnalyticsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const report = useQuery({
    queryKey: ["reports", "dashboard"],
    queryFn: () => getDashboardReport(),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  if (report.isLoading || !report.data) {
    return (
      <OpsShell
        brand="Portfolio"
        role={`Ownership · ${user!.email}`}
        items={[]}
        navRole={user!.role}
      >
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </OpsShell>
    );
  }

  const { bookingSources, cancellationAnalysis, staffProductivity } = report.data;
  const totalBookings = bookingSources.reduce((sum, s) => sum + s.count, 0);
  const sortedStaff = [...staffProductivity].sort(
    (a, b) => b.roomsCleaned + b.checkInsHandled - (a.roomsCleaned + a.checkInsHandled),
  );

  return (
    <OpsShell brand="Portfolio" role={`Ownership · ${user!.email}`} items={[]} navRole={user!.role}>
      <div className="flex items-center gap-3">
        <LineChartIcon className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Analytics</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Channel mix, cancellations and staff output — across the whole portfolio.
      </p>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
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

        <Panel title="Staff productivity · last 30 days">
          {sortedStaff.length === 0 ? (
            <p className="p-6 text-sm text-subtle">
              No completed staff work in the last 30 days yet.
            </p>
          ) : (
            <ul className="divide-y divide-hairline">
              {sortedStaff.slice(0, 6).map((s) => (
                <li key={s.userId} className="flex items-center justify-between px-6 py-3 text-sm">
                  <div>
                    <div className="font-medium">{s.email}</div>
                    <div className="text-[11px] text-subtle">{s.role.replace(/_/g, " ")}</div>
                  </div>
                  <div className="text-right text-xs text-subtle tabular-nums">
                    {s.roomsCleaned} cleaned · {s.checkInsHandled} check-ins
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
