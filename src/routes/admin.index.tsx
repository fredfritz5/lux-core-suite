import { createFileRoute } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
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
import { StatusPill } from "@/components/hospitality/status-pill";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import {
  currency,
  housekeepingTasks,
  kpis,
  reservations,
  revenueByDay,
  roomInventory,
} from "@/lib/mock-data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/")({
  component: AdminDashboard,
});

function AdminDashboard() {
  const arrivals = reservations.filter((r) => r.status === "confirmed").slice(0, 5);

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Monday, 24 October · Live"
        title="Operations dashboard"
        description="Everything happening across Lumière Grand right now — arrivals, revenue pace, room status and the housekeeping queue."
        actions={
          <>
            <PrimaryButton variant="ghost" size="sm">Export</PrimaryButton>
            <PrimaryButton variant="emerald" size="sm">Night audit</PrimaryButton>
          </>
        }
      />

      {/* KPI ROW */}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Occupancy" value={`${kpis.occupancy.value}%`} delta={kpis.occupancy.delta} progress={kpis.occupancy.value} />
        <KpiCard label="Avg daily rate" value={currency(kpis.adr.value)} delta={2.6} hint="$12.50 above LY average" />
        <KpiCard label="RevPAR" value={currency(kpis.revpar.value)} delta={kpis.revpar.delta} hint="Forecast $438 tomorrow" />
        <KpiCard label="Today's revenue" value={currency(kpis.revenueToday.value, { compact: true })} delta={kpis.revenueToday.delta} accent="gold" hint="On pace for monthly target" />
      </div>

      {/* MAIN GRID */}
      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        {/* Revenue chart */}
        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-6 flex items-start justify-between">
            <div>
              <div className="text-eyebrow">Revenue</div>
              <h2 className="mt-1 font-display text-xl font-medium tracking-tight">Weekly performance</h2>
              <p className="mt-1 text-xs text-muted-foreground">Actual vs. paced target · last 7 days</p>
            </div>
            <div className="flex gap-1 rounded-md bg-white/5 p-1 ring-1 ring-white/10">
              {["7D", "30D", "QTR"].map((r, i) => (
                <button
                  key={r}
                  className={cn(
                    "rounded px-3 py-1 text-[11px] font-medium",
                    i === 0 ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={revenueByDay} margin={{ left: -20, right: 8, top: 8, bottom: 0 }}>
                <defs>
                  <linearGradient id="grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--emerald)" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="var(--emerald)" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="day" stroke="rgba(255,255,255,0.35)" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis stroke="rgba(255,255,255,0.35)" fontSize={10} tickLine={false} axisLine={false} tickFormatter={(v) => `$${v / 1000}k`} />
                <Tooltip
                  contentStyle={{
                    background: "oklch(0.19 0.035 260)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  labelStyle={{ color: "rgba(255,255,255,0.6)" }}
                  formatter={(v: unknown) => [currency(Number(v)), "Revenue"] as [string, string]}
                />
                <Area type="monotone" dataKey="revenue" stroke="var(--emerald)" strokeWidth={2} fill="url(#grad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </GlassPanel>

        {/* Arrivals */}
        <GlassPanel className="flex flex-col p-0">
          <div className="flex items-center justify-between border-b border-white/5 p-5">
            <div>
              <div className="text-eyebrow">Today</div>
              <h2 className="mt-1 font-display text-lg font-medium">Arrivals</h2>
            </div>
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
              18 remaining
            </span>
          </div>
          <ul className="divide-y divide-white/5">
            {arrivals.map((r) => (
              <li key={r.id} className="flex items-center gap-3 p-4 transition-colors hover:bg-white/5">
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface-2 text-xs font-medium ring-1 ring-white/10">
                  {r.initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{r.guest}</span>
                    {r.vip && <StatusPill tone="gold">VIP</StatusPill>}
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {r.roomType} · Room {r.room} · ETA {r.eta}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </li>
            ))}
          </ul>
        </GlassPanel>

        {/* Room map */}
        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <div className="text-eyebrow">Room inventory</div>
              <h2 className="mt-1 font-display text-lg font-medium">Floor 4 · live status</h2>
            </div>
            <div className="flex gap-4 text-[10px] uppercase tracking-widest text-muted-foreground">
              <Legend color="var(--emerald)" label="Occupied" />
              <Legend color="rgba(255,255,255,0.15)" label="Ready" />
              <Legend color="var(--amber)" label="Dirty" />
              <Legend color="var(--danger)" label="OOO" />
            </div>
          </div>
          <div className="grid grid-cols-6 gap-2.5 md:grid-cols-8">
            {roomInventory.map((r) => (
              <div
                key={r.number}
                className={cn(
                  "group relative aspect-square cursor-pointer rounded-md p-2.5 ring-1 transition-all",
                  r.status === "occupied" && "bg-emerald-soft ring-emerald/30 hover:bg-emerald/25",
                  r.status === "vacant-ready" && "bg-white/[0.03] ring-white/10 hover:bg-white/[0.06]",
                  r.status === "vacant-dirty" && "bg-amber/10 ring-amber/30 hover:bg-amber/20",
                  r.status === "ooo" && "bg-danger/10 ring-danger/40 hover:bg-danger/20",
                )}
              >
                <div className="flex h-full flex-col justify-between">
                  <div
                    className={cn(
                      "text-[11px] font-semibold tabular-nums",
                      r.status === "occupied" && "text-emerald",
                      r.status === "vacant-ready" && "text-muted-foreground",
                      r.status === "vacant-dirty" && "text-amber",
                      r.status === "ooo" && "text-danger",
                    )}
                  >
                    {r.number}
                  </div>
                  <div className="text-[8px] uppercase tracking-wider text-muted-foreground/80">
                    {r.type}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </GlassPanel>

        {/* Housekeeping */}
        <GlassPanel className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <div className="text-eyebrow">Live queue</div>
              <h2 className="mt-1 font-display text-lg font-medium">Housekeeping</h2>
            </div>
            <button className="text-[10px] uppercase tracking-widest text-emerald hover:underline">
              Board
            </button>
          </div>
          <ul className="space-y-4">
            {housekeepingTasks.slice(0, 5).map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium">
                    {t.type} · <span className="text-muted-foreground">Room {t.room}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    {t.assignee} · {t.elapsed}
                  </div>
                </div>
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    t.status === "in-progress" && "bg-emerald animate-shimmer",
                    t.status === "pending" && "bg-amber",
                    t.status === "queued" && "bg-white/20",
                    t.status === "done" && "bg-white/40",
                  )}
                />
              </li>
            ))}
          </ul>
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
