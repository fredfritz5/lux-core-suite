import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChevronRight, ExternalLink, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { OpsShell, StatCard, Panel } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import { getDashboardReport } from "@/lib/api/reports";
import { listReservations } from "@/lib/api/reservations";
import { getMyTenant, listRooms } from "@/lib/api/tenants";
import { generateDailySummary } from "@/lib/api/ai";
import { currency } from "@/lib/format";
import { useNavForRole } from "@/lib/role-nav";
import type { RoomStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/")({
  head: () => ({
    meta: [{ title: "Admin — Hospitality Core" }, { name: "robots", content: "noindex" }],
  }),
  component: () => (
    <PropertyProvider>
      <AdminPage />
    </PropertyProvider>
  ),
});

const ROOM_TILE: Record<RoomStatus, string> = {
  OCCUPIED: "bg-primary text-primary-foreground",
  READY: "bg-hairline text-foreground",
  DIRTY: "bg-destructive/15 text-destructive",
  CLEANING: "bg-destructive/15 text-destructive",
  INSPECTION: "bg-ink text-white",
  OUT_OF_SERVICE: "bg-stone text-subtle",
  OUT_OF_ORDER: "bg-stone text-subtle",
};

function AdminPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING", "AI_SERVICE"]);
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const report = useQuery({
    queryKey: ["reports", "dashboard", filterPropertyId],
    queryFn: () => getDashboardReport(filterPropertyId),
    enabled: isReady,
  });
  const reservations = useQuery({
    queryKey: ["reservations", filterPropertyId],
    queryFn: () => listReservations(filterPropertyId),
    enabled: isReady,
  });
  const rooms = useQuery({
    queryKey: ["rooms", filterPropertyId],
    queryFn: () => listRooms(filterPropertyId),
    enabled: isReady,
  });
  const tenant = useQuery({ queryKey: ["tenants", "me"], queryFn: getMyTenant, enabled: isReady });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const today = new Date().toDateString();
  const arrivals = (reservations.data ?? [])
    .filter((r) => r.status === "CONFIRMED" && new Date(r.checkIn).toDateString() === today)
    .slice(0, 6);

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["reports", "dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["reservations"] });
    queryClient.invalidateQueries({ queryKey: ["rooms"] });
  };

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div>
          <div className="eyebrow">Today</div>
          <h1 className="font-sans text-2xl font-semibold tracking-tight mt-2">
            Operations dashboard
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          <button onClick={handleRefresh} className="btn-ghost text-xs">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {report.isLoading || reservations.isLoading || rooms.isLoading ? (
        <div className="mt-16 grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Occupancy" value={`${report.data?.occupancy ?? 0}%`} tone="primary" />
            <StatCard label="ADR" value={currency(report.data?.adr ?? 0)} />
            <StatCard label="RevPAR" value={currency(report.data?.revpar ?? 0)} />
            <StatCard
              label="Today's revenue"
              value={currency(report.data?.revenueToday ?? 0, { compact: true })}
              tone="dark"
            />
          </div>

          <div className="mt-8">
            <DailySummaryPanel propertyId={filterPropertyId} />
          </div>

          <div className="mt-8 grid gap-6 xl:grid-cols-[1.4fr_1fr]">
            <Panel title="Revenue · last 7 days">
              <div className="h-72 p-6">
                {report.data && report.data.revenueByDay.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={report.data.revenueByDay}
                      margin={{ left: -20, right: 8, top: 8, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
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
                        labelStyle={{ color: "var(--subtle)" }}
                        formatter={(v: unknown) =>
                          [currency(Number(v)), "Revenue"] as [string, string]
                        }
                      />
                      <Area
                        type="monotone"
                        dataKey="revenue"
                        stroke="var(--primary)"
                        strokeWidth={2}
                        fill="url(#grad)"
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

            <Panel title={`Arrivals · ${arrivals.length}`}>
              {arrivals.length === 0 ? (
                <p className="p-6 text-sm text-subtle">No confirmed arrivals for today.</p>
              ) : (
                <ul className="divide-y divide-hairline">
                  {arrivals.map((r) => (
                    <li
                      key={r.id}
                      className="flex items-center gap-3 p-4 hover:bg-stone/60 transition"
                    >
                      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-stone text-xs font-medium">
                        {(r.guest?.name ?? "?")
                          .split(" ")
                          .map((s) => s[0])
                          .slice(0, 2)
                          .join("")}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                        <div className="mt-0.5 text-[11px] text-subtle">
                          {r.room?.roomType?.name} · Room {r.room?.label}
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 text-subtle" />
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="mt-8">
            <Panel title="Room board">
              {(rooms.data ?? []).length === 0 ? (
                <p className="p-6 text-sm text-subtle">No rooms set up yet.</p>
              ) : (
                <div className="p-6 grid grid-cols-6 md:grid-cols-8 gap-2">
                  {(rooms.data ?? []).map((r) => (
                    <div
                      key={r.id}
                      title={`${r.label} · ${r.status}`}
                      className={`aspect-square grid place-items-center text-xs font-medium ${ROOM_TILE[r.status]}`}
                    >
                      {r.label}
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>

          <div className="mt-8 flex flex-wrap gap-3 text-sm">
            <a
              href={
                tenant.data
                  ? tenant.data.domain
                    ? `https://${tenant.data.domain}`
                    : `${window.location.origin}/${tenant.data.slug}/guest`
                  : "#"
              }
              target="_blank"
              rel="noreferrer"
              className="btn-ghost"
            >
              <ExternalLink className="h-3.5 w-3.5" /> View guest site
            </a>
          </div>
        </>
      )}
    </OpsShell>
  );
}

// Generated on demand, never on page load — a real completion costs real
// time and (on most providers) real money, so it only ever happens on a
// deliberate click. Not cached across visits: today's facts change
// through the day, and re-running is one click away if they do.
function DailySummaryPanel({ propertyId }: { propertyId?: string }) {
  const [summary, setSummary] = useState<string | null>(null);

  const generate = useMutation({
    mutationFn: () => generateDailySummary(propertyId),
    onSuccess: (data) => setSummary(data.summary),
    onError: (error: unknown) =>
      toast.error(error instanceof Error ? error.message : "Could not generate the summary."),
  });

  return (
    <Panel
      title="Today, in brief"
      action={
        <button
          onClick={() => generate.mutate()}
          disabled={generate.isPending}
          className="btn-ghost text-xs"
        >
          {generate.isPending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          {summary ? "Regenerate" : "Generate summary"}
        </button>
      }
    >
      <div className="p-6">
        {generate.isPending ? (
          <div className="flex items-center gap-2 text-sm text-subtle">
            <Loader2 className="h-4 w-4 animate-spin" /> Reading today's numbers...
          </div>
        ) : summary ? (
          <p className="text-sm leading-relaxed">{summary}</p>
        ) : (
          <p className="text-sm text-subtle">
            A plain-English briefing pulled from today's real arrivals, revenue, guest requests,
            inventory and staffing — generated on request.
          </p>
        )}
      </div>
    </Panel>
  );
}
