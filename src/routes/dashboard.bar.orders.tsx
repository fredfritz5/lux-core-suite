import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Receipt, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listAreas, listTables, listSeats } from "@/lib/api/bar";
import { listDrinks } from "@/lib/api/barDrinks";
import {
  listBarOrders,
  createBarOrder,
  startPreparingBarOrder,
  markBarOrderServed,
  cancelBarOrder,
  payBarOrder,
  type BarOrder,
  type BarOrderStatus,
} from "@/lib/api/barOrders";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/bar/orders")({
  head: () => ({ meta: [{ title: "Orders — Bar & Lounge" }, { name: "robots", content: "noindex" }] }),
  component: BarOrdersPage,
});

const STATUS_LABEL: Record<BarOrderStatus, string> = {
  OPEN: "Open",
  PREPARING: "Preparing",
  SERVED: "Served",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

const STATUS_TONE: Record<BarOrderStatus, string> = {
  OPEN: "bg-subtle/20 text-subtle",
  PREPARING: "bg-amber-500/15 text-amber-600",
  SERVED: "bg-blue-500/15 text-blue-600",
  PAID: "bg-primary text-primary-foreground",
  CANCELLED: "bg-destructive/15 text-destructive",
};

function orderTotal(order: BarOrder) {
  return order.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
}

function BarOrdersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const areas = useQuery({ queryKey: ["bar", "areas", filterPropertyId], queryFn: listAreas, enabled: isReady });
  const tables = useQuery({ queryKey: ["bar", "tables", filterPropertyId], queryFn: () => listTables(), enabled: isReady });
  const seats = useQuery({ queryKey: ["bar", "seats", filterPropertyId], queryFn: () => listSeats(), enabled: isReady });
  const drinks = useQuery({ queryKey: ["bar", "drinks", "", filterPropertyId], queryFn: () => listDrinks(), enabled: isReady });
  const orders = useQuery({ queryKey: ["bar", "orders", filterPropertyId], queryFn: listBarOrders, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["bar", "orders"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [tableId, setTableId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [cart, setCart] = useState<{ drinkId: string; quantity: number }[]>([]);
  const [drinkToAdd, setDrinkToAdd] = useState("");

  const create = useMutation({
    mutationFn: () =>
      createBarOrder({
        tableId: tableId || undefined,
        guestName: guestName || undefined,
        items: cart,
      }),
    onSuccess: () => {
      toast.success("Order created");
      setTableId("");
      setGuestName("");
      setCart([]);
      invalidate();
    },
    onError,
  });

  const startPreparing = useMutation({ mutationFn: startPreparingBarOrder, onSuccess: invalidate, onError });
  const markServed = useMutation({ mutationFn: markBarOrderServed, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelBarOrder, onSuccess: invalidate, onError });
  const pay = useMutation({
    mutationFn: ({ id, method }: { id: string; method: "CASH" | "CARD" }) => payBarOrder(id, method),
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

  const areaRows = areas.data ?? [];
  const tableRows = tables.data ?? [];
  const drinkRows = drinks.data ?? [];
  const orderRows = orders.data ?? [];

  const drinkName = (id: string) => drinkRows.find((d) => d.id === id)?.name ?? "Drink";
  const drinkPrice = (id: string) => Number(drinkRows.find((d) => d.id === id)?.price ?? 0);
  const cartTotal = cart.reduce((sum, item) => sum + drinkPrice(item.drinkId) * item.quantity, 0);

  const addToCart = () => {
    if (!drinkToAdd) return;
    setCart((prev) => {
      const existing = prev.find((i) => i.drinkId === drinkToAdd);
      if (existing) return prev.map((i) => (i.drinkId === drinkToAdd ? { ...i, quantity: i.quantity + 1 } : i));
      return [...prev, { drinkId: drinkToAdd, quantity: 1 }];
    });
    setDrinkToAdd("");
  };
  const removeFromCart = (drinkId: string) => setCart((prev) => prev.filter((i) => i.drinkId !== drinkId));

  return (
    <OpsShell brand="Hospitality" role={`Bar & Lounge · ${user!.email}`} items={useNavForRole(user!.role)} propertySwitcher>
      <div className="flex items-center gap-3">
        <Receipt className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Orders</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Take a tab, settle it with cash or card — works whether or not this property runs Accommodation.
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
              <span className="text-subtle">Table (optional)</span>
              <select value={tableId} onChange={(e) => setTableId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Walk-in / no table</option>
                {tableRows.map((t) => {
                  const area = areaRows.find((a) => a.id === t.areaId);
                  return (
                    <option key={t.id} value={t.id}>
                      {area ? `${area.name} — ${t.name}` : t.name}
                    </option>
                  );
                })}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest name (optional)</span>
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Walk-in" className="border border-hairline bg-background px-3 py-2" />
            </label>

            <div>
              <span className="text-sm text-subtle">Drinks</span>
              <div className="mt-1.5 flex items-center gap-2">
                <select value={drinkToAdd} onChange={(e) => setDrinkToAdd(e.target.value)} className="flex-1 border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="">Select a drink…</option>
                  {drinkRows.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} — {currency(Number(d.price))}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={addToCart} disabled={!drinkToAdd} className="btn-ghost text-xs disabled:opacity-40">
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              {cart.length > 0 && (
                <div className="mt-3 grid gap-1.5">
                  {cart.map((item) => (
                    <div key={item.drinkId} className="flex items-center justify-between text-xs">
                      <span>
                        {item.quantity}× {drinkName(item.drinkId)}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-subtle">{currency(drinkPrice(item.drinkId) * item.quantity)}</span>
                        <button type="button" onClick={() => removeFromCart(item.drinkId)} className="text-subtle hover:text-destructive">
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
                        {order.table?.name ?? order.guestName ?? "Walk-in"}
                      </div>
                      <div className="text-[11px] text-subtle">
                        {order.items.map((i) => `${i.quantity}× ${i.drink?.name ?? "Drink"}`).join(", ")} · {currency(orderTotal(order))}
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
