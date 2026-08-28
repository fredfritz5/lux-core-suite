import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Minus, Plus, Settings2, Trash2, UtensilsCrossed } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { getMyHotelMenu, listMyKitchenOrders, placeMyKitchenOrder } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";
import type { KitchenOrderStatus, MenuItem } from "@/lib/api/types";

const STATUS_LABEL: Record<KitchenOrderStatus, string> = {
  PENDING: "Received",
  PREPARING: "Being prepared",
  READY: "Ready",
  DELIVERED: "Delivered",
  // Room Service orders always carry a reservation, so payKitchenOrder
  // (walk-in/dine-in only) can never actually reach this for a guest's own
  // order — covered here only because KitchenOrderStatus requires it.
  PAID: "Delivered",
  // A room-service charge can still be voided by staff after delivery
  // (e.g. a wrong item billed to the room) — voidKitchenOrder has no
  // orderType restriction, so this status is reachable here too.
  VOIDED: "Cancelled by staff",
  CANCELLED: "Cancelled",
};
const STATUS_TONE: Record<KitchenOrderStatus, string> = {
  PENDING: "bg-stone text-foreground",
  PREPARING: "bg-primary/15 text-primary",
  READY: "bg-primary text-primary-foreground",
  DELIVERED: "bg-stone text-subtle",
  PAID: "bg-stone text-subtle",
  VOIDED: "bg-destructive/15 text-destructive",
  CANCELLED: "bg-destructive/15 text-destructive",
};

export const Route = createFileRoute("/account/room-service")({
  head: () => ({ meta: [{ title: "Room Service — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: RoomServicePage,
});

// A cart line is one specific configuration of one menu item — "1x Burger,
// Large, Extra cheese" and "1x Burger, Regular" are different lines even
// though they share a menuItemId, since they don't cost or cook the same.
// Keyed by menuItemId + its sorted option ids so re-adding an identical
// configuration bumps quantity instead of creating a duplicate line.
interface CartLine {
  key: string;
  menuItemId: string;
  optionIds: string[];
  quantity: number;
}

function lineKey(menuItemId: string, optionIds: string[]): string {
  return `${menuItemId}::${[...optionIds].sort().join(",")}`;
}

function lineUnitPrice(menuItem: MenuItem, optionIds: string[]): number {
  const optionsTotal = (menuItem.optionGroups ?? [])
    .flatMap((g) => g.options)
    .filter((o) => optionIds.includes(o.id))
    .reduce((sum, o) => sum + Number(o.priceDelta), 0);
  return Number(menuItem.price) + optionsTotal;
}

function optionNames(menuItem: MenuItem, optionIds: string[]): string[] {
  return (menuItem.optionGroups ?? [])
    .flatMap((g) => g.options)
    .filter((o) => optionIds.includes(o.id))
    .map((o) => o.name);
}

function RoomServicePage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [notes, setNotes] = useState("");

  const menu = useQuery({ queryKey: ["guest", "menu"], queryFn: getMyHotelMenu, enabled: isReady });
  const orders = useQuery({ queryKey: ["guest", "kitchen-orders"], queryFn: listMyKitchenOrders, enabled: isReady });

  const available = (menu.data ?? []).filter((m) => m.available);
  const byId = useMemo(() => new Map(available.map((m) => [m.id, m])), [available]);
  // Phase D2 (Restaurant/Kitchen unification) — grouped by MenuItem's real
  // categoryId/category relation (an Owner's actual named categories) now,
  // not a fixed FOOD/BEVERAGE/OTHER enum. Ordered by each item's own
  // displayOrder within a category, and categories in the order their
  // first item appears (menu.data is already ordered by category+item
  // displayOrder server-side — see kitchenService.listMenuItems).
  const categorized = useMemo(() => {
    const byCategoryId = new Map<string, { name: string; items: MenuItem[] }>();
    for (const item of available) {
      const key = item.category?.id ?? "uncategorized";
      const name = item.category?.name ?? "Menu";
      if (!byCategoryId.has(key)) byCategoryId.set(key, { name, items: [] });
      byCategoryId.get(key)!.items.push(item);
    }
    return [...byCategoryId.values()];
  }, [available]);

  const place = useMutation({
    mutationFn: () =>
      placeMyKitchenOrder({
        items: cart.map((l) => ({
          menuItemId: l.menuItemId,
          quantity: l.quantity,
          optionIds: l.optionIds.length > 0 ? l.optionIds : undefined,
        })),
        notes: notes || undefined,
      }),
    onSuccess: () => {
      toast.success("Order sent to the kitchen");
      setCart([]);
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["guest", "kitchen-orders"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not place your order."),
  });

  function adjustSimpleQty(menuItemId: string, delta: number) {
    const key = lineKey(menuItemId, []);
    setCart((lines) => {
      const existing = lines.find((l) => l.key === key);
      const nextQty = Math.max(0, (existing?.quantity ?? 0) + delta);
      if (nextQty === 0) return lines.filter((l) => l.key !== key);
      if (existing) return lines.map((l) => (l.key === key ? { ...l, quantity: nextQty } : l));
      return [...lines, { key, menuItemId, optionIds: [], quantity: nextQty }];
    });
  }

  function addCustomizedLine(menuItemId: string, optionIds: string[], quantity: number) {
    const key = lineKey(menuItemId, optionIds);
    setCart((lines) => {
      const existing = lines.find((l) => l.key === key);
      if (existing) return lines.map((l) => (l.key === key ? { ...l, quantity: l.quantity + quantity } : l));
      return [...lines, { key, menuItemId, optionIds, quantity }];
    });
  }

  function adjustLineQty(key: string, delta: number) {
    setCart((lines) => {
      const next = lines
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0);
      return next;
    });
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

  const cartCount = cart.reduce((s, l) => s + l.quantity, 0);
  const cartTotal = cart.reduce((sum, l) => {
    const mi = byId.get(l.menuItemId);
    return sum + (mi ? lineUnitPrice(mi, l.optionIds) * l.quantity : 0);
  }, 0);
  const simpleQtyFor = (menuItemId: string) => cart.find((l) => l.key === lineKey(menuItemId, []))?.quantity ?? 0;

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
              categorized.map(({ name, items }) => {
                if (items.length === 0) return null;
                return (
                  <div key={name} className="mb-10">
                    <div className="text-[11px] uppercase tracking-widest text-subtle">{name}</div>
                    <ul className="mt-4 divide-y divide-hairline border border-hairline">
                      {items.map((m) => {
                        const hasOptions = (m.optionGroups ?? []).length > 0;
                        return (
                          <li key={m.id} className="flex items-center justify-between gap-3 p-4">
                            <div>
                              <div className="font-medium text-sm">{m.name}</div>
                              <div className="text-xs text-subtle">{currency(m.price)}</div>
                            </div>
                            {hasOptions ? (
                              <CustomizeDialog menuItem={m} onAdd={(optionIds, qty) => addCustomizedLine(m.id, optionIds, qty)} />
                            ) : (
                              <div className="flex items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => adjustSimpleQty(m.id, -1)}
                                  className="p-1.5 border border-hairline text-subtle hover:text-foreground"
                                >
                                  <Minus className="h-3.5 w-3.5" />
                                </button>
                                <span className="w-5 text-center tabular-nums text-sm">{simpleQtyFor(m.id)}</span>
                                <button
                                  type="button"
                                  onClick={() => adjustSimpleQty(m.id, 1)}
                                  className="p-1.5 border border-hairline text-subtle hover:text-foreground"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </li>
                        );
                      })}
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
                          {(o.items ?? [])
                            .map((i) => {
                              const opts = (i.options ?? []).map((op) => op.name).join(", ");
                              return `${i.quantity}× ${i.menuItem?.name}${opts ? ` (${opts})` : ""}`;
                            })
                            .join(", ")}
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
              <div className="mt-4 space-y-3 border-t border-hairline pt-4">
                {cart.map((line) => {
                  const mi = byId.get(line.menuItemId);
                  if (!mi) return null;
                  const opts = optionNames(mi, line.optionIds);
                  return (
                    <div key={line.key} className="flex items-start justify-between gap-3 text-sm">
                      <div className="min-w-0">
                        <div className="font-medium">{mi.name}</div>
                        {opts.length > 0 && <div className="text-xs text-subtle">{opts.join(", ")}</div>}
                        <div className="mt-1 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => adjustLineQty(line.key, -1)}
                            className="p-1 border border-hairline text-subtle hover:text-foreground"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-4 text-center tabular-nums text-xs">{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() => adjustLineQty(line.key, 1)}
                            className="p-1 border border-hairline text-subtle hover:text-foreground"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setCart((lines) => lines.filter((l) => l.key !== line.key))}
                            className="ml-1 p-1 text-subtle hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">
                        {currency(lineUnitPrice(mi, line.optionIds) * line.quantity)}
                      </span>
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

// Shown only for menu items that actually have option groups configured —
// an item with none keeps the plain one-click +/- row, no dialog at all.
function CustomizeDialog({
  menuItem,
  onAdd,
}: {
  menuItem: MenuItem;
  onAdd: (optionIds: string[], quantity: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const groups = menuItem.optionGroups ?? [];
  const [selections, setSelections] = useState<Record<string, string[]>>({});
  const [quantity, setQuantity] = useState(1);

  const reset = () => {
    setSelections({});
    setQuantity(1);
  };

  const isValid = groups.every((g) => {
    const picked = selections[g.id] ?? [];
    return picked.length >= g.minSelect && picked.length <= g.maxSelect;
  });

  const totalPrice =
    Number(menuItem.price) +
    groups
      .flatMap((g) => g.options)
      .filter((o) => Object.values(selections).flat().includes(o.id))
      .reduce((sum, o) => sum + Number(o.priceDelta), 0);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger className="btn-ghost text-xs inline-flex items-center gap-1.5">
        <Settings2 className="h-3.5 w-3.5" /> Customize
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">{menuItem.name}</DialogTitle>
        </DialogHeader>
        <div className="space-y-5">
          {groups.map((g) => {
            const picked = selections[g.id] ?? [];
            const isSingle = g.maxSelect === 1;
            return (
              <div key={g.id}>
                <Label>
                  {g.name}
                  {g.minSelect > 0 && <span className="text-destructive"> *</span>}
                  {!isSingle && <span className="text-subtle font-normal"> — pick any number</span>}
                </Label>
                {isSingle ? (
                  <RadioGroup
                    className="mt-2"
                    value={picked[0] ?? ""}
                    onValueChange={(v) => setSelections((s) => ({ ...s, [g.id]: [v] }))}
                  >
                    {g.options.map((o) => (
                      <label key={o.id} className="flex items-center justify-between gap-3 py-1 text-sm">
                        <span className="flex items-center gap-2">
                          <RadioGroupItem value={o.id} />
                          {o.name}
                        </span>
                        {Number(o.priceDelta) !== 0 && (
                          <span className="text-xs text-subtle">
                            {Number(o.priceDelta) > 0 ? "+" : ""}
                            {currency(o.priceDelta)}
                          </span>
                        )}
                      </label>
                    ))}
                  </RadioGroup>
                ) : (
                  <div className="mt-2 space-y-1">
                    {g.options.map((o) => {
                      const checked = picked.includes(o.id);
                      const atMax = picked.length >= g.maxSelect && !checked;
                      return (
                        <label key={o.id} className="flex items-center justify-between gap-3 py-1 text-sm">
                          <span className="flex items-center gap-2">
                            <Checkbox
                              checked={checked}
                              disabled={atMax}
                              onCheckedChange={(v) =>
                                setSelections((s) => ({
                                  ...s,
                                  [g.id]: v ? [...picked, o.id] : picked.filter((id) => id !== o.id),
                                }))
                              }
                            />
                            {o.name}
                          </span>
                          {Number(o.priceDelta) !== 0 && (
                            <span className="text-xs text-subtle">
                              {Number(o.priceDelta) > 0 ? "+" : ""}
                              {currency(o.priceDelta)}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          <div className="flex items-center justify-between border-t border-hairline pt-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="p-1.5 border border-hairline text-subtle hover:text-foreground"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="w-5 text-center tabular-nums text-sm">{quantity}</span>
              <button
                type="button"
                onClick={() => setQuantity((q) => q + 1)}
                className="p-1.5 border border-hairline text-subtle hover:text-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <span className="font-semibold tabular-nums">{currency(totalPrice * quantity)}</span>
          </div>

          <button
            type="button"
            disabled={!isValid}
            onClick={() => {
              onAdd(Object.values(selections).flat(), quantity);
              setOpen(false);
              reset();
            }}
            className="btn-primary w-full justify-center disabled:opacity-50"
          >
            Add to order
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
