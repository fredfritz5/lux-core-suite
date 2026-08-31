import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Martini, Minus, Plus } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { listMyBarDrinks, listMyBarOrders, placeMyBarOrder, type GuestBarDrink, type GuestBarOrder } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";

// Phase 6 (Guest Portal completion, 2026-08-31) — same cart-and-order
// pattern as account.room-service.tsx, deliberately simplified: no
// variant/modifier customization dialog (Room Service's CustomizeDialog
// equivalent) — just a base drink + quantity. The backend already
// accepts optional variantId/modifierIds per line; a picker UI for those
// is a real follow-up, not attempted in this pass so the three new guest
// pages (Bar/Coffee Shop/Spa) ship as one coherent unit rather than one
// deep and two shallow.

const STATUS_LABEL: Record<GuestBarOrder["status"], string> = {
  OPEN: "Received",
  PREPARING: "Being prepared",
  SERVED: "Served",
  PAID: "Paid",
  VOIDED: "Cancelled by staff",
  CANCELLED: "Cancelled",
};
const STATUS_VARIANT: Record<GuestBarOrder["status"], "neutral" | "info" | "success" | "error"> = {
  OPEN: "neutral",
  PREPARING: "info",
  SERVED: "success",
  PAID: "success",
  VOIDED: "error",
  CANCELLED: "error",
};

export const Route = createFileRoute("/account/bar")({
  head: () => ({ meta: [{ title: "Bar & Lounge — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: BarPage,
});

function BarPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");

  const drinks = useQuery({ queryKey: ["guest", "bar", "drinks"], queryFn: listMyBarDrinks, enabled: isReady });
  const orders = useQuery({ queryKey: ["guest", "bar", "orders"], queryFn: listMyBarOrders, enabled: isReady });

  const drinkRows = drinks.data ?? [];
  const byId = useMemo(() => new Map(drinkRows.map((d) => [d.id, d])), [drinkRows]);
  const categorized = useMemo(() => {
    const byCategoryId = new Map<string, { name: string; items: GuestBarDrink[] }>();
    for (const d of drinkRows) {
      const key = d.category?.id ?? "uncategorized";
      const name = d.category?.name ?? "Drinks";
      if (!byCategoryId.has(key)) byCategoryId.set(key, { name, items: [] });
      byCategoryId.get(key)!.items.push(d);
    }
    return [...byCategoryId.values()];
  }, [drinkRows]);

  const place = useMutation({
    mutationFn: () =>
      placeMyBarOrder({
        items: Object.entries(quantities)
          .filter(([, qty]) => qty > 0)
          .map(([drinkId, quantity]) => ({ drinkId, quantity })),
        notes: notes || undefined,
      }),
    onSuccess: () => {
      toast.success("Order sent to the bar");
      setQuantities({});
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["guest", "bar", "orders"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not place your order."),
  });

  function adjustQty(drinkId: string, delta: number) {
    setQuantities((prev) => ({ ...prev, [drinkId]: Math.max(0, (prev[drinkId] ?? 0) + delta) }));
  }

  if (isLoading || !isReady) {
    return (
      <SiteShell>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  const cartEntries = Object.entries(quantities).filter(([, qty]) => qty > 0);
  const cartCount = cartEntries.reduce((s, [, qty]) => s + qty, 0);
  const cartTotal = cartEntries.reduce((sum, [id, qty]) => sum + Number(byId.get(id)?.price ?? 0) * qty, 0);

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <Martini className="h-5 w-5 text-primary" />
          <div className="eyebrow">Bar &amp; Lounge</div>
        </div>
        <h1 className="display-lg mt-3">Order drinks to your room.</h1>

        <div className="mt-12 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <div>
            {drinks.isLoading ? (
              <div className="grid h-40 place-items-center">
                <Loader2 className="h-6 w-6 animate-spin text-subtle" />
              </div>
            ) : drinkRows.length === 0 ? (
              <p className="text-sm text-subtle">No drinks available right now.</p>
            ) : (
              categorized.map(({ name, items }) => (
                <div key={name} className="mb-10">
                  <div className="text-[11px] uppercase tracking-widest text-subtle">{name}</div>
                  <ul className="mt-4 divide-y divide-hairline border border-hairline">
                    {items.map((d) => (
                      <li key={d.id} className="flex items-center justify-between gap-3 p-4">
                        <div>
                          <div className="font-medium text-sm">
                            {d.name} {d.isAlcoholic && <span className="text-[10px] text-subtle">· 18+</span>}
                          </div>
                          <div className="text-xs text-subtle">{currency(d.price)}</div>
                        </div>
                        <div className="flex items-center gap-3">
                          <button type="button" onClick={() => adjustQty(d.id, -1)} className="p-1.5 border border-hairline text-subtle hover:text-foreground">
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-5 text-center tabular-nums text-sm">{quantities[d.id] ?? 0}</span>
                          <button type="button" onClick={() => adjustQty(d.id, 1)} className="p-1.5 border border-hairline text-subtle hover:text-foreground">
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}

            <h2 className="font-display text-xl mt-4">Your orders</h2>
            <div className="mt-4">
              {orders.isLoading ? (
                <div className="grid h-24 place-items-center">
                  <Loader2 className="h-5 w-5 animate-spin text-subtle" />
                </div>
              ) : (orders.data ?? []).length === 0 ? (
                <p className="text-sm text-subtle">No orders yet.</p>
              ) : (
                <ul className="divide-y divide-hairline border border-hairline">
                  {(orders.data ?? []).map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-3 p-4">
                      <div>
                        <div className="text-sm font-medium">
                          {o.items.map((i) => `${i.quantity}× ${i.drink?.name}`).join(", ")}
                        </div>
                        <div className="mt-1 text-[11px] text-subtle">{formatDate(o.createdAt)}</div>
                      </div>
                      <Badge variant={STATUS_VARIANT[o.status]} className="shrink-0">
                        {STATUS_LABEL[o.status]}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="bg-card border border-hairline p-8 h-fit lg:sticky lg:top-32">
            <h2 className="font-display text-xl">Your order</h2>
            {cartCount === 0 ? (
              <p className="mt-4 text-sm text-subtle">Add drinks from the menu.</p>
            ) : (
              <div className="mt-4 space-y-3 border-t border-hairline pt-4">
                {cartEntries.map(([id, qty]) => {
                  const d = byId.get(id);
                  if (!d) return null;
                  return (
                    <div key={id} className="flex items-center justify-between gap-3 text-sm">
                      <span>
                        {qty}× {d.name}
                      </span>
                      <span className="font-semibold tabular-nums">{currency(Number(d.price) * qty)}</span>
                    </div>
                  );
                })}
                <div className="flex items-center justify-between text-sm border-t border-hairline pt-3">
                  <span className="text-subtle">{cartCount} item{cartCount === 1 ? "" : "s"}</span>
                  <span className="font-semibold">{currency(cartTotal)}</span>
                </div>
              </div>
            )}
            <div className="mt-4">
              <Label>Notes for the bar (optional)</Label>
              <Textarea className="mt-1.5" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </div>
            <button
              onClick={() => place.mutate()}
              disabled={cartCount === 0 || place.isPending}
              className="btn-primary mt-4 w-full justify-center disabled:opacity-50"
            >
              {place.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Place order"}
            </button>
          </div>
        </div>
      </div>
    </SiteShell>
  );
}
