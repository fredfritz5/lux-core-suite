import { createFileRoute } from "@tanstack/react-router";
import { Filter, Plus } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
import { currency, reservations, type ReservationStatus } from "@/lib/mock-data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/reservations")({
  component: Reservations,
});

const toneMap: Record<ReservationStatus, "emerald" | "gold" | "amber" | "danger" | "muted"> = {
  confirmed: "gold",
  arrived: "emerald",
  "in-house": "emerald",
  departed: "muted",
  cancelled: "danger",
  "no-show": "danger",
};

function Reservations() {
  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Front office"
        title="Reservations"
        description="All bookings across every channel. Filter by status, source or arrival window."
        actions={
          <>
            <PrimaryButton variant="ghost" size="sm">
              <Filter className="h-3.5 w-3.5" /> Filter
            </PrimaryButton>
            <PrimaryButton variant="emerald" size="sm">
              <Plus className="h-3.5 w-3.5" /> New reservation
            </PrimaryButton>
          </>
        }
      />

      <div className="grid gap-3 md:grid-cols-4">
        {[
          { label: "Arriving today", value: "18" },
          { label: "In-house", value: "112" },
          { label: "Departing today", value: "24" },
          { label: "Awaiting deposit", value: "3" },
        ].map((s) => (
          <GlassPanel key={s.label} className="p-4">
            <div className="text-eyebrow">{s.label}</div>
            <div className="mt-1 font-display text-2xl font-medium tabular-nums">{s.value}</div>
          </GlassPanel>
        ))}
      </div>

      <GlassPanel className="mt-8 overflow-hidden">
        <div className="flex items-center gap-2 border-b border-white/5 p-4">
          <div className="flex gap-1 rounded-md bg-white/5 p-1 ring-1 ring-white/10">
            {["All", "Arrivals", "In-house", "Departures", "Cancelled"].map((tab, i) => (
              <button
                key={tab}
                className={cn(
                  "rounded px-3 py-1 text-[11px] font-medium",
                  i === 0 ? "bg-white/10 text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab}
              </button>
            ))}
          </div>
          <div className="ml-auto text-[10px] uppercase tracking-widest text-muted-foreground">
            {reservations.length} results
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                <th className="w-8 px-4 py-3">
                  <input type="checkbox" className="accent-emerald" />
                </th>
                <th className="px-4 py-3">Guest</th>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3">Room</th>
                <th className="px-4 py-3">Arrival</th>
                <th className="px-4 py-3">Departure</th>
                <th className="px-4 py-3">Nights</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {reservations.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-white/5">
                  <td className="px-4 py-3">
                    <input type="checkbox" className="accent-emerald" />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-surface-2 text-[10px] font-medium ring-1 ring-white/10">
                        {r.initials}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 font-medium">
                          {r.guest} {r.vip && <StatusPill tone="gold">VIP</StatusPill>}
                        </div>
                        <div className="text-[11px] text-muted-foreground">{r.roomType}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">{r.code}</td>
                  <td className="px-4 py-3 font-medium">{r.room}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.arrival}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.departure}</td>
                  <td className="px-4 py-3 tabular-nums">{r.nights}</td>
                  <td className="px-4 py-3 text-muted-foreground">{r.source}</td>
                  <td className="px-4 py-3">
                    <StatusPill tone={toneMap[r.status]}>{r.status.replace("-", " ")}</StatusPill>
                  </td>
                  <td className="px-4 py-3 text-right font-display tabular-nums">{currency(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-white/5 p-4 text-[11px] text-muted-foreground">
          <span>Showing 1–{reservations.length} of 342</span>
          <div className="flex gap-1">
            <button className="rounded border border-white/10 px-2 py-1 hover:bg-white/5">‹</button>
            <button className="rounded border border-white/10 bg-white/5 px-2 py-1">1</button>
            <button className="rounded border border-white/10 px-2 py-1 hover:bg-white/5">2</button>
            <button className="rounded border border-white/10 px-2 py-1 hover:bg-white/5">3</button>
            <button className="rounded border border-white/10 px-2 py-1 hover:bg-white/5">›</button>
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}
