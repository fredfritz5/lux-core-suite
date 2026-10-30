import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LayoutGrid, Loader2, WifiOff } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCanAny } from "@/hooks/use-capabilities";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { getServiceFloor, setTableServiceStatus, type FloorTable, type TableStatus } from "@/lib/api/restaurantOps";

// P4-03 - Tables and service floor for hosts and captains. Shows which tables are free, seated or being cleaned, who is serving
// them and how long their orders have been open. A table's colour is its SEATING state only: it never says whether the bill was
// paid (that is the cashier's screen), and a table with an unsettled order cannot be marked free. No guest names or money here.
export const Route = createFileRoute("/dashboard/floor")({
  head: () => ({ meta: [{ title: "Tables & Floor" }, { name: "robots", content: "noindex" }] }),
  component: () => <FloorPage />,
});

const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");
const LABEL: Record<TableStatus, string> = { AVAILABLE: "Free", OCCUPIED: "Seated", RESERVED: "Reserved", CLEANING: "Being cleaned", OUT_OF_SERVICE: "Out of service" };
const TONE: Record<TableStatus, string> = {
  AVAILABLE: "border-emerald-500 bg-emerald-50", OCCUPIED: "border-primary bg-primary-wash", RESERVED: "border-amber-500 bg-amber-50", CLEANING: "border-hairline bg-stone", OUT_OF_SERVICE: "border-hairline bg-stone opacity-60",
};
const NEXT: Record<TableStatus, { to: Exclude<TableStatus, "OUT_OF_SERVICE">; label: string }[]> = {
  AVAILABLE: [{ to: "RESERVED", label: "Hold for a booking" }, { to: "OCCUPIED", label: "Seat guests" }],
  RESERVED: [{ to: "OCCUPIED", label: "Seat guests" }, { to: "AVAILABLE", label: "Release" }],
  OCCUPIED: [{ to: "AVAILABLE", label: "Mark free" }],
  CLEANING: [{ to: "AVAILABLE", label: "Ready for guests" }],
  OUT_OF_SERVICE: [],
};

function FloorPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const canChange = useCanAny("restaurant.tables.manage", "restaurant.reservations.manage", "kitchen_manage");
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<"ALL" | TableStatus>("ALL");
  const q = useQuery({ queryKey: ["floor"], queryFn: getServiceFloor, enabled: isReady, refetchInterval: 15_000, refetchIntervalInBackground: false });
  const change = useMutation({
    mutationFn: ({ t, to }: { t: FloorTable; to: Exclude<TableStatus, "OUT_OF_SERVICE"> }) => setTableServiceStatus(t.id, to, t.status),
    onSuccess: () => { toast.success("Table updated"); setOpen(null); qc.invalidateQueries({ queryKey: ["floor"] }); },
    onError: (e) => { toast.error(errText(e)); qc.invalidateQueries({ queryKey: ["floor"] }); },
  });

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  const tables = (q.data?.tables ?? []).filter((t) => filter === "ALL" || t.status === filter);
  const counts = (q.data?.tables ?? []).reduce<Record<string, number>>((m, t) => ({ ...m, [t.status]: (m[t.status] ?? 0) + 1 }), {});
  const asOf = q.data ? new Date(q.data.asOf).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";

  return (
    <OpsShell brand="Hospitality" role={`Floor · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3"><LayoutGrid className="h-5 w-5 text-primary" /><h1 className="font-sans text-2xl font-semibold tracking-tight">Tables &amp; Floor</h1></div>
      {(q.isError || q.fetchStatus === "paused") && q.data && <p role="alert" className="mt-3 flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900" data-testid="stale-banner"><WifiOff className="h-4 w-4" />Cannot reach the server. This is how the floor looked at {asOf}.</p>}
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter tables" data-testid="floor-summary">
        <button type="button" onClick={() => setFilter("ALL")} className={filter === "ALL" ? "btn-primary h-10 px-3 text-sm" : "btn-ghost h-10 px-3 text-sm"}>All {q.data?.tables.length ?? 0}</button>
        {(Object.keys(LABEL) as TableStatus[]).map((s) => <button key={s} type="button" onClick={() => setFilter(s)} className={filter === s ? "btn-primary h-10 px-3 text-sm" : "btn-ghost h-10 px-3 text-sm"} data-testid={`filter-${s}`}>{LABEL[s]} {counts[s] ?? 0}</button>)}
      </div>

      {q.isLoading ? <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
        : q.isError && !q.data ? <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="floor-error">{errText(q.error)} <button className="underline" onClick={() => q.refetch()}>Try again</button></p>
        : (q.data?.tables.length ?? 0) === 0 ? <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="floor-empty">No tables are set up. This restaurant can still take counter and takeaway orders from the Order Pad.</p>
        : (
          <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_260px]">
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4" data-testid="tables">
              {tables.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setOpen(open === t.id ? null : t.id)} aria-expanded={open === t.id} data-testid={`floor-${t.name}`} className={`w-full rounded-xl border-2 p-3 text-left ${TONE[t.status]}`}>
                    <div className="flex items-center justify-between"><span className="text-lg font-bold">{t.name}</span><span className="text-xs text-subtle">{t.capacity} seats</span></div>
                    <div className="text-sm font-medium" data-testid="table-status">{LABEL[t.status]}</div>
                    <div className="text-xs text-subtle">{t.area}{t.areaServer ? ` · ${t.areaServer}` : ""}</div>
                    {t.openOrders.length > 0 && <div className="mt-1 text-xs">{t.openOrders.length} open order{t.openOrders.length > 1 ? "s" : ""} · {Math.max(...t.openOrders.map((o) => o.ageMinutes))} min</div>}
                    {t.nextBooking && <div className="text-xs">Booking {new Date(t.nextBooking.startsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {t.nextBooking.partySize}</div>}
                  </button>
                  {open === t.id && (
                    <div className="mt-2 rounded-lg border border-hairline bg-card p-3 text-sm" data-testid="table-detail">
                      {t.openOrders.length === 0 ? <p className="text-subtle">No open orders.</p> : (
                        <ul className="grid gap-1">{t.openOrders.map((o) => <li key={o.id}>#{o.ref} · {o.status.toLowerCase()}{o.isOnHold ? " (on hold)" : ""} · {o.items} item(s){o.server ? ` · ${o.server}` : ""} · {o.ageMinutes} min</li>)}</ul>
                      )}
                      {t.openOrders.length > 0 && <p className="mt-2 text-xs text-subtle">This table has an unsettled order, so it cannot be marked free. Payment is taken at the cashier.</p>}
                      {canChange && NEXT[t.status].length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {NEXT[t.status].map((n) => (
                            <button key={n.to} type="button" disabled={change.isPending || ((n.to === "AVAILABLE") && t.openOrders.length > 0)} onClick={() => change.mutate({ t, to: n.to })} className="btn-ghost h-11 px-3 text-sm" data-testid={`set-${n.to}`}>{n.label}</button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <aside aria-label="Waiter workload">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-subtle">Open orders per waiter</h2>
              {(q.data?.workload.length ?? 0) === 0 ? <p className="mt-2 text-sm text-subtle" data-testid="no-workload">No open orders right now.</p> : (
                <ul className="mt-2 divide-y divide-hairline rounded-lg border border-hairline bg-card" data-testid="workload">
                  {q.data!.workload.map((w) => <li key={w.name} className="flex justify-between px-3 py-2 text-sm"><span>{w.name}</span><b className="tabular-nums">{w.open}</b></li>)}
                </ul>
              )}
            </aside>
          </div>
        )}
    </OpsShell>
  );
}
