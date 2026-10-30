import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChefHat, Loader2, WifiOff } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCanAny } from "@/hooks/use-capabilities";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { markDelivered, markReady, startPreparing } from "@/lib/api/kitchen";
import { getKitchenDisplay, type KitchenTicket } from "@/lib/api/restaurantOps";

// P4-02 - the Kitchen Display. Shows only what the kitchen needs to cook: order number, table/type, items, modifiers, notes and
// how long it has been waiting. No guest names, rooms or prices ever reach this screen (the server does not send them). A worker
// assigned to stations sees only their stations' lines. Moves follow the order's real states: New -> Preparing -> Ready ->
// handed over. If someone else already moved a ticket, the screen says so and refreshes instead of pretending it worked.
export const Route = createFileRoute("/dashboard/kds")({
  head: () => ({ meta: [{ title: "Kitchen Display" }, { name: "robots", content: "noindex" }] }),
  component: () => <KitchenDisplayPage />,
});

const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");
const TYPE_TEXT: Record<string, string> = { DINE_IN: "Dine in", TAKEAWAY: "Takeaway", COUNTER: "Counter", ROOM_SERVICE: "Room service" };
const HIGHLIGHT_KEY = "kds_highlight_minutes";

function useHighlightMinutes() {
  const [m, setM] = useState(15);
  useEffect(() => { try { const v = Number(window.localStorage.getItem(HIGHLIGHT_KEY)); if (v > 0) setM(v); } catch { /* storage unavailable: keep default */ } }, []);
  const set = (v: number) => { setM(v); try { window.localStorage.setItem(HIGHLIGHT_KEY, String(v)); } catch { /* ignore */ } };
  return [m, set] as const;
}

function KitchenDisplayPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const canDeliver = useCanAny("kitchen.orders.progress");
  const [highlight, setHighlight] = useHighlightMinutes();
  const [station, setStation] = useState("ALL");
  const q = useQuery({ queryKey: ["kds"], queryFn: getKitchenDisplay, enabled: isReady, refetchInterval: 10_000, refetchIntervalInBackground: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ["kds"] });

  const move = useMutation({
    mutationFn: ({ id, to }: { id: string; to: "start" | "ready" | "handed" }) => (to === "start" ? startPreparing(id) : to === "ready" ? markReady(id) : markDelivered(id)),
    onSuccess: () => refresh(),
    onError: (e) => {
      toast.error(e instanceof ApiError && e.status === 409 ? "Someone else already moved this ticket. The screen has been refreshed." : errText(e));
      refresh();
    },
  });

  const tickets = useMemo(() => {
    const all = q.data?.tickets ?? [];
    return station === "ALL" ? all : all.map((t) => ({ ...t, lines: t.lines.filter((l) => l.station === station) })).filter((t) => t.lines.length > 0);
  }, [q.data, station]);
  const by = (s: KitchenTicket["status"]) => tickets.filter((t) => t.status === s);

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;

  // A failed OR paused refresh (the browser is offline) both mean the tickets may be out of date.
  const stale = (q.isError || q.fetchStatus === "paused") && q.data;
  const asOf = q.data ? new Date(q.data.asOf).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";

  const Card = ({ t, action }: { t: KitchenTicket; action: null | { label: string; to: "start" | "ready" | "handed" } }) => {
    const late = t.waitingMinutes >= highlight && t.status !== "READY";
    return (
      <li className={`rounded-xl border-2 bg-card p-3 ${late ? "border-destructive" : "border-hairline"}`} data-testid="ticket" data-status={t.status}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-lg font-bold">#{t.ref} · {t.table ? `Table ${t.table}` : TYPE_TEXT[t.orderType] ?? t.orderType}</div>
            <div className="text-xs text-subtle">{TYPE_TEXT[t.orderType] ?? t.orderType}{t.server ? ` · ${t.server}` : ""}</div>
          </div>
          <div className={`text-right text-sm font-semibold tabular-nums ${late ? "text-destructive" : ""}`} data-testid="waiting">{t.waitingMinutes} min{late ? " · waiting long" : ""}</div>
        </div>
        {t.isOnHold && <p className="mt-1 rounded bg-amber-50 p-1.5 text-xs text-amber-900">On hold{t.holdReason ? `: ${t.holdReason}` : ""}</p>}
        <ul className="mt-2 grid gap-1">
          {t.lines.map((l) => (
            <li key={l.id} className="text-base">
              <b>{l.quantity} ×</b> {l.name}{l.variant ? ` (${l.variant})` : ""}
              {l.modifiers.length > 0 && <div className="pl-5 text-sm text-subtle">{l.modifiers.join(", ")}</div>}
              {l.station && <span className="ml-2 rounded bg-stone px-1.5 py-0.5 text-[10px] uppercase tracking-wide">{l.station}</span>}
            </li>
          ))}
        </ul>
        {t.notes && <p className="mt-2 rounded bg-primary-wash p-2 text-sm font-medium" data-testid="ticket-notes">Note: {t.notes}</p>}
        {action && (
          <button type="button" disabled={move.isPending || t.isOnHold} onClick={() => move.mutate({ id: t.id, to: action.to })} className="btn-primary mt-3 h-12 w-full text-base" data-testid={`ticket-${action.to}`}>
            {action.label}
          </button>
        )}
      </li>
    );
  };

  const col = (title: string, list: KitchenTicket[], action: null | { label: string; to: "start" | "ready" | "handed" }, id: string) => (
    <section aria-labelledby={id} className="min-w-0">
      <h2 id={id} className="flex items-center justify-between text-sm font-semibold uppercase tracking-wide text-subtle">{title}<span className="rounded-full bg-stone px-2 py-0.5 text-xs" data-testid={`${id}-count`}>{list.length}</span></h2>
      <ul className="mt-2 grid gap-3">{list.map((t) => <Card key={t.id} t={t} action={action} />)}</ul>
      {list.length === 0 && <p className="mt-2 rounded-md bg-primary-wash p-3 text-sm text-subtle">None right now.</p>}
    </section>
  );

  return (
    <OpsShell brand="Hospitality" role={`Kitchen · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><ChefHat className="h-5 w-5 text-primary" /><h1 className="font-sans text-2xl font-semibold tracking-tight">Kitchen Display</h1></div>
        <div className="text-xs text-subtle" data-testid="as-of">{q.data ? `Updated ${asOf}` : ""}</div>
      </div>
      {stale && (
        <p role="alert" className="mt-3 flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900" data-testid="stale-banner">
          <WifiOff className="h-4 w-4" /> Cannot reach the server. These tickets are from {asOf} and may be out of date. <button className="underline" onClick={() => q.refetch()}>Try again</button>
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        {q.data && q.data.stations.length > 0 && (
          <label className="flex items-center gap-2">Station
            <select value={station} onChange={(e) => setStation(e.target.value)} className="h-10 rounded-md border border-hairline bg-background px-2" data-testid="station-filter">
              <option value="ALL">All stations</option>
              {q.data.stations.map((s) => <option key={s.id} value={s.name}>{s.name}</option>)}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2">Highlight tickets older than
          <input type="number" min={1} max={120} value={highlight} onChange={(e) => setHighlight(Math.max(1, Math.min(120, Number(e.target.value) || 15)))} className="h-10 w-16 rounded-md border border-hairline bg-background px-2" aria-label="Highlight after minutes" data-testid="highlight-minutes" /> minutes
        </label>
        {q.data?.scopedToMyStations && <span className="rounded bg-stone px-2 py-1 text-xs">Showing your stations only</span>}
      </div>

      {q.isLoading ? (
        <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
      ) : q.isError && !q.data ? (
        <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="kds-error">{errText(q.error)} <button className="underline" onClick={() => q.refetch()}>Try again</button></p>
      ) : tickets.length === 0 ? (
        <p className="mt-6 rounded-md bg-primary-wash p-6 text-center text-base" data-testid="kds-empty">No orders waiting. New orders appear here by themselves.</p>
      ) : (
        <div className="mt-4 grid gap-5 md:grid-cols-3" data-testid="kds-columns">
          {col("New", by("PENDING"), { label: "Start cooking", to: "start" }, "new")}
          {col("Preparing", by("PREPARING"), { label: "Mark ready", to: "ready" }, "preparing")}
          {col("Ready", by("READY"), canDeliver ? { label: "Handed to server", to: "handed" } : null, "ready")}
        </div>
      )}
    </OpsShell>
  );
}
