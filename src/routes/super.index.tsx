import { createFileRoute } from "@tanstack/react-router";
import { CheckCircle2, TrendingUp } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { KpiCard } from "@/components/hospitality/kpi-card";
import { PageHeader } from "@/components/hospitality/app-shell";
import { StatusPill } from "@/components/hospitality/status-pill";
import { currency, platformStats, tenants } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/super/")({
  component: SuperOverview,
});

const services = [
  { name: "API Gateway", uptime: 99.99, region: "eu-west-1", status: "operational" },
  { name: "Booking Engine", uptime: 99.98, region: "multi", status: "operational" },
  { name: "PMS Sync", uptime: 99.94, region: "multi", status: "operational" },
  { name: "Payments", uptime: 100, region: "us-east-1", status: "operational" },
  { name: "OTA Channel Manager", uptime: 99.71, region: "eu-west-1", status: "degraded" },
  { name: "Reports Warehouse", uptime: 99.99, region: "eu-west-1", status: "operational" },
];

const activity = [
  { t: "08:41", msg: "Aurelia Hotel Group upgraded to Enterprise (24 properties)", tone: "emerald" },
  { t: "08:36", msg: "OTA Channel Manager latency spike · investigating", tone: "amber" },
  { t: "08:22", msg: "Nordic Fjord Lodges added property #10 (Bergen)", tone: "muted" },
  { t: "07:58", msg: "Serengeti Camps — payment past due · dunning cycle 2", tone: "danger" },
  { t: "07:14", msg: "System-wide deploy v4.2.14 · zero downtime", tone: "muted" },
] as const;

function SuperOverview() {
  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Platform · Internal"
        title="Operator console"
        description="The nerve center of Hospitality Core. Tenants, revenue, reliability — everything you need to run the platform."
      />

      <div className="grid gap-5 md:grid-cols-4">
        <KpiCard label="Active tenants" value={platformStats.activeTenants.toString()} delta={3.2} hint="+7 this week" />
        <KpiCard label="Properties" value={platformStats.properties.toLocaleString()} delta={2.1} />
        <KpiCard label="MRR" value={currency(platformStats.mrr, { compact: true })} delta={8.6} accent="gold" hint="ARR $5.8M" />
        <KpiCard label="Platform uptime" value={`${platformStats.uptime}%`} delta={0} hint="30-day rolling" />
      </div>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <GlassPanel className="p-6 xl:col-span-2">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <div className="text-eyebrow">Tenants</div>
              <h2 className="mt-1 font-display text-xl font-medium">Recent activity</h2>
            </div>
            <button className="text-[10px] uppercase tracking-widest text-emerald hover:underline">
              All tenants →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="py-3">Tenant</th>
                  <th className="py-3">Plan</th>
                  <th className="py-3">Properties</th>
                  <th className="py-3">MRR</th>
                  <th className="py-3">Health</th>
                  <th className="py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {tenants.map((t) => (
                  <tr key={t.id} className="transition-colors hover:bg-white/5">
                    <td className="py-3 font-medium">{t.name}</td>
                    <td className="py-3 text-muted-foreground">{t.plan}</td>
                    <td className="py-3 tabular-nums">{t.properties}</td>
                    <td className="py-3 font-display tabular-nums">{currency(t.mrr)}</td>
                    <td className="py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1 w-16 overflow-hidden rounded-full bg-white/5">
                          <div
                            className={cn(
                              "h-full",
                              t.health >= 90 ? "bg-emerald" : t.health >= 75 ? "bg-amber" : "bg-danger",
                            )}
                            style={{ width: `${t.health}%` }}
                          />
                        </div>
                        <span className="w-8 text-right text-xs text-muted-foreground tabular-nums">
                          {t.health}
                        </span>
                      </div>
                    </td>
                    <td className="py-3">
                      <StatusPill
                        tone={
                          t.status === "active"
                            ? "emerald"
                            : t.status === "trial"
                              ? "gold"
                              : "danger"
                        }
                      >
                        {t.status}
                      </StatusPill>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </GlassPanel>

        <GlassPanel className="p-6">
          <div className="mb-5">
            <div className="text-eyebrow">Live</div>
            <h2 className="mt-1 font-display text-lg font-medium">Activity feed</h2>
          </div>
          <ul className="space-y-4">
            {activity.map((a, i) => (
              <li key={i} className="flex gap-3">
                <span
                  className={cn(
                    "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                    a.tone === "emerald" && "bg-emerald",
                    a.tone === "amber" && "bg-amber",
                    a.tone === "danger" && "bg-danger",
                    a.tone === "muted" && "bg-white/30",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs leading-relaxed text-foreground/90">{a.msg}</div>
                  <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">{a.t}</div>
                </div>
              </li>
            ))}
          </ul>
        </GlassPanel>

        <GlassPanel className="p-6 xl:col-span-3">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <div className="text-eyebrow">Reliability</div>
              <h2 className="mt-1 font-display text-lg font-medium">System health</h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-emerald">
              <CheckCircle2 className="h-4 w-4" /> All critical services operational
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {services.map((s) => (
              <div
                key={s.name}
                className="flex items-center justify-between rounded-md border border-white/5 bg-white/[0.02] p-4"
              >
                <div>
                  <div className="text-sm font-medium">{s.name}</div>
                  <div className="mt-0.5 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                    {s.region}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-display text-lg tabular-nums">{s.uptime}%</div>
                  <div
                    className={cn(
                      "flex items-center justify-end gap-1 text-[10px] uppercase tracking-wider",
                      s.status === "operational" ? "text-emerald" : "text-amber",
                    )}
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        s.status === "operational" ? "bg-emerald animate-shimmer" : "bg-amber",
                      )}
                    />
                    {s.status}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </GlassPanel>
      </div>
    </div>
  );
}

// Silence unused import warning; TrendingUp reserved for future
void TrendingUp;
