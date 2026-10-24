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
import { ChevronRight, ExternalLink, Loader2, RefreshCw, Sparkles, DoorOpen, Users } from "lucide-react";
import { OpsShell, StatCard, Panel } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { DashboardSkeleton } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";
import { Button } from "@/components/ui/button";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useRouteAccess } from "@/hooks/use-capabilities";
import { getDashboardReport } from "@/lib/api/reports";
import { listReservations } from "@/lib/api/reservations";
import { getMyTenant, listRooms } from "@/lib/api/tenants";
import { generateDailySummary } from "@/lib/api/ai";
import { currency } from "@/lib/format";
import { useNavForRole } from "@/lib/role-nav";
import type { RoomStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/")({
  head: () => ({
    meta: [
      { title: "Operations Dashboard | Razzo Stay" },
      { name: "description", content: "Live hotel occupancy, arrivals, revenue, and room operations." },
      { property: "og:title", content: "Operations Dashboard | Razzo Stay" },
      { property: "og:description", content: "Live hotel occupancy, arrivals, revenue, and room operations." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: () => <AdminPage />,
});

const ROOM_TILE: Record<RoomStatus, string> = {
  OCCUPIED: "bg-primary text-primary-foreground",
  READY: "bg-success-bg text-success",
  DIRTY: "bg-warning-bg text-warning",
  CLEANING: "bg-warning-bg text-warning",
  INSPECTION: "bg-info-bg text-info",
  OUT_OF_SERVICE: "bg-error-bg text-error",
  OUT_OF_ORDER: "bg-error-bg text-error",
};

function timeBasedGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function AdminPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId, properties } = usePropertyContext();
  const queryClient = useQueryClient();
  // This page can flash into view for a frame while a role without the dashboard capability is
  // being redirected to its own workspace (the gate's path changes before the outlet swaps), and its
  // queries used to fire and fail with 403 in that frame. Only ask for data the user may see.
  const mayView = useRouteAccess("/dashboard").state === "allowed";

  const report = useQuery({
    queryKey: ["reports", "dashboard", filterPropertyId],
    queryFn: () => getDashboardReport(filterPropertyId),
    enabled: isReady && mayView,
  });
  const reservations = useQuery({
    queryKey: ["reservations", filterPropertyId],
    queryFn: () => listReservations(filterPropertyId),
    enabled: isReady && mayView,
  });
  const rooms = useQuery({
    queryKey: ["rooms", filterPropertyId],
    queryFn: () => listRooms(filterPropertyId),
    enabled: isReady && mayView,
  });
  const tenant = useQuery({ queryKey: ["tenants", "me"], queryFn: getMyTenant, enabled: isReady });
  const activeProperty = properties.find((property) => property.id === filterPropertyId);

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

  if (!user) return null;

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user.email}`} items={navItems} propertySwitcher>
      <PageHeader
        title={timeBasedGreeting()}
        subtitle={
          activeProperty
            ? `Here's what's happening at ${activeProperty.name}.`
            : tenant.data
              ? `Here's what's happening across ${tenant.data.name}.`
              : undefined
        }
        actions={
          <Button onClick={handleRefresh} variant="outline" size="sm">
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
        }
      />

      {report.isLoading || reservations.isLoading || rooms.isLoading ? (
        <div className="mt-6"><DashboardSkeleton /></div>
      ) : report.isError || reservations.isError || rooms.isError ? (
        <div className="mt-6 rounded-lg border border-hairline bg-card">
          <ErrorState title="Unable to load today’s operations" onRetry={handleRefresh} />
        </div>
      ) : (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Occupancy" value={`${report.data?.occupancy ?? 0}%`} tone="primary" />
            <StatCard label="ADR (unreconciled)" value={currency(report.data?.adr ?? 0)} sub="Uses every unit's payments, not room revenue" />
            <StatCard label="RevPAR (unreconciled)" value={currency(report.data?.revpar ?? 0)} sub="Uses every unit's payments, not room revenue" />
            <StatCard label="Collected today (all units)" value={currency(report.data?.revenueToday ?? 0, { compact: true })} sub="Completed payments, UTC day" tone="dark" />
          </div>

          <div className="mt-5">
            <DailySummaryPanel propertyId={filterPropertyId} />
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-[1.45fr_1fr]">
            <Panel title="Revenue · last 7 days">
              <div className="h-72 p-6">
                {report.data && report.data.revenueByDay.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={report.data.revenueByDay} margin={{ left: -20, right: 8, top: 8, bottom: 0 }}>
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
                        tickFormatter={(v) => new Date(v).toLocaleDateString(undefined, { weekday: "short" })}
                      />
                      <YAxis stroke="var(--subtle)" fontSize={10} tickLine={false} axisLine={false} tickFormatter={(v) => `${v / 1000}k`} />
                      <Tooltip
                        contentStyle={{ background: "var(--card)", border: "1px solid var(--hairline)", fontSize: 12 }}
                        labelStyle={{ color: "var(--subtle)" }}
                        formatter={(v: unknown) => [currency(Number(v)), "Revenue"] as [string, string]}
                      />
                      <Area type="monotone" dataKey="revenue" stroke="var(--primary)" strokeWidth={2} fill="url(#grad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="grid h-full place-items-center text-sm text-subtle">No completed payments in the last 7 days yet.</div>
                )}
              </div>
            </Panel>

            <Panel title={`Arrivals · ${arrivals.length}`}>
              {arrivals.length === 0 ? (
                <EmptyState icon={Users} title="No confirmed arrivals for today" description="Confirmed check-ins for today will show up here as they come in." />
              ) : (
                <ul className="divide-y divide-hairline">
                  {arrivals.map((r) => (
                    <li key={r.id} className="flex items-center gap-3 p-4 hover:bg-surface-subtle transition-colors duration-150">
                      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary-soft text-primary text-xs font-semibold">
                        {(r.guest?.name ?? "?").split(" ").map((s) => s[0]).slice(0, 2).join("")}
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

          <div className="mt-5">
            <Panel title="Room board">
              {(rooms.data ?? []).length === 0 ? (
                <EmptyState icon={DoorOpen} title="No rooms set up yet" description="Add rooms under Branch → Facilities to see live room status here." />
              ) : (
                <div className="grid grid-cols-4 gap-2 p-5 sm:grid-cols-6 md:grid-cols-8 xl:grid-cols-10">
                  {[...(rooms.data ?? [])].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" })).map((r) => (
                    <div
                      key={r.id}
                      title={`${r.label} · ${r.status}`}
                      className={`aspect-square grid min-h-11 place-items-center rounded-md text-xs font-semibold ring-1 ring-inset ring-current/10 ${ROOM_TILE[r.status]}`}
                    >
                      {r.label}
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>

           <div className="mt-5 flex flex-wrap gap-3 text-sm">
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
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not generate the summary."),
  });

  return (
    <Panel
      title="Today, in brief"
      action={
        <Button onClick={() => generate.mutate()} disabled={generate.isPending} variant="ghost" size="sm">
          {generate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          {summary ? "Regenerate" : "Generate summary"}
        </Button>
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
            A plain-English briefing pulled from today's real arrivals, revenue, guest requests, inventory and staffing, generated on request.
          </p>
        )}
      </div>
    </Panel>
  );
}
