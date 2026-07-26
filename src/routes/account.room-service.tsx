import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Minus, Plus, UtensilsCrossed } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { getMyHotelMenu, listMyKitchenOrders, placeMyKitchenOrder } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";
import type { KitchenOrderStatus, MenuItemCategory } from "@/lib/api/types";

const STATUS_LABEL: Record<KitchenOrderStatus, string> = {
  PENDING: "Received",
  PREPARING: "Being prepared",
  READY: "Ready",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};
const STATUS_TONE: Record<KitchenOrderStatus, string> = {
  PENDING: "bg-stone text-foreground",
  PREPARING: "bg-primary/15 text-primary",
  READY: "bg-primary text-primary-foreground",
  DELIVERED: "bg-stone text-subtle",
  CANCELLED: "bg-destructive/15 text-destructive",
};
const CATEGORY_LABEL: Record<MenuItemCategory, string> = { FOOD: "Food", BEVERAGE: "Beverages", OTHER: "Other" };

export const Route = createFileRoute("/account/room-service")({
  head: () => ({ meta: [{ title: "Room Service — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: RoomServicePage,
});

function RoomServicePage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [cart, setCart] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");

  const menu = useQuery({ queryKey: ["guest", "menu"], queryFn: getMyHotelMenu, enabled: isReady });
  const orders = useQuery({ queryKey: ["guest", "kitchen-orders"], queryFn: listMyKitchenOrders, enabled: isReady });

  const place = useMutation({
    mutationFn: () =>
      placeMyKitchenOrder({
        items: Object.entries(cart).filter(([, qty]) => qty > 0).map(([menuItemId, quantity]) => ({ menuItemId, quantity })),
        notes: notes || undefined,
      }),
    onSuccess: () => {
      toast.success("Order sent to the kitchen");
      setCart({});
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["guest", "kitchen-orders"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not place your order."),
  });

  if (isLoading || !isReady) {
    return (
      <SiteShell>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  const available = (menu.data ?? []).filter((m) => m.available);
  const cartCount = Object.values(cart).reduce((s, q) => s + q, 0);
  const cartTotal = available.reduce((sum, m) => sum + (cart[m.id] ?? 0) * Number(m.price), 0);

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <UtensilsCrossed className="h-5 w-5 text-primary" />
          <div className="eyebrow">Room Service</div>
        </div>
        <h1 className="display-lg mt-3">Order to your room.</h1>

        <div className="mt-12 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <div>
            {menu.isLoading ? (
              <div className="grid h-40 place-items-center">
                <Loader2 className="h-6 w-6 animate-spin text-subtle" />
              </div>
            ) : available.length === 0 ? (
              <p className="text-sm text-subtle">No menu items available right now.</p>
            ) : (
              (["FOOD", "BEVERAGE", "OTHER"] as MenuItemCategory[]).map((cat) => {
                const items = available.filter((m) => m.category === cat);
                if (items.length === 0) return null;
                return (
                  <div key={cat} className="mb-10">
                    <div className="text-[11px] uppercase tracking-widest text-subtle">{CATEGORY_LABEL[cat]}</div>
                    <ul className="mt-4 divide-y divide-hairline border border-hairline">
                      {items.map((m) => (
                        <li key={m.id} className="flex items-center justify-between gap-3 p-4">
                          <div>
                            <div className="font-medium text-sm">{m.name}</div>
                            <div className="text-xs text-subtle">{currency(m.price)}</div>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setCart((c) => ({ ...c, [m.id]: Math.max(0, (c[m.id] ?? 0) - 1) }))}
                              className="p-1.5 border border-hairline text-subtle hover:text-foreground"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="w-5 text-center tabular-nums text-sm">{cart[m.id] ?? 0}</span>
                            <button
                              type="button"
                              onClick={() => setCart((c) => ({ ...c, [m.id]: (c[m.id] ?? 0) + 1 }))}
                              className="p-1.5 border border-hairline text-subtle hover:text-foreground"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })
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
                          {(o.items ?? []).map((i) => `${i.quantity}× ${i.menuItem?.name}`).join(", ")}
                        </div>
                        <div className="mt-1 text-[11px] text-subtle">{formatDate(o.createdAt)}</div>
                      </div>
                      <span className={`shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[o.status]}`}>
                        {STATUS_LABEL[o.status]}
                      </span>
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
              <div className="mt-4 flex items-center justify-between text-sm border-t border-hairline pt-4">
                <span className="text-subtle">{cartCount} item{cartCount === 1 ? "" : "s"}</span>
                <span className="font-semibold">{currency(cartTotal)}</span>
              </div>
            )}
            <div className="mt-4">
              <Label>Notes for the kitchen (optional)</Label>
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
