import { useMemo, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Minus, Plus, Search, ShoppingBag, UtensilsCrossed, Pause, Play, CheckCircle2 } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { addItemsToKitchenOrder, createKitchenOrder, holdOrder, listKitchenOrders, listMenuItems, markDelivered, resumeOrder } from "@/lib/api/kitchen";
import { getServiceFloor, newRequestKey } from "@/lib/api/restaurantOps";
import type { KitchenOrder, MenuItem } from "@/lib/api/types";
import { currency } from "@/lib/format";

// P4-01 - the Waiter's Order Pad. Task-first: pick a table (or counter / takeaway), tap items, send to the kitchen. Nothing here
// is settled or discounted; the waiter sees only the orders they took (the server decides that from the session, never from a
// client-supplied id). Sending is idempotent: one "Send to kitchen" intention carries one key, so a double tap or a retry after a
// lost response can never create a second order.
export const Route = createFileRoute("/dashboard/order-pad")({
  head: () => ({ meta: [{ title: "Order Pad" }, { name: "robots", content: "noindex" }] }),
  component: () => <OrderPadPage />,
});

interface Line { key: string; item: MenuItem; quantity: number; optionIds: string[] }
type Where = { kind: "TABLE"; tableId: string } | { kind: "COUNTER" } | { kind: "TAKEAWAY" };

const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");
const STATUS_TEXT: Record<string, string> = { PENDING: "Sent to kitchen", PREPARING: "Being prepared", READY: "Ready to serve", DELIVERED: "Served", PAID: "Paid", CANCELLED: "Cancelled", VOIDED: "Voided" };
const lineTotal = (l: Line) => {
  const extra = (l.item.optionGroups ?? []).flatMap((g) => g.options).filter((o) => l.optionIds.includes(o.id)).reduce((s, o) => s + Number(o.priceDelta), 0);
  return (Number(l.item.price) + extra) * l.quantity;
};

function OrderPadPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const { filterPropertyId } = usePropertyContext();
  const qc = useQueryClient();

  const menu = useQuery({ queryKey: ["pad-menu", filterPropertyId], queryFn: () => listMenuItems(filterPropertyId), enabled: isReady });
  const floor = useQuery({ queryKey: ["pad-floor", filterPropertyId], queryFn: getServiceFloor, enabled: isReady, retry: false, refetchInterval: 45_000 });
  const orders = useQuery({ queryKey: ["pad-orders", filterPropertyId], queryFn: () => listKitchenOrders(filterPropertyId, true), enabled: isReady, refetchInterval: 20_000 });

  const [tab, setTab] = useState<"new" | "mine">("new");
  const [cat, setCat] = useState<string>("ALL");
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [where, setWhere] = useState<Where>({ kind: "COUNTER" });
  const [notes, setNotes] = useState("");
  const [addTo, setAddTo] = useState<KitchenOrder | null>(null);
  const [picking, setPicking] = useState<MenuItem | null>(null);
  const [pickIds, setPickIds] = useState<string[]>([]);
  const sent = useRef<{ sig: string; key: string } | null>(null);

  const items = useMemo(() => (menu.data ?? []).filter((i) => i.isActive), [menu.data]);
  const categories = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of items) if (i.category) m.set(i.category.id, i.category.name);
    return [...m.entries()];
  }, [items]);
  const shown = items.filter((i) => (cat === "ALL" || i.categoryId === cat) && i.name.toLowerCase().includes(search.trim().toLowerCase()));
  const total = lines.reduce((s, l) => s + lineTotal(l), 0);
  const count = lines.reduce((s, l) => s + l.quantity, 0);
  const tables = floor.data?.tables ?? [];

  const payload = () => lines.map((l) => ({ menuItemId: l.item.id, quantity: l.quantity, optionIds: l.optionIds.length ? l.optionIds : undefined }));
  const signature = () => JSON.stringify({ w: where, n: notes, a: addTo?.id ?? null, l: payload() });
  const keyForThisCart = () => {
    const sig = signature();
    if (!sent.current || sent.current.sig !== sig) sent.current = { sig, key: newRequestKey() };
    return sent.current.key;
  };

  const reset = () => { setLines([]); setNotes(""); setAddTo(null); sent.current = null; };
  const refresh = () => { qc.invalidateQueries({ queryKey: ["pad-orders"] }); qc.invalidateQueries({ queryKey: ["pad-floor"] }); };

  const send = useMutation({
    mutationFn: async () => {
      if (addTo) return addItemsToKitchenOrder(addTo.id, payload(), keyForThisCart());
      const table = where.kind === "TABLE" ? tables.find((t) => t.id === where.tableId) : null;
      return createKitchenOrder({
        propertyId: floor.data?.propertyId ?? filterPropertyId ?? "",
        restaurantTableId: where.kind === "TABLE" ? where.tableId : undefined,
        orderType: where.kind === "TAKEAWAY" ? "TAKEAWAY" : where.kind === "COUNTER" ? "COUNTER" : undefined,
        guestName: table ? `Table ${table.name}` : where.kind === "TAKEAWAY" ? "Takeaway" : "Counter",
        notes: notes.trim() || undefined,
        clientRequestId: keyForThisCart(),
        items: payload(),
      });
    },
    onSuccess: () => { toast.success(addTo ? "Added to the order and sent to the kitchen" : "Sent to the kitchen"); reset(); refresh(); setTab("mine"); },
    // Keep the cart and its key: a retry after a lost response is safe, and nothing is shown as sent when the server refused it.
    onError: (e) => { toast.error(errText(e)); refresh(); },
  });
  const serve = useMutation({ mutationFn: (id: string) => markDelivered(id), onSuccess: () => { toast.success("Marked as served"); refresh(); }, onError: (e) => { toast.error(errText(e)); refresh(); } });
  const hold = useMutation({ mutationFn: (id: string) => holdOrder(id, {}), onSuccess: () => { toast.success("Order held"); refresh(); }, onError: (e) => { toast.error(errText(e)); refresh(); } });
  const resume = useMutation({ mutationFn: (id: string) => resumeOrder(id), onSuccess: () => { toast.success("Order resumed"); refresh(); }, onError: (e) => { toast.error(errText(e)); refresh(); } });

  const addLine = (item: MenuItem, optionIds: string[]) =>
    setLines((ls) => {
      const k = `${item.id}|${[...optionIds].sort().join(",")}`;
      const i = ls.findIndex((l) => l.key === k);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, quantity: l.quantity + 1 } : l));
      return [...ls, { key: k, item, quantity: 1, optionIds }];
    });
  const tap = (item: MenuItem) => {
    if (!item.available) return;
    if ((item.optionGroups ?? []).length > 0) { setPicking(item); setPickIds([]); } else addLine(item, []);
  };
  const setQty = (key: string, d: number) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, quantity: Math.max(0, l.quantity + d) } : l)).filter((l) => l.quantity > 0));

  const pickValid = (item: MenuItem) => (item.optionGroups ?? []).every((g) => {
    const n = g.options.filter((o) => pickIds.includes(o.id)).length;
    return n >= g.minSelect && n <= g.maxSelect;
  });

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;

  const mine = [...(orders.data ?? [])].filter((o) => ["PENDING", "PREPARING", "READY", "DELIVERED"].includes(o.status));
  const attention = mine.filter((o) => o.status === "READY").length;

  return (
    <OpsShell brand="Hospitality" role={`Order Pad · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <UtensilsCrossed className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Order Pad</h1>
      </div>
      <div className="mt-3 flex gap-2" role="tablist">
        <button role="tab" aria-selected={tab === "new"} onClick={() => setTab("new")} className={tab === "new" ? "btn-primary px-4 py-2 text-sm" : "btn-ghost px-4 py-2 text-sm"} data-testid="tab-new">New order</button>
        <button role="tab" aria-selected={tab === "mine"} onClick={() => setTab("mine")} className={tab === "mine" ? "btn-primary px-4 py-2 text-sm" : "btn-ghost px-4 py-2 text-sm"} data-testid="tab-mine">
          My orders{mine.length ? ` · ${mine.length}` : ""}{attention > 0 && <span className="ml-2 rounded-full bg-emerald-600 px-2 py-0.5 text-xs text-white" data-testid="attention-badge">{attention} ready</span>}
        </button>
      </div>

      {tab === "new" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_340px]">
          <div>
            {addTo ? (
              <p className="rounded-md bg-primary-wash p-3 text-sm" data-testid="adding-banner">
                Adding to order <b>{addTo.restaurantTableId ? tables.find((t) => t.id === addTo.restaurantTableId)?.name ?? "table" : addTo.guestName}</b> ({STATUS_TEXT[addTo.status]}). <button className="underline" onClick={reset}>Start a new order instead</button>
              </p>
            ) : (
              <fieldset className="grid gap-2">
                <legend className="text-sm text-subtle">Where is this order for?</legend>
                <div className="flex flex-wrap gap-2" data-testid="where">
                  <button type="button" onClick={() => setWhere({ kind: "COUNTER" })} className={where.kind === "COUNTER" ? "btn-primary h-11 px-4 text-sm" : "btn-ghost h-11 px-4 text-sm"} data-testid="where-counter">Counter</button>
                  <button type="button" onClick={() => setWhere({ kind: "TAKEAWAY" })} className={where.kind === "TAKEAWAY" ? "btn-primary h-11 px-4 text-sm" : "btn-ghost h-11 px-4 text-sm"} data-testid="where-takeaway">Takeaway</button>
                  {tables.filter((t) => t.status !== "OUT_OF_SERVICE").map((t) => (
                    <button key={t.id} type="button" onClick={() => setWhere({ kind: "TABLE", tableId: t.id })} data-testid={`table-${t.name}`}
                      className={`${where.kind === "TABLE" && where.tableId === t.id ? "btn-primary" : "btn-ghost"} h-11 px-4 text-sm`}>
                      {t.name}{t.status === "OCCUPIED" ? " · busy" : ""}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-subtle" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search the menu" aria-label="Search the menu" className="h-11 w-full rounded-md border border-hairline bg-background pl-9 pr-3 text-base" data-testid="menu-search" />
            </div>
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Menu categories">
              <button role="tab" aria-selected={cat === "ALL"} onClick={() => setCat("ALL")} className={`${cat === "ALL" ? "btn-primary" : "btn-ghost"} h-10 shrink-0 px-4 text-sm`}>All</button>
              {categories.map(([id, name]) => <button key={id} role="tab" aria-selected={cat === id} onClick={() => setCat(id)} className={`${cat === id ? "btn-primary" : "btn-ghost"} h-10 shrink-0 px-4 text-sm`} data-testid={`cat-${name}`}>{name}</button>)}
            </div>

            {menu.isLoading ? (
              <div className="mt-6 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
            ) : menu.error ? (
              <p className="mt-4 rounded-md bg-primary-wash p-4 text-sm" data-testid="menu-error">{errText(menu.error)} <button className="underline" onClick={() => menu.refetch()}>Try again</button></p>
            ) : shown.length === 0 ? (
              <p className="mt-4 rounded-md bg-primary-wash p-4 text-sm" data-testid="menu-empty">{items.length === 0 ? "The menu is empty. Ask your manager to add items." : "Nothing matches that search."}</p>
            ) : (
              <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4" data-testid="menu-grid">
                {shown.map((i) => (
                  <li key={i.id}>
                    <button type="button" disabled={!i.available} onClick={() => tap(i)} data-testid={`item-${i.name}`}
                      className="flex min-h-24 w-full flex-col justify-between rounded-xl border border-hairline bg-card p-3 text-left disabled:opacity-50">
                      <span className="text-base font-semibold leading-tight">{i.name}</span>
                      <span className="mt-1 text-sm text-subtle">{i.available ? currency(Number(i.price)) : "Not available"}{(i.optionGroups ?? []).length > 0 && i.available ? " · options" : ""}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <aside className="lg:sticky lg:top-4 lg:self-start" aria-label="Current order">
            <div className="rounded-xl border border-hairline bg-card p-4" data-testid="cart">
              <div className="flex items-center gap-2 font-semibold"><ShoppingBag className="h-4 w-4" /> This order</div>
              {lines.length === 0 ? (
                <p className="mt-3 text-sm text-subtle" data-testid="cart-empty">Nothing added yet. Tap an item to add it.</p>
              ) : (
                <ul className="mt-3 divide-y divide-hairline">
                  {lines.map((l) => (
                    <li key={l.key} className="py-2" data-testid="cart-line">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-medium">{l.item.name}</div>
                          {l.optionIds.length > 0 && <div className="text-xs text-subtle">{(l.item.optionGroups ?? []).flatMap((g) => g.options).filter((o) => l.optionIds.includes(o.id)).map((o) => o.name).join(", ")}</div>}
                        </div>
                        <div className="text-sm tabular-nums">{currency(lineTotal(l))}</div>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <button type="button" onClick={() => setQty(l.key, -1)} aria-label={`One less ${l.item.name}`} className="btn-ghost grid h-10 w-10 place-items-center"><Minus className="h-4 w-4" /></button>
                        <span className="w-6 text-center tabular-nums" data-testid="qty">{l.quantity}</span>
                        <button type="button" onClick={() => setQty(l.key, 1)} aria-label={`One more ${l.item.name}`} className="btn-ghost grid h-10 w-10 place-items-center"><Plus className="h-4 w-4" /></button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {!addTo && <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={300} placeholder="Special instructions (for the whole order)" aria-label="Special instructions" className="mt-3 w-full rounded-md border border-hairline bg-background p-2 text-sm" data-testid="notes" />}
              <div className="mt-3 flex items-center justify-between text-base font-semibold"><span>{count} item{count === 1 ? "" : "s"}</span><span data-testid="cart-total">{currency(total)}</span></div>
              <p className="mt-1 text-xs text-subtle">Not sent yet. Tax and service charge are added at the till.</p>
              <button type="button" disabled={lines.length === 0 || send.isPending} onClick={() => send.mutate()} className="btn-primary mt-3 h-12 w-full text-base" data-testid="send-order">
                {send.isPending ? "Sending…" : addTo ? "Send added items to kitchen" : "Send to kitchen"}
              </button>
              {send.isError && <p role="alert" className="mt-2 rounded-md bg-destructive/10 p-2 text-sm text-destructive" data-testid="send-error">Not sent: {errText(send.error)} Your order is still here — you can try again.</p>}
            </div>
          </aside>
        </div>
      )}

      {tab === "mine" && (
        <div className="mt-4">
          {orders.isLoading ? <div className="grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
            : orders.error ? <p className="rounded-md bg-primary-wash p-4 text-sm" data-testid="orders-error">{errText(orders.error)} <button className="underline" onClick={() => orders.refetch()}>Try again</button></p>
            : mine.length === 0 ? <p className="rounded-md bg-primary-wash p-4 text-sm" data-testid="no-orders">You have no open orders.</p>
            : (
              <ul className="grid gap-3 sm:grid-cols-2" data-testid="my-orders">
                {mine.map((o) => (
                  <li key={o.id} className={`rounded-xl border bg-card p-4 ${o.status === "READY" ? "border-emerald-500" : "border-hairline"}`} data-testid="my-order">
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-lg font-semibold">{o.restaurantTableId ? `Table ${tables.find((t) => t.id === o.restaurantTableId)?.name ?? ""}` : o.guestName}</div>
                      <span className={`rounded px-2 py-0.5 text-xs font-semibold ${o.status === "READY" ? "bg-emerald-600 text-white" : "bg-stone"}`} data-testid="order-status">{o.isOnHold ? "On hold" : STATUS_TEXT[o.status]}</span>
                    </div>
                    <ul className="mt-2 text-sm text-subtle">{(o.items ?? []).filter((i) => !i.voidedAt).map((i) => <li key={i.id}>{i.quantity} × {i.menuItem?.name ?? i.comboName ?? "Item"}</li>)}</ul>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {o.status === "READY" && <button type="button" disabled={serve.isPending} onClick={() => serve.mutate(o.id)} className="btn-primary h-11 px-4 text-sm" data-testid="serve"><CheckCircle2 className="mr-1 inline h-4 w-4" />Served</button>}
                      {["PENDING", "PREPARING", "READY", "DELIVERED"].includes(o.status) && <button type="button" onClick={() => { setAddTo(o); setLines([]); setTab("new"); }} className="btn-ghost h-11 px-4 text-sm" data-testid="add-items">Add items</button>}
                      {o.status === "PENDING" && !o.isOnHold && <button type="button" onClick={() => hold.mutate(o.id)} className="btn-ghost h-11 px-4 text-sm"><Pause className="mr-1 inline h-4 w-4" />Hold</button>}
                      {o.status === "PENDING" && o.isOnHold && <button type="button" onClick={() => resume.mutate(o.id)} className="btn-ghost h-11 px-4 text-sm"><Play className="mr-1 inline h-4 w-4" />Resume</button>}
                    </div>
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
            {(picking.optionGroups ?? []).map((g) => (
              <fieldset key={g.id} className="mt-3">
                <legend className="text-sm font-medium">{g.name} <span className="text-subtle">({g.minSelect === 0 ? "optional" : `choose ${g.minSelect}${g.maxSelect > g.minSelect ? `–${g.maxSelect}` : ""}`})</span></legend>
                <div className="mt-1 grid gap-2">
                  {g.options.map((o) => {
                    const on = pickIds.includes(o.id);
                    return (
                      <label key={o.id} className={`flex min-h-11 items-center justify-between rounded-md border px-3 ${on ? "border-primary bg-primary-wash" : "border-hairline"}`}>
                        <span className="text-sm">{o.name}{Number(o.priceDelta) ? ` (+${currency(Number(o.priceDelta))})` : ""}</span>
                        <input type="checkbox" checked={on} onChange={() => setPickIds((p) => (on ? p.filter((x) => x !== o.id) : [...p, o.id]))} className="h-5 w-5" />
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
            {!pickValid(picking) && <p className="mt-2 text-xs text-subtle">Choose the required options to continue.</p>}
          </div>
        </div>
      )}
    </OpsShell>
  );
}
