import { useMemo } from "react";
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
import { listProperties, listRooms } from "@/lib/api/tenants";
import { listPayments } from "@/lib/api/payments";
import { getDashboardReport } from "@/lib/api/reports";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/owner/")({
  component: OwnerDashboard,
});

const SOURCE_COLORS: Record<string, string> = {
  DIRECT: "var(--emerald)",
  WALK_IN: "var(--gold)",
  EXTERNAL_CHANNEL: "oklch(0.55 0.15 250)",
};

function OwnerDashboard() {
  // Deliberately unscoped by property — this is the cross-portfolio view,
  // the one place a multi-property owner is meant to see every property
  // side by side (broken out per-property in the table below).
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties });
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: () => listRooms() });
  const payments = useQuery({ queryKey: ["payments"], queryFn: () => listPayments() });
  const report = useQuery({ queryKey: ["reports", "dashboard"], queryFn: () => getDashboardReport() });

  const isLoading = properties.isLoading || rooms.isLoading || payments.isLoading || report.isLoading;

  const rows = useMemo(() => {
    return (properties.data ?? []).map((p) => {
      const propertyRooms = (rooms.data ?? []).filter((r) => r.propertyId === p.id);
      const occupied = propertyRooms.filter((r) => r.status === "OCCUPIED").length;
      const revenue = (payments.data ?? [])
        .filter((pay) => pay.status === "COMPLETED" && pay.reservation?.propertyId === p.id)
        .reduce((sum, pay) => sum + Number(pay.amount), 0);
      return {
        property: p,
        rooms: propertyRooms.length,
        occupancy: propertyRooms.length > 0 ? (occupied / propertyRooms.length) * 100 : 0,
        revenue,
      };
    });
  }, [properties.data, rooms.data, payments.data]);

  const totalRooms = rooms.data?.length ?? 0;
  const totalRevenue = rows.reduce((sum, r) => sum + r.revenue, 0);
  const avgOccupancy = report.data?.occupancy ?? 0;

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
        eyebrow="Executive"
        title="Portfolio overview"
        description={`${properties.data?.length ?? 0} properties · ${totalRooms} rooms. Everything you need to run the portfolio.`}
      />

      <div className="grid gap-5 md:grid-cols-4">
        <KpiCard label="Properties" value={(properties.data?.length ?? 0).toString()} />
        <KpiCard label="Rooms in inventory" value={totalRooms.toString()} />
        <KpiCard label="Blended occupancy" value={`${avgOccupancy}%`} progress={avgOccupancy} />
        <KpiCard label="Portfolio revenue" value={currency(totalRevenue, { compact: true })} accent="gold" />
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-6">
            <div className="text-eyebrow">Portfolio revenue</div>
            <h2 className="mt-1 font-display text-xl font-medium tracking-tight">Completed payments · last 7 days</h2>
          </div>
          <div className="h-72">
            {report.data && report.data.revenueByDay.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.data.revenueByDay} margin={{ left: -20, right: 8, top: 8, bottom: 0 }}>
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
          {report.data && report.data.bookingSources.length > 0 ? (
            <>
              <div className="h-48">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={report.data.bookingSources}
                      dataKey="count"
                      nameKey="source"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={2}
                    >
                      {report.data.bookingSources.map((s) => (
                        <Cell key={s.source} fill={SOURCE_COLORS[s.source] ?? "var(--muted)"} strokeWidth={2} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="mt-4 space-y-2">
                {report.data.bookingSources.map((s) => (
                  <li key={s.source} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ background: SOURCE_COLORS[s.source] ?? "var(--muted)" }}
                      />
                      {s.source.replace("_", " ")}
                    </span>
                    <span className="text-muted-foreground tabular-nums">{s.count}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">No reservations yet.</p>
          )}
        </GlassPanel>
      </div>

      <GlassPanel className="mt-8 overflow-hidden">
        <div className="border-b border-white/5 p-6">
          <div className="text-eyebrow">Property performance</div>
          <h2 className="mt-1 font-display text-xl font-medium">Live</h2>
        </div>
        {rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No properties yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-6 py-3">Property</th>
                  <th className="px-6 py-3">Rooms</th>
                  <th className="px-6 py-3">Occupancy</th>
                  <th className="px-6 py-3 text-right">Revenue collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {rows.map(({ property: p, rooms: roomCount, occupancy, revenue }) => (
                  <tr key={p.id} className="transition-colors hover:bg-white/5">
                    <td className="px-6 py-4 font-medium">{p.name}</td>
                    <td className="px-6 py-4 tabular-nums">{roomCount}</td>
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <div className="h-1 w-24 overflow-hidden rounded-full bg-white/5">
                          <div className="h-full bg-emerald" style={{ width: `${occupancy}%` }} />
                        </div>
                        <span className="w-12 tabular-nums text-muted-foreground">{occupancy.toFixed(1)}%</span>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-right font-display tabular-nums">
                      {currency(revenue, { compact: true })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
