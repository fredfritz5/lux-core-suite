import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { GlassWater, Loader2, Minus, Pause, Play, Plus, Search, ShoppingBag } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { addItemsToBarOrder, createBarOrder, holdBarOrder, listOpenBarOrders, resumeBarOrder, type BarOrder } from "@/lib/api/barOrders";
import { listDrinks, type BarDrink, type BarModifier } from "@/lib/api/barDrinks";
import { listTables } from "@/lib/api/bar";
import { newRequestKey } from "@/lib/api/restaurantOps";
import { currency } from "@/lib/format";

// P5-02 - the Bar Waiter's Order Pad: the same task-first pattern as the Restaurant's, on the Bar's own order engine. Pick a table (or the
// counter), tap drinks, send to the bar. A waiter sees only the orders they took (the server decides that from the session). Sending and
// adding to an open tab are idempotent: one intention carries one key, so a double tap or a retry after a lost response never duplicates.
export const Route = createFileRoute("/dashboard/bar-pad")({
  head: () => ({ meta: [{ title: "Bar Order Pad" }, { name: "robots", content: "noindex" }] }),
  component: () => <BarPadPage />,
});

interface Line { key: string; drink: BarDrink; quantity: number; modifierIds: string[] }
type Where = { kind: "COUNTER" } | { kind: "TABLE"; tableId: string };

const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");
const STATUS_TEXT: Record<string, string> = { OPEN: "Sent to the bar", PREPARING: "Being made", SERVED: "Ready - served", PAID: "Paid", CANCELLED: "Cancelled", VOIDED: "Voided" };
const groupsOf = (d: BarDrink) => (d.modifierLinks ?? []).map((l) => l.modifierGroup).filter((g) => g.isActive);
const lineTotal = (l: Line) => {
  const mods = groupsOf(l.drink).flatMap((g) => g.modifiers).filter((m) => l.modifierIds.includes(m.id)).reduce((s, m) => s + Number(m.priceDelta), 0);
  return (Number(l.drink.price) + mods) * l.quantity;
};

function BarPadPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const drinks = useQuery({ queryKey: ["barpad-drinks"], queryFn: () => listDrinks(), enabled: isReady });
  const tables = useQuery({ queryKey: ["barpad-tables"], queryFn: () => listTables(), enabled: isReady, retry: false, staleTime: 60_000 });
  const orders = useQuery({ queryKey: ["barpad-orders"], queryFn: () => listOpenBarOrders(), enabled: isReady, refetchInterval: 20_000 });

  const [tab, setTab] = useState<"new" | "mine">("new");
  const [cat, setCat] = useState("ALL");
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [where, setWhere] = useState<Where>({ kind: "COUNTER" });
  const [notes, setNotes] = useState("");
  const [addTo, setAddTo] = useState<BarOrder | null>(null);
  const [picking, setPicking] = useState<BarDrink | null>(null);
  const [pickIds, setPickIds] = useState<string[]>([]);
  const sent = useRef<{ sig: string; key: string } | null>(null);

  const list = useMemo(() => (drinks.data ?? []).filter((d) => d.isActive), [drinks.data]);
  const categories = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of list) if (d.category) m.set(d.category.id, d.category.name);
    return [...m.entries()];
  }, [list]);
  const shown = list.filter((d) => (cat === "ALL" || d.categoryId === cat) && d.name.toLowerCase().includes(search.trim().toLowerCase()));
  const total = lines.reduce((s, l) => s + lineTotal(l), 0);
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const tableList = (tables.data ?? []).filter((t) => t.isActive);

  const payload = () => lines.map((l) => ({ drinkId: l.drink.id, quantity: l.quantity, modifierIds: l.modifierIds.length ? l.modifierIds : undefined }));
  const keyForThisCart = () => {
    const sig = JSON.stringify({ w: where, n: notes, a: addTo?.id ?? null, l: payload() });
    if (!sent.current || sent.current.sig !== sig) sent.current = { sig, key: newRequestKey() };
    return sent.current.key;
  };
  const reset = () => { setLines([]); setNotes(""); setAddTo(null); sent.current = null; };
  const refresh = () => qc.invalidateQueries({ queryKey: ["barpad-orders"] });

  const send = useMutation({
    mutationFn: async () => {
      if (addTo) return addItemsToBarOrder(addTo.id, payload(), keyForThisCart());
      return createBarOrder({ tableId: where.kind === "TABLE" ? where.tableId : undefined, notes: notes.trim() || undefined, clientRequestId: keyForThisCart(), items: payload() });
    },
    onSuccess: () => { toast.success(addTo ? "Added to the tab and sent to the bar" : "Sent to the bar"); reset(); refresh(); setTab("mine"); },
    // The cart and its key are kept: a retry after a lost response is safe, and nothing is shown as sent when the server refused it.
    onError: (e) => { toast.error(errText(e)); refresh(); },
  });
  const act = (fn: (id: string) => Promise<unknown>, ok: string) => useMutation({ mutationFn: fn, onSuccess: () => { toast.success(ok); refresh(); }, onError: (e) => { toast.error(errText(e)); refresh(); } });
  const hold = act((id) => holdBarOrder(id, {}), "Tab held");
  const resume = act((id) => resumeBarOrder(id), "Tab resumed");

  const addLine = (drink: BarDrink, modifierIds: string[]) =>
    setLines((ls) => {
      const k = `${drink.id}|${[...modifierIds].sort().join(",")}`;
      const i = ls.findIndex((l) => l.key === k);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { key: k, drink, quantity: 1, modifierIds }];
    });
  const tap = (d: BarDrink) => {
    if (!d.isAvailable) return;
    if (groupsOf(d).length > 0) { setPicking(d); setPickIds([]); } else addLine(d, []);
  };
  const setQty = (key: string, d: number) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, quantity: Math.max(0, l.quantity + d) } : l)).filter((l) => l.quantity > 0));
  const pickValid = (d: BarDrink) => groupsOf(d).every((g) => {
    const n = g.modifiers.filter((m: BarModifier) => pickIds.includes(m.id)).length;
    return n >= g.minSelect && n <= g.maxSelect;
  });

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  const mine = (orders.data ?? []).filter((o) => ["OPEN", "PREPARING", "SERVED"].includes(o.status));
  const ready = mine.filter((o) => o.status === "SERVED").length;

  return (
    <OpsShell brand="Hospitality" role={`Bar Order Pad · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3"><GlassWater className="h-5 w-5 text-primary" /><h1 className="font-sans text-2xl font-semibold tracking-tight">Bar Order Pad</h1></div>
      <div className="mt-3 flex gap-2" role="tablist">
        <button role="tab" aria-selected={tab === "new"} onClick={() => setTab("new")} className={tab === "new" ? "btn-primary px-4 py-2 text-sm" : "btn-ghost px-4 py-2 text-sm"} data-testid="tab-new">New order</button>
        <button role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")} className={tab === "mine" ? "btn-primary px-4 py-2 text-sm" : "btn-ghost px-4 py-2 text-sm"} data-testid="tab-mine">
          My tabs{mine.length ? ` · ${mine.length}` : ""}{ready > 0 && <span className="ml-2 rounded-full bg-emerald-600 px-2 py-0.5 text-xs text-white" data-testid="attention-badge">{ready} ready</span>}
        </button>
      </div>

      {tab === "new" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_340px]">
          <div>
            {addTo ? (
              <p className="rounded-md bg-primary-wash p-3 text-sm" data-testid="adding-banner">Adding to the tab for <b>{addTo.table?.name ? `table ${addTo.table.name}` : "the counter"}</b> ({STATUS_TEXT[addTo.status]}). <button className="underline" onClick={reset}>Start a new order instead</button></p>
            ) : (
              <fieldset className="grid gap-2">
                <legend className="text-sm text-subtle">Where is this order for?</legend>
                <div className="flex flex-wrap gap-2" data-testid="where">
                  <button type="button" onClick={() => setWhere({ kind: "COUNTER" })} className={where.kind === "COUNTER" ? "btn-primary h-11 px-4 text-sm" : "btn-ghost h-11 px-4 text-sm"} data-testid="where-counter">Counter</button>
                  {tableList.map((t) => (
                    <button key={t.id} type="button" onClick={() => setWhere({ kind: "TABLE", tableId: t.id })} data-testid={`table-${t.name}`} className={`${where.kind === "TABLE" && where.tableId === t.id ? "btn-primary" : "btn-ghost"} h-11 px-4 text-sm`}>{t.name}</button>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-subtle" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search drinks" aria-label="Search drinks" className="h-11 w-full rounded-md border border-hairline bg-background pl-9 pr-3 text-base" data-testid="menu-search" />
            </div>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Drink categories">
              <button role="tab" aria-selected={cat === "ALL"} onClick={() => setCat("ALL")} className={`${cat === "ALL" ? "btn-primary" : "btn-ghost"} h-10 shrink-0 px-4 text-sm`}>All</button>
              {categories.map(([id, name]) => <button key={id} role="tab" aria-selected={cat === id} onClick={() => setCat(id)} className={`${cat === id ? "btn-primary" : "btn-ghost"} h-10 shrink-0 px-4 text-sm`} data-testid={`cat-${name}`}>{name}</button>)}
            </div>
            {drinks.isLoading ? <div className="mt-6 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
              : drinks.error ? <p className="mt-4 rounded-md bg-primary-wash p-4 text-sm" data-testid="menu-error">{errText(drinks.error)} <button className="underline" onClick={() => drinks.refetch()}>Try again</button></p>
              : shown.length === 0 ? <p className="mt-4 rounded-md bg-primary-wash p-4 text-sm" data-testid="menu-empty">{list.length === 0 ? "The drinks list is empty. Ask your manager to add drinks." : "Nothing matches that search."}</p>
              : (
                <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4" data-testid="menu-grid">
                  {shown.map((d) => (
                    <li key={d.id}>
                      <button type="button" disabled={!d.isAvailable} onClick={() => tap(d)} data-testid={`item-${d.name}`} className="flex min-h-24 w-full flex-col justify-between rounded-xl border border-hairline bg-card p-3 text-left disabled:opacity-50">
                        <span className="text-base font-semibold leading-tight">{d.name}</span>
                        <span className="mt-1 text-sm text-subtle">{d.isAvailable ? currency(Number(d.price)) : "Not available"}{groupsOf(d).length > 0 && d.isAvailable ? " · options" : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </div>

          <aside className="lg:sticky lg:top-4 lg:self-start" aria-label="Current order">
            <div className="rounded-xl border border-hairline bg-card p-4" data-testid="cart">
              <div className="flex items-center gap-2 font-semibold"><ShoppingBag className="h-4 w-4" /> This order</div>
              {lines.length === 0 ? <p className="mt-3 text-sm text-subtle" data-testid="cart-empty">Nothing added yet. Tap a drink to add it.</p> : (
                <ul className="mt-3 divide-y divide-hairline">
                  {lines.map((l) => (
                    <li key={l.key} className="py-2" data-testid="cart-line">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0"><div className="text-sm font-medium">{l.drink.name}</div>
                          {l.modifierIds.length > 0 && <div className="text-xs text-subtle">{groupsOf(l.drink).flatMap((g) => g.modifiers).filter((m) => l.modifierIds.includes(m.id)).map((m) => m.name).join(", ")}</div>}</div>
                        <div className="text-sm tabular-nums">{currency(lineTotal(l))}</div>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <button type="button" onClick={() => setQty(l.key, -1)} aria-label={`One less ${l.drink.name}`} className="btn-ghost grid h-10 w-10 place-items-center"><Minus className="h-4 w-4" /></button>
                        <span className="w-6 text-center tabular-nums" data-testid="qty">{l.quantity}</span>
                        <button type="button" onClick={() => setQty(l.key, 1)} aria-label={`One more ${l.drink.name}`} className="btn-ghost grid h-10 w-10 place-items-center"><Plus className="h-4 w-4" /></button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {!addTo && <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={300} placeholder="Special instructions (for the whole order)" aria-label="Special instructions" className="mt-3 w-full rounded-md border border-hairline bg-background p-2 text-sm" data-testid="notes" />}
              <div className="mt-3 flex items-center justify-between text-base font-semibold"><span>{count} drink{count === 1 ? "" : "s"}</span><span data-testid="cart-total">{currency(total)}</span></div>
              <p className="mt-1 text-xs text-subtle">Not sent yet. Any tax or service charge is added at the till.</p>
              <button type="button" disabled={lines.length === 0 || send.isPending} onClick={() => send.mutate()} className="btn-primary mt-3 h-12 w-full text-base" data-testid="send-order">{send.isPending ? "Sending…" : addTo ? "Send added drinks to the bar" : "Send to the bar"}</button>
              {send.isError && <p role="alert" className="mt-2 rounded-md bg-destructive/10 p-2 text-sm text-destructive" data-testid="send-error">Not sent: {errText(send.error)} Your order is still here - you can try again.</p>}
            </div>
          </aside>
        </div>
      )}

      {tab === "mine" && (
        <div className="mt-4">
          {orders.isLoading ? <div className="grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
            : orders.error ? <p className="rounded-md bg-primary-wash p-4 text-sm" data-testid="orders-error">{errText(orders.error)} <button className="underline" onClick={() => orders.refetch()}>Try again</button></p>
            : mine.length === 0 ? <p className="rounded-md bg-primary-wash p-4 text-sm" data-testid="no-orders">You have no open tabs.</p>
            : (
              <ul className="grid gap-3 sm:grid-cols-2" data-testid="my-orders">
                {mine.map((o) => (
                  <li key={o.id} className={`rounded-xl border bg-card p-4 ${o.status === "SERVED" ? "border-emerald-500" : "border-hairline"}`} data-testid="my-order">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-lg font-semibold">{o.table?.name ? `Table ${o.table.name}` : o.seat?.name ? `Seat ${o.seat.name}` : "Counter"}</div>
                      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${o.status === "SERVED" ? "bg-emerald-600 text-white" : "bg-stone"}`} data-testid="order-status">{o.isOnHold ? "On hold" : STATUS_TEXT[o.status]}</span>
                    </div>
                    <ul className="mt-2 text-sm text-subtle">{(o.items ?? []).filter((i) => !i.voidedAt).map((i) => <li key={i.id}>{i.quantity} × {i.drink?.name ?? i.comboName ?? "Drink"}</li>)}</ul>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button type="button" onClick={() => { setAddTo(o); setLines([]); setTab("new"); }} className="btn-primary h-11 px-4 text-sm" data-testid="add-items">Add drinks</button>
                      {o.status === "OPEN" && !o.isOnHold && <button type="button" onClick={() => hold.mutate(o.id)} className="btn-ghost h-11 px-4 text-sm"><Pause className="mr-1 inline h-4 w-4" />Hold</button>}
                      {o.status === "OPEN" && o.isOnHold && <button type="button" onClick={() => resume.mutate(o.id)} className="btn-ghost h-11 px-4 text-sm"><Play className="mr-1 inline h-4 w-4" />Resume</button>}
                    </div>
                    {o.status === "SERVED" && <p className="mt-2 text-xs text-subtle">Served. The guest pays at the till; you can still add drinks to this tab.</p>}
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}

      {picking && (
        <div className="fixed inset-0 z-50 grid place-items-end bg-black/40 sm:place-items-center" role="dialog" aria-modal="true" aria-label={`Options for ${picking.name}`} data-testid="options-dialog">
          <div className="max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-background p-5 sm:max-w-md sm:rounded-2xl">
            <h2 className="text-lg font-semibold">{picking.name}</h2>
            {groupsOf(picking).map((g) => (
              <fieldset key={g.id} className="mt-3">
                <legend className="text-sm font-medium">{g.name} <span className="text-subtle">({g.minSelect === 0 ? "optional" : `choose ${g.minSelect}${g.maxSelect > g.minSelect ? `–${g.maxSelect}` : ""}`})</span></legend>
                <div className="mt-1 grid gap-2">
                  {g.modifiers.filter((m: BarModifier) => m.isActive).map((m: BarModifier) => {
                    const on = pickIds.includes(m.id);
                    return (
                      <label key={m.id} className={`flex min-h-11 items-center justify-between rounded-md border px-3 ${on ? "border-primary bg-primary-wash" : "border-hairline"}`}>
                        <span className="text-sm">{m.name}{Number(m.priceDelta) ? ` (+${currency(Number(m.priceDelta))})` : ""}</span>
                        <input type="checkbox" checked={on} onChange={() => setPickIds((p) => (on ? p.filter((x) => x !== m.id) : [...p, m.id]))} className="h-5 w-5" />
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setPicking(null)} className="btn-ghost h-12">Cancel</button>
              <button type="button" disabled={!pickValid(picking)} onClick={() => { addLine(picking, pickIds); setPicking(null); }} className="btn-primary h-12" data-testid="options-add">Add to order</button>
            </div>
          </div>
        </div>
      )}
    </OpsShell>
  );
}
