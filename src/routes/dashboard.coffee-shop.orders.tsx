import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Receipt, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listCounters, listSeatingAreas } from "@/lib/api/coffeeShop";
import { listMenuItems } from "@/lib/api/coffeeShopMenu";
import { listModifierGroups } from "@/lib/api/coffeeShopModifiers";
import {
  listCoffeeShopOrders,
  createCoffeeShopOrder,
  startPreparingCoffeeShopOrder,
  markCoffeeShopOrderServed,
  cancelCoffeeShopOrder,
  payCoffeeShopOrder,
  type CoffeeShopOrder,
  type CoffeeShopOrderStatus,
} from "@/lib/api/coffeeShopOrders";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/coffee-shop/orders")({
  head: () => ({ meta: [{ title: "Orders — Coffee Shop" }, { name: "robots", content: "noindex" }] }),
  component: CoffeeShopOrdersPage,
});

const STATUS_LABEL: Record<CoffeeShopOrderStatus, string> = {
  OPEN: "Open",
  PREPARING: "Preparing",
  SERVED: "Served",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

const STATUS_TONE: Record<CoffeeShopOrderStatus, string> = {
  OPEN: "bg-subtle/20 text-subtle",
  PREPARING: "bg-amber-500/15 text-amber-600",
  SERVED: "bg-blue-500/15 text-blue-600",
  PAID: "bg-primary text-primary-foreground",
  CANCELLED: "bg-destructive/15 text-destructive",
};

function orderTotal(order: CoffeeShopOrder) {
  return order.items.reduce((sum, item) => {
    const modifiersTotal = item.modifiers.reduce((s, m) => s + Number(m.priceDelta), 0);
    return sum + (Number(item.unitPrice) + modifiersTotal) * item.quantity;
  }, 0);
}

type CartLine = { menuItemId: string; quantity: number; modifierIds: string[] };

function CoffeeShopOrdersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const counters = useQuery({ queryKey: ["coffee-shop", "counters", filterPropertyId], queryFn: listCounters, enabled: isReady });
  const seatingAreas = useQuery({ queryKey: ["coffee-shop", "seating-areas", filterPropertyId], queryFn: listSeatingAreas, enabled: isReady });
  const menuItems = useQuery({ queryKey: ["coffee-shop", "menu-items", filterPropertyId], queryFn: () => listMenuItems(), enabled: isReady });
  const modifierGroups = useQuery({ queryKey: ["coffee-shop", "modifier-groups", filterPropertyId], queryFn: listModifierGroups, enabled: isReady });
  const orders = useQuery({ queryKey: ["coffee-shop", "orders", filterPropertyId], queryFn: listCoffeeShopOrders, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["coffee-shop", "orders"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [counterId, setCounterId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [itemToAdd, setItemToAdd] = useState("");
  const [pendingModifiers, setPendingModifiers] = useState<string[]>([]);

  const create = useMutation({
    mutationFn: () =>
      createCoffeeShopOrder({
        counterId: counterId || undefined,
        guestName: guestName || undefined,
        items: cart.map((c) => ({ menuItemId: c.menuItemId, quantity: c.quantity, modifierIds: c.modifierIds })),
      }),
    onSuccess: () => {
      toast.success("Order created");
      setCounterId("");
      setGuestName("");
      setCart([]);
      invalidate();
    },
    onError,
  });

  const startPreparing = useMutation({ mutationFn: startPreparingCoffeeShopOrder, onSuccess: invalidate, onError });
  const markServed = useMutation({ mutationFn: markCoffeeShopOrderServed, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelCoffeeShopOrder, onSuccess: invalidate, onError });
  const pay = useMutation({
    mutationFn: ({ id, method }: { id: string; method: "CASH" | "CARD" }) => payCoffeeShopOrder(id, method),
    onSuccess: () => {
      toast.success("Payment recorded");
      invalidate();
    },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const counterRows = counters.data ?? [];
  const itemRows = (menuItems.data ?? []).filter((m) => m.isAvailable);
  const groupRows = modifierGroups.data ?? [];
  const orderRows = orders.data ?? [];

  const findItem = (id: string) => itemRows.find((m) => m.id === id);
  const itemName = (id: string) => findItem(id)?.name ?? "Item";
  const groupsForItem = (menuItemId: string) => {
    const item = findItem(menuItemId);
    if (!item) return [];
    return item.modifierLinks
      .map((link) => groupRows.find((g) => g.id === link.modifierGroupId))
      .filter((g): g is NonNullable<typeof g> => Boolean(g));
  };
  const lineTotal = (line: CartLine) => {
    const item = findItem(line.menuItemId);
    if (!item) return 0;
    const modTotal = groupsForItem(line.menuItemId)
      .flatMap((g) => g.modifiers)
      .filter((m) => line.modifierIds.includes(m.id))
      .reduce((s, m) => s + Number(m.priceDelta), 0);
    return (Number(item.price) + modTotal) * line.quantity;
  };
  const cartTotal = cart.reduce((sum, line) => sum + lineTotal(line), 0);

  const pendingGroups = itemToAdd ? groupsForItem(itemToAdd) : [];

  const addToCart = () => {
    if (!itemToAdd) return;
    for (const g of pendingGroups) {
      const picked = pendingModifiers.filter((id) => g.modifiers.some((m) => m.id === id));
      if (picked.length < g.minSelect || picked.length > g.maxSelect) {
        toast.error(`Select ${g.minSelect === g.maxSelect ? g.minSelect : `${g.minSelect}-${g.maxSelect}`} option(s) for "${g.name}".`);
        return;
      }
    }
    setCart((prev) => [...prev, { menuItemId: itemToAdd, quantity: 1, modifierIds: pendingModifiers }]);
    setItemToAdd("");
    setPendingModifiers([]);
  };
  const removeFromCart = (index: number) => setCart((prev) => prev.filter((_, i) => i !== index));

  return (
    <OpsShell brand="Hospitality" role={`Coffee Shop · ${user!.email}`} items={useNavForRole(user!.role)} propertySwitcher>
      <div className="flex items-center gap-3">
        <Receipt className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Orders</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Take a counter order, settle it with cash or card — works whether or not this property runs Accommodation.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New order">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (cart.length === 0) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Counter (optional)</span>
              <select value={counterId} onChange={(e) => setCounterId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Walk-in / no counter</option>
                {counterRows.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest name (optional)</span>
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Walk-in" className="border border-hairline bg-background px-3 py-2" />
            </label>

            <div>
              <span className="text-sm text-subtle">Items</span>
              <div className="mt-1.5 flex items-center gap-2">
                <select
                  value={itemToAdd}
                  onChange={(e) => {
                    setItemToAdd(e.target.value);
                    setPendingModifiers([]);
                  }}
                  className="flex-1 border border-hairline bg-background px-3 py-2 text-sm"
                >
                  <option value="">Select an item…</option>
                  {itemRows.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} — {currency(Number(m.price))}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={addToCart} disabled={!itemToAdd} className="btn-ghost text-xs disabled:opacity-40">
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {pendingGroups.length > 0 && (
                <div className="mt-2 grid gap-2 border border-hairline p-2">
                  {pendingGroups.map((g) => {
                    const isSingle = g.maxSelect === 1;
                    return (
                      <div key={g.id}>
                        <span className="text-[11px] font-medium">
                          {g.name}
                          {g.minSelect > 0 && <span className="text-destructive"> *</span>}
                        </span>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {g.modifiers.map((m) => {
                            const checked = pendingModifiers.includes(m.id);
                            return (
                              <label key={m.id} className="flex items-center gap-1 text-[11px]">
                                <input
                                  type={isSingle ? "radio" : "checkbox"}
                                  name={isSingle ? g.id : undefined}
                                  checked={checked}
                                  onChange={(e) =>
                                    setPendingModifiers((prev) => {
                                      const withoutGroup = prev.filter((id) => !g.modifiers.some((gm) => gm.id === id));
                                      if (!e.target.checked) return isSingle ? withoutGroup : prev.filter((id) => id !== m.id);
                                      return isSingle ? [...withoutGroup, m.id] : [...prev, m.id];
                                    })
                                  }
                                />
                                {m.name}
                                {Number(m.priceDelta) !== 0 && <span className="text-subtle">({currency(Number(m.priceDelta))})</span>}
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {cart.length > 0 && (
                <div className="mt-3 grid gap-1.5">
                  {cart.map((line, index) => (
                    <div key={index} className="flex items-center justify-between text-xs">
                      <span>
                        {line.quantity}× {itemName(line.menuItemId)}
                        {line.modifierIds.length > 0 && (
                          <span className="text-subtle">
                            {" "}
                            ({groupsForItem(line.menuItemId).flatMap((g) => g.modifiers).filter((m) => line.modifierIds.includes(m.id)).map((m) => m.name).join(", ")})
                          </span>
                        )}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-subtle">{currency(lineTotal(line))}</span>
                        <button type="button" onClick={() => removeFromCart(index)} className="text-subtle hover:text-destructive">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="mt-1 flex items-center justify-between border-t border-hairline pt-1.5 text-xs font-semibold">
                    <span>Total</span>
                    <span>{currency(cartTotal)}</span>
                  </div>
                </div>
              )}
            </div>

            <button type="submit" disabled={create.isPending || cart.length === 0} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create order
            </button>
          </form>
        </Panel>

        <Panel title="Orders">
          {orders.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : orderRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No orders yet — take your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {orderRows.map((order) => (
                <div key={order.id} className="p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="font-medium">
                        {order.counter?.name ?? order.guestName ?? "Walk-in"}
                      </div>
                      <div className="text-[11px] text-subtle">
                        {order.items.map((i) => `${i.quantity}× ${i.menuItem?.name ?? "Item"}`).join(", ")} · {currency(orderTotal(order))}
                      </div>
                    </div>
                    <span className={`shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[order.status]}`}>
                      {STATUS_LABEL[order.status]}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {order.status === "OPEN" && (
                      <button onClick={() => startPreparing.mutate(order.id)} className="btn-ghost text-xs">
                        Start preparing
                      </button>
                    )}
                    {order.status === "PREPARING" && (
                      <button onClick={() => markServed.mutate(order.id)} className="btn-ghost text-xs">
                        Mark served
                      </button>
                    )}
                    {order.status === "SERVED" && (
                      <>
                        <button onClick={() => pay.mutate({ id: order.id, method: "CASH" })} disabled={pay.isPending} className="btn-primary text-xs disabled:opacity-50">
                          Pay cash
                        </button>
                        <button onClick={() => pay.mutate({ id: order.id, method: "CARD" })} disabled={pay.isPending} className="btn-ghost text-xs disabled:opacity-50">
                          Pay card
                        </button>
                      </>
                    )}
                    {(order.status === "OPEN" || order.status === "PREPARING" || order.status === "SERVED") && (
                      <button onClick={() => cancel.mutate(order.id)} className="text-subtle hover:text-destructive">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}
