import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Coffee, Loader2, Minus, Plus } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import {
  listMyCoffeeShopMenu,
  listMyCoffeeShopOrders,
  placeMyCoffeeShopOrder,
  type GuestCoffeeShopMenuItem,
  type GuestCoffeeShopOrder,
} from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";

// Phase 6 (Guest Portal completion, 2026-08-31) — same simplified
// cart-and-order pattern as account.bar.tsx: no variant/modifier
// customization dialog, just item + quantity. See account.bar.tsx's
// header comment for the reasoning.

const STATUS_LABEL: Record<GuestCoffeeShopOrder["status"], string> = {
  OPEN: "Received",
  PREPARING: "Being prepared",
  SERVED: "Served",
  PAID: "Paid",
  VOIDED: "Cancelled by staff",
  CANCELLED: "Cancelled",
};
const STATUS_VARIANT: Record<GuestCoffeeShopOrder["status"], "neutral" | "info" | "success" | "error"> = {
  OPEN: "neutral",
  PREPARING: "info",
  SERVED: "success",
  PAID: "success",
  VOIDED: "error",
  CANCELLED: "error",
};

export const Route = createFileRoute("/account/coffee-shop")({
  head: () => ({ meta: [{ title: "Coffee Shop | Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: CoffeeShopPage,
});

function CoffeeShopPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");

  const menu = useQuery({ queryKey: ["guest", "coffee-shop", "menu"], queryFn: listMyCoffeeShopMenu, enabled: isReady });
  const orders = useQuery({ queryKey: ["guest", "coffee-shop", "orders"], queryFn: listMyCoffeeShopOrders, enabled: isReady });

  const menuRows = menu.data ?? [];
  const byId = useMemo(() => new Map(menuRows.map((m) => [m.id, m])), [menuRows]);
  const categorized = useMemo(() => {
    const byCategoryId = new Map<string, { name: string; items: GuestCoffeeShopMenuItem[] }>();
    for (const m of menuRows) {
      const key = m.category?.id ?? "uncategorized";
      const name = m.category?.name ?? "Menu";
      if (!byCategoryId.has(key)) byCategoryId.set(key, { name, items: [] });
      byCategoryId.get(key)!.items.push(m);
    }
    return [...byCategoryId.values()];
  }, [menuRows]);

  const place = useMutation({
    mutationFn: () =>
      placeMyCoffeeShopOrder({
        items: Object.entries(quantities)
          .filter(([, qty]) => qty > 0)
          .map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
        notes: notes || undefined,
      }),
    onSuccess: () => {
      toast.success("Order sent to the coffee shop");
      setQuantities({});
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["guest", "coffee-shop", "orders"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not place your order."),
  });

  function adjustQty(itemId: string, delta: number) {
    setQuantities((prev) => ({ ...prev, [itemId]: Math.max(0, (prev[itemId] ?? 0) + delta) }));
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
          <Coffee className="h-5 w-5 text-primary" />
          <div className="eyebrow">Coffee Shop</div>
        </div>
        <h1 className="display-lg mt-3">Order coffee &amp; snacks to your room.</h1>

        <div className="mt-12 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <div>
            {menu.isLoading ? (
              <div className="grid h-40 place-items-center">
                <Loader2 className="h-6 w-6 animate-spin text-subtle" />
              </div>
            ) : menuRows.length === 0 ? (
              <p className="text-sm text-subtle">No menu items available right now.</p>
            ) : (
              categorized.map(({ name, items }) => (
                <div key={name} className="mb-10">
                  <div className="text-[11px] uppercase tracking-widest text-subtle">{name}</div>
                  <ul className="mt-4 divide-y divide-hairline border border-hairline">
                    {items.map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-3 p-4">
                        <div>
                          <div className="font-medium text-sm">{m.name}</div>
                          <div className="text-xs text-subtle">{currency(m.price)}</div>
                        </div>
                        <div className="flex items-center gap-3">
                          <button type="button" onClick={() => adjustQty(m.id, -1)} className="p-1.5 border border-hairline text-subtle hover:text-foreground">
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="w-5 text-center tabular-nums text-sm">{quantities[m.id] ?? 0}</span>
                          <button type="button" onClick={() => adjustQty(m.id, 1)} className="p-1.5 border border-hairline text-subtle hover:text-foreground">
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
                          {o.items.map((i) => `${i.quantity}× ${i.menuItem?.name}`).join(", ")}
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
              <p className="mt-4 text-sm text-subtle">Add items from the menu.</p>
            ) : (
              <div className="mt-4 space-y-3 border-t border-hairline pt-4">
                {cartEntries.map(([id, qty]) => {
                  const m = byId.get(id);
                  if (!m) return null;
                  return (
                    <div key={id} className="flex items-center justify-between gap-3 text-sm">
                      <span>
                        {qty}× {m.name}
                      </span>
                      <span className="font-semibold tabular-nums">{currency(Number(m.price) * qty)}</span>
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
              <Label>Notes for the coffee shop (optional)</Label>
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
