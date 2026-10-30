import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { GlassWater, Loader2, WifiOff } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { markBarOrderServed, startPreparingBarOrder } from "@/lib/api/barOrders";
import { getBarDisplay, type BarTicket } from "@/lib/api/barOps";

// P5-01 - the Bartender's queue. Shows only what must be made: reference, where it is for, items, modifiers, notes and how long it has
// waited. No guest names, rooms or prices ever reach this screen (the server does not send them). Two moves, following the order's real
// states: New -> Being made -> Ready (served). If someone else already moved a ticket, the screen says so and refreshes. A bartender
// holding only this key cannot take payment, void or refund - those buttons do not exist here and the server refuses them anyway.
export const Route = createFileRoute("/dashboard/bar-display")({
  head: () => ({ meta: [{ title: "Bartender Queue" }, { name: "robots", content: "noindex" }] }),
  component: () => <BarDisplayPage />,
});

const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");
const HIGHLIGHT_KEY = "bar_queue_highlight_minutes";

function BarDisplayPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const [highlight, setHighlight] = useState(10);
  useEffect(() => { try { const v = Number(window.localStorage.getItem(HIGHLIGHT_KEY)); if (v > 0) setHighlight(v); } catch { /* storage unavailable: keep default */ } }, []);
  const changeHighlight = (v: number) => { setHighlight(v); try { window.localStorage.setItem(HIGHLIGHT_KEY, String(v)); } catch { /* ignore */ } };

  const q = useQuery({ queryKey: ["bar-display"], queryFn: getBarDisplay, enabled: isReady, refetchInterval: 10_000, refetchIntervalInBackground: false });
  const refresh = () => qc.invalidateQueries({ queryKey: ["bar-display"] });
  const move = useMutation({
    mutationFn: ({ id, to }: { id: string; to: "start" | "ready" }) => (to === "start" ? startPreparingBarOrder(id) : markBarOrderServed(id)),
    onSuccess: () => refresh(),
    onError: (e) => {
      toast.error(e instanceof ApiError && e.status === 409 ? "Someone else already moved this ticket. The screen has been refreshed." : errText(e));
      refresh();
    },
  });

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  // A failed OR paused refresh (the browser is offline) both mean the tickets may be out of date.
  const stale = (q.isError || q.fetchStatus === "paused") && q.data;
  const asOf = q.data ? new Date(q.data.asOf).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
  const tickets = q.data?.tickets ?? [];
  const fresh = tickets.filter((t) => t.status === "OPEN");
  const making = tickets.filter((t) => t.status === "PREPARING");

  const Card = ({ t, action }: { t: BarTicket; action: { label: string; to: "start" | "ready" } }) => {
    const late = t.waitingMinutes >= highlight;
    return (
      <li className={`rounded-xl border-2 bg-card p-3 ${late ? "border-destructive" : "border-hairline"}`} data-testid="ticket" data-status={t.status}>
        <div className="flex items-start justify-between gap-2">
          <div><div className="text-lg font-bold">#{t.ref} · {t.place}</div>{t.server && <div className="text-xs text-subtle">{t.server}</div>}</div>
          <div className={`text-right text-sm font-semibold tabular-nums ${late ? "text-destructive" : ""}`} data-testid="waiting">{t.waitingMinutes} min{late ? " · waiting long" : ""}</div>
        </div>
        {t.isOnHold && <p className="mt-1 rounded bg-amber-50 p-1.5 text-xs text-amber-900">On hold{t.holdReason ? `: ${t.holdReason}` : ""}</p>}
        <ul className="mt-2 grid gap-1">
          {t.lines.map((l) => (
            <li key={l.id} className="text-base"><b>{l.quantity} ×</b> {l.name}{l.variant ? ` (${l.variant})` : ""}
              {l.modifiers.length > 0 && <div className="pl-5 text-sm text-subtle">{l.modifiers.join(", ")}</div>}</li>
          ))}
        </ul>
        {t.notes && <p className="mt-2 rounded bg-primary-wash p-2 text-sm font-medium" data-testid="ticket-notes">Note: {t.notes}</p>}
        <button type="button" disabled={move.isPending || t.isOnHold} onClick={() => move.mutate({ id: t.id, to: action.to })} className="btn-primary mt-3 h-12 w-full text-base" data-testid={`ticket-${action.to}`}>{action.label}</button>
      </li>
    );
  };
  const col = (title: string, list: BarTicket[], action: { label: string; to: "start" | "ready" }, id: string) => (
    <section aria-labelledby={id} className="min-w-0">
      <h2 id={id} className="flex items-center justify-between text-sm font-semibold uppercase tracking-wide text-subtle">{title}<span className="rounded-full bg-stone px-2 py-0.5 text-xs" data-testid={`${id}-count`}>{list.length}</span></h2>
      <ul className="mt-2 grid gap-3">{list.map((t) => <Card key={t.id} t={t} action={action} />)}</ul>
      {list.length === 0 && <p className="mt-2 rounded-md bg-primary-wash p-3 text-sm text-subtle">None right now.</p>}
    </section>
  );

  return (
    <OpsShell brand="Hospitality" role={`Bartender · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3"><GlassWater className="h-5 w-5 text-primary" /><h1 className="font-sans text-2xl font-semibold tracking-tight">Bartender Queue</h1></div>
        <div className="text-xs text-subtle" data-testid="as-of">{q.data ? `Updated ${asOf}` : ""}</div>
      </div>
      {stale && <p role="alert" className="mt-3 flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900" data-testid="stale-banner"><WifiOff className="h-4 w-4" /> Cannot reach the server. These tickets are from {asOf} and may be out of date. <button className="underline" onClick={() => q.refetch()}>Try again</button></p>}
      <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">Highlight tickets older than
          <input type="number" min={1} max={120} value={highlight} onChange={(e) => changeHighlight(Math.max(1, Math.min(120, Number(e.target.value) || 10)))} className="h-10 w-16 rounded-md border border-hairline bg-background px-2" aria-label="Highlight after minutes" data-testid="highlight-minutes" /> minutes
        </label>
      </div>
      {q.isLoading ? <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
        : q.isError && !q.data ? <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="queue-error">{errText(q.error)} <button className="underline" onClick={() => q.refetch()}>Try again</button></p>
        : tickets.length === 0 ? <p className="mt-6 rounded-md bg-primary-wash p-6 text-center text-base" data-testid="queue-empty">No drinks waiting. New orders appear here by themselves.</p>
        : (
          <>
            <p className="mt-3 text-xs text-subtle">A tab that gets more drinks after it was served comes back here as a whole ticket - the screen does not mark which lines are new.</p>
            <div className="mt-3 grid gap-5 md:grid-cols-2" data-testid="queue-columns">
              {col("New", fresh, { label: "Start making", to: "start" }, "new")}
              {col("Being made", making, { label: "Drinks ready", to: "ready" }, "making")}
            </div>
          </>
        )}
    </OpsShell>
  );
}
