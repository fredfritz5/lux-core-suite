import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { KpiCard } from "@/components/hospitality/kpi-card";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { getDashboardReport } from "@/lib/api/reports";
import { listReservations } from "@/lib/api/reservations";
import { getMyTenant, listRooms } from "@/lib/api/tenants";
import { currency } from "@/lib/format";
import { getFrontDeskUrl } from "@/lib/site-urls";
import { cn } from "@/lib/utils";
import type { Room, RoomStatus } from "@/lib/api/types";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/")({
  component: AdminDashboard,
});

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

const roomTile: Record<RoomStatus, { className: string; textClassName: string; label: string }> = {
  OCCUPIED: { className: "bg-emerald-soft ring-emerald/30 hover:bg-emerald/25", textClassName: "text-emerald", label: "Occupied" },
  READY: { className: "bg-white/[0.03] ring-border hover:bg-white/[0.06]", textClassName: "text-muted-foreground", label: "Ready" },
  DIRTY: { className: "bg-amber/10 ring-amber/30 hover:bg-amber/20", textClassName: "text-amber", label: "Dirty" },
  CLEANING: { className: "bg-amber/10 ring-amber/30 hover:bg-amber/20", textClassName: "text-amber", label: "Cleaning" },
  INSPECTION: { className: "bg-gold-soft ring-gold/40 hover:bg-gold/20", textClassName: "text-gold", label: "Inspection" },
  OUT_OF_SERVICE: { className: "bg-danger/10 ring-danger/40 hover:bg-danger/20", textClassName: "text-danger", label: "Out of service" },
  OUT_OF_ORDER: { className: "bg-danger/10 ring-danger/40 hover:bg-danger/20", textClassName: "text-danger", label: "Out of order" },
};

function AdminDashboard() {
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();

  const report = useQuery({
    queryKey: ["reports", "dashboard", selectedPropertyId],
    queryFn: () => getDashboardReport(selectedPropertyId),
  });
  const reservations = useQuery({
    queryKey: ["reservations", selectedPropertyId],
    queryFn: () => listReservations(selectedPropertyId),
  });
  const rooms = useQuery({
    queryKey: ["rooms", selectedPropertyId],
    queryFn: () => listRooms(selectedPropertyId),
  });
  const tenant = useQuery({ queryKey: ["tenant", "me"], queryFn: getMyTenant });

  const isLoading = report.isLoading || reservations.isLoading || rooms.isLoading;

  const today = new Date().toDateString();
  const arrivals = (reservations.data ?? [])
    .filter((r) => r.status === "CONFIRMED" && new Date(r.checkIn).toDateString() === today)
    .slice(0, 6);

  const roomsNeedingAttention = (rooms.data ?? []).filter((r) =>
    (["DIRTY", "CLEANING", "INSPECTION"] as RoomStatus[]).includes(r.status),
  );

  const handleExport = () => {
    downloadCsv("todays-arrivals.csv", [
      ["Guest", "Room", "Room type", "Check-in", "Check-out"],
      ...arrivals.map((r) => [
        r.guest?.name ?? "",
        r.room?.label ?? "",
        r.room?.roomType?.name ?? "",
        r.checkIn,
        r.checkOut,
      ]),
    ]);
  };

  const handleRefresh = () => {
    queryClient.invalidateQueries({ queryKey: ["reports", "dashboard"] });
    queryClient.invalidateQueries({ queryKey: ["reservations"] });
    queryClient.invalidateQueries({ queryKey: ["rooms"] });
  };

  if (isLoading) {
    return (
      <div className="grid h-96 place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Live"
        title="Operations dashboard"
        description="Everything happening across your property right now — arrivals, revenue pace, room status and the housekeeping queue."
        actions={
          <>
            <PrimaryButton variant="gold" size="sm" onClick={handleExport}>
              Export arrivals
            </PrimaryButton>
            <PrimaryButton variant="emerald" size="sm" onClick={handleRefresh}>
              <RefreshCw className="h-3.5 w-3.5" /> Refresh
            </PrimaryButton>
          </>
        }
      />

      {/* Quick access to the other two sites */}
      <div className="mb-8 grid gap-3 md:grid-cols-2">
        {tenant.data?.domain ? (
          <a
            href={`https://${tenant.data.domain}`}
            target="_blank"
            rel="noreferrer"
            className="group flex items-center justify-between rounded-md bg-white/[0.03] p-4 ring-1 ring-border transition-colors hover:bg-white/[0.06]"
          >
            <div>
              <div className="text-eyebrow">Guests see this</div>
              <div className="mt-1 text-sm font-medium">Guest booking site</div>
            </div>
            <ExternalLink className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
          </a>
        ) : (
          <a
            href="/admin/property"
            className="group flex items-center justify-between rounded-md bg-white/[0.03] p-4 ring-1 ring-border transition-colors hover:bg-white/[0.06]"
          >
            <div>
              <div className="text-eyebrow">Not live yet</div>
              <div className="mt-1 text-sm font-medium">Connect your domain</div>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
          </a>
        )}
        <a
          href={getFrontDeskUrl() ?? "/frontdesk"}
          target="_blank"
          rel="noreferrer"
          className="group flex items-center justify-between rounded-md bg-white/[0.03] p-4 ring-1 ring-border transition-colors hover:bg-white/[0.06]"
        >
          <div>
            <div className="text-eyebrow">Your team sees this</div>
            <div className="mt-1 text-sm font-medium">Front desk</div>
          </div>
          <ExternalLink className="h-4 w-4 text-muted-foreground transition-colors group-hover:text-foreground" />
        </a>
      </div>

      {/* KPI ROW */}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Occupancy" value={`${report.data?.occupancy ?? 0}%`} progress={report.data?.occupancy ?? 0} />
        <KpiCard label="Avg daily rate" value={currency(report.data?.adr ?? 0)} />
        <KpiCard label="RevPAR" value={currency(report.data?.revpar ?? 0)} />
        <KpiCard
          label="Today's revenue"
          value={currency(report.data?.revenueToday ?? 0, { compact: true })}
          accent="gold"
        />
      </div>

      {/* MAIN GRID */}
      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        {/* Revenue chart */}
        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-6 flex items-start justify-between">
            <div>
              <div className="text-eyebrow">Revenue</div>
              <h2 className="mt-1 font-display text-xl font-medium tracking-tight">Weekly performance</h2>
              <p className="mt-1 text-xs text-muted-foreground">Completed payments · last 7 days</p>
            </div>
          </div>
          <div className="h-72">
            {report.data && report.data.revenueByDay.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={report.data.revenueByDay} margin={{ left: -20, right: 8, top: 8, bottom: 0 }}>
                  <defs>
                    <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--emerald)" stopOpacity={0.45} />
                      <stop offset="100%" stopColor="var(--emerald)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="var(--border)" vertical={false} />
                  <XAxis
                    dataKey="day"
                    stroke="var(--muted-foreground)"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => new Date(v).toLocaleDateString(undefined, { weekday: "short" })}
                  />
                  <YAxis
                    stroke="var(--muted-foreground)"
                    fontSize={10}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) => `${v / 1000}k`}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "var(--popover)",
                      border: "1px solid var(--border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    labelStyle={{ color: "var(--muted-foreground)" }}
                    formatter={(v: unknown) => [currency(Number(v)), "Revenue"] as [string, string]}
                  />
                  <Area type="monotone" dataKey="revenue" stroke="var(--emerald)" strokeWidth={2} fill="url(#grad)" />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="grid h-full place-items-center text-sm text-muted-foreground">
                No completed payments in the last 7 days yet.
              </div>
            )}
          </div>
        </GlassPanel>

        {/* Arrivals */}
        <GlassPanel className="flex flex-col p-0">
          <div className="flex items-center justify-between border-b border-border p-5">
            <div>
              <div className="text-eyebrow">Today</div>
              <h2 className="mt-1 font-display text-lg font-medium">Arrivals</h2>
            </div>
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
              {arrivals.length} expected
            </span>
          </div>
          {arrivals.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No confirmed arrivals for today.</p>
          ) : (
            <ul className="divide-y divide-white/5">
              {arrivals.map((r) => (
                <li key={r.id} className="flex items-center gap-3 p-4 transition-colors hover:bg-muted">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-muted text-xs font-medium ring-1 ring-border">
                    {(r.guest?.name ?? "?")
                      .split(" ")
                      .map((s) => s[0])
                      .slice(0, 2)
                      .join("")}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="truncate text-sm font-medium">{r.guest?.name}</span>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {r.room?.roomType?.name} · Room {r.room?.label}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>

        {/* Room map */}
        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <div className="text-eyebrow">Room inventory</div>
              <h2 className="mt-1 font-display text-lg font-medium">Live status</h2>
            </div>
            <div className="flex flex-wrap gap-4 text-[10px] uppercase tracking-widest text-muted-foreground">
              <Legend color="var(--emerald)" label="Occupied" />
              <Legend color="var(--border)" label="Ready" />
              <Legend color="var(--amber)" label="Needs cleaning" />
              <Legend color="var(--danger)" label="OOO" />
            </div>
          </div>
          {rooms.data && rooms.data.length > 0 ? (
            <div className="grid grid-cols-6 gap-2.5 md:grid-cols-8">
              {rooms.data.map((r: Room) => {
                const tile = roomTile[r.status];
                return (
                  <div
                    key={r.id}
                    title={tile.label}
                    className={cn(
                      "group relative aspect-square cursor-pointer rounded-md p-2.5 ring-1 transition-all",
                      tile.className,
                    )}
                  >
                    <div className="flex h-full flex-col justify-between">
                      <div className={cn("text-[11px] font-semibold tabular-nums", tile.textClassName)}>
                        {r.label}
                      </div>
                      <div className="text-[8px] uppercase tracking-wider text-muted-foreground/80">
                        {r.roomType?.name}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">No rooms set up yet.</p>
          )}
        </GlassPanel>

        {/* Housekeeping */}
        <GlassPanel className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <div className="text-eyebrow">Live queue</div>
              <h2 className="mt-1 font-display text-lg font-medium">Housekeeping</h2>
            </div>
            <a
              href="/admin/housekeeping"
              className="text-[10px] uppercase tracking-widest text-emerald hover:underline"
            >
              Board
            </a>
          </div>
          {roomsNeedingAttention.length === 0 ? (
            <p className="text-sm text-muted-foreground">No rooms need attention right now.</p>
          ) : (
            <ul className="space-y-4">
              {roomsNeedingAttention.slice(0, 6).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium">
                      Room {r.label} · <span className="text-muted-foreground">{r.roomType?.name}</span>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      r.status === "CLEANING" && "bg-emerald animate-shimmer",
                      r.status === "DIRTY" && "bg-amber",
                      r.status === "INSPECTION" && "bg-gold",
                    )}
                  />
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-full" style={{ background: color }} />
      {label}
    </span>
  );
}
