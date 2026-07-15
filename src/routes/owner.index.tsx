import { createFileRoute } from "@tanstack/react-router";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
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
import { bookingSources, currency, properties, revenueByDay } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/owner/")({
  component: OwnerDashboard,
});

function OwnerDashboard() {
  const totalRooms = properties.reduce((a, b) => a + b.rooms, 0);
  const avgOccupancy = properties.reduce((a, b) => a + b.occupancy, 0) / properties.length;
  const totalRevenue = properties.reduce((a, b) => a + b.revenue, 0);

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Executive · Q4"
        title="Portfolio overview"
        description="5 properties · 568 rooms · 4 markets. Everything you need to run the collection this quarter."
      />

      <div className="grid gap-5 md:grid-cols-4">
        <KpiCard label="Properties" value="5" hint="Across 4 countries" />
        <KpiCard label="Rooms in inventory" value={totalRooms.toString()} delta={0} hint="+28 vs. LY" />
        <KpiCard label="Blended occupancy" value={`${avgOccupancy.toFixed(1)}%`} delta={4.2} progress={avgOccupancy} />
        <KpiCard
          label="Portfolio revenue"
          value={currency(totalRevenue, { compact: true })}
          delta={7.4}
          accent="gold"
          hint="Trailing 30 days"
        />
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-6 flex items-start justify-between">
            <div>
              <div className="text-eyebrow">Portfolio revenue</div>
              <h2 className="mt-1 font-display text-xl font-medium tracking-tight">Rooms sold · daily</h2>
            </div>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={revenueByDay} margin={{ left: -20, right: 8, top: 8, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis dataKey="day" stroke="rgba(255,255,255,0.35)" fontSize={10} tickLine={false} axisLine={false} />
                <YAxis stroke="rgba(255,255,255,0.35)" fontSize={10} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{
                    background: "oklch(0.19 0.035 260)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="rooms" fill="var(--emerald)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </GlassPanel>

        <GlassPanel className="p-6">
          <div className="mb-6">
            <div className="text-eyebrow">Channel mix</div>
            <h2 className="mt-1 font-display text-lg font-medium">Booking sources</h2>
          </div>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={bookingSources} dataKey="value" innerRadius={50} outerRadius={80} paddingAngle={2}>
                  {bookingSources.map((s) => (
                    <Cell key={s.name} fill={s.color} stroke="var(--navy-deep)" strokeWidth={2} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-4 space-y-2">
            {bookingSources.map((s) => (
              <li key={s.name} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
                  {s.name}
                </span>
                <span className="text-muted-foreground tabular-nums">{s.value}%</span>
              </li>
            ))}
          </ul>
        </GlassPanel>
      </div>

      <GlassPanel className="mt-8 overflow-hidden">
        <div className="border-b border-white/5 p-6">
          <div className="text-eyebrow">Property performance</div>
          <h2 className="mt-1 font-display text-xl font-medium">Trailing 30 days</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                <th className="px-6 py-3">Property</th>
                <th className="px-6 py-3">Rooms</th>
                <th className="px-6 py-3">Occupancy</th>
                <th className="px-6 py-3">Revenue (30d)</th>
                <th className="px-6 py-3 text-right">Δ vs LY</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {properties.map((p) => (
                <tr key={p.id} className="transition-colors hover:bg-white/5">
                  <td className="px-6 py-4">
                    <div className="font-medium">{p.name}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">{p.city}</div>
                  </td>
                  <td className="px-6 py-4 tabular-nums">{p.rooms}</td>
                  <td className="px-6 py-4">
                    <div className="flex items-center gap-3">
                      <div className="h-1 w-24 overflow-hidden rounded-full bg-white/5">
                        <div className="h-full bg-emerald" style={{ width: `${p.occupancy}%` }} />
                      </div>
                      <span className="w-12 tabular-nums text-muted-foreground">
                        {p.occupancy.toFixed(1)}%
                      </span>
                    </div>
                  </td>
                  <td className="px-6 py-4 font-display tabular-nums">
                    {currency(p.revenue, { compact: true })}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <span
                      className={cn(
                        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums",
                        p.delta >= 0 ? "bg-emerald-soft text-emerald" : "bg-danger/15 text-danger",
                      )}
                    >
                      {p.delta >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                      {p.delta > 0 ? "+" : ""}
                      {p.delta}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassPanel>
    </div>
  );
}
