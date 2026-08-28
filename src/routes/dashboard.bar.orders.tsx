import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Receipt, Split, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listAreas, listTables, listSeats } from "@/lib/api/bar";
import { listDrinks } from "@/lib/api/barDrinks";
import { listItemVariants } from "@/lib/api/pricing";
import {
  listBarOrders,
  createBarOrder,
  addItemsToBarOrder,
  startPreparingBarOrder,
  markBarOrderServed,
  cancelBarOrder,
  getBarOrderBalance,
  applyBarOrderDiscount,
  payBarOrder,
  voidBarOrder,
  splitBarOrder,
  type BarOrder,
  type BarOrderStatus,
  type CreateBarOrderItemInput,
} from "@/lib/api/barOrders";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { Input } from "@/components/ui/input";

export const Route = createFileRoute("/dashboard/bar/orders")({
  head: () => ({ meta: [{ title: "Orders — Bar & Lounge" }, { name: "robots", content: "noindex" }] }),
  component: BarOrdersPage,
});

const STATUS_LABEL: Record<BarOrderStatus, string> = {
  OPEN: "Open",
  PREPARING: "Preparing",
  SERVED: "Served",
  PAID: "Paid",
  VOIDED: "Voided",
  CANCELLED: "Cancelled",
};

const STATUS_TONE: Record<BarOrderStatus, string> = {
  OPEN: "bg-subtle/20 text-subtle",
  PREPARING: "bg-amber-500/15 text-amber-600",
  SERVED: "bg-blue-500/15 text-blue-600",
  PAID: "bg-primary text-primary-foreground",
  VOIDED: "bg-destructive/15 text-destructive",
  CANCELLED: "bg-destructive/15 text-destructive",
};

function orderTotal(order: BarOrder) {
  return order.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
}

function BarOrdersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const areas = useQuery({ queryKey: ["bar", "areas", filterPropertyId], queryFn: listAreas, enabled: isReady });
  const tables = useQuery({ queryKey: ["bar", "tables", filterPropertyId], queryFn: () => listTables(), enabled: isReady });
  const drinks = useQuery({ queryKey: ["bar", "drinks", "", filterPropertyId], queryFn: () => listDrinks(), enabled: isReady });
  const orders = useQuery({ queryKey: ["bar", "orders", filterPropertyId], queryFn: listBarOrders, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["bar", "orders"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [tableId, setTableId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [cart, setCart] = useState<{ key: string; drinkId: string; variantId?: string; name: string; quantity: number; unitPrice: number }[]>([]);
  const [drinkToAdd, setDrinkToAdd] = useState("");
  const [variantToAdd, setVariantToAdd] = useState("");

  const variantsForDrink = useQuery({
    queryKey: ["item-variants", "bar_drink", drinkToAdd],
    queryFn: () => listItemVariants("bar_drink", drinkToAdd),
    enabled: Boolean(drinkToAdd),
  });

  const create = useMutation({
    mutationFn: () =>
      createBarOrder({
        tableId: tableId || undefined,
        guestName: guestName || undefined,
        guestPhone: guestPhone || undefined,
        items: cart.map((c) => ({ drinkId: c.drinkId, variantId: c.variantId, quantity: c.quantity })),
      }),
    onSuccess: () => {
      toast.success("Order created");
      setTableId("");
      setGuestName("");
      setGuestPhone("");
      setCart([]);
      invalidate();
    },
    onError,
  });

  const startPreparing = useMutation({ mutationFn: startPreparingBarOrder, onSuccess: invalidate, onError });
  const markServed = useMutation({ mutationFn: markBarOrderServed, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelBarOrder, onSuccess: invalidate, onError });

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
  const variantRows = variantsForDrink.data ?? [];

  const addToCart = () => {
    if (!drinkToAdd) return;
    const drink = drinkRows.find((d) => d.id === drinkToAdd);
    if (!drink) return;
    const variant = variantRows.find((v) => v.id === variantToAdd);
    const unitPrice = variant ? Number(variant.priceOverride) : Number(drink.price);
    const name = variant ? `${drink.name} (${variant.name})` : drink.name;
    setCart((prev) => [...prev, { key: `${drinkToAdd}-${variantToAdd}-${Date.now()}`, drinkId: drinkToAdd, variantId: variantToAdd || undefined, name, quantity: 1, unitPrice }]);
    setDrinkToAdd("");
    setVariantToAdd("");
  };
  const removeFromCart = (key: string) => setCart((prev) => prev.filter((i) => i.key !== key));
  const cartTotal = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  return (
    <OpsShell brand="Hospitality" role={`Bar & Lounge · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Receipt className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Orders</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Open a tab, add rounds as they order, split checks, settle with cash, card, or M-Pesa.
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
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Guest name</span>
                <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Walk-in" className="border border-hairline bg-background px-3 py-2" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Phone (optional)</span>
                <input value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="07..." className="border border-hairline bg-background px-3 py-2" />
              </label>
            </div>

            <div>
              <span className="text-sm text-subtle">Drinks</span>
              <div className="mt-1.5 grid grid-cols-[1fr_auto] gap-2">
                <select
                  value={drinkToAdd}
                  onChange={(e) => {
                    setDrinkToAdd(e.target.value);
                    setVariantToAdd("");
                  }}
                  className="border border-hairline bg-background px-3 py-2 text-sm"
                >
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
              {drinkToAdd && variantRows.length > 0 && (
                <select value={variantToAdd} onChange={(e) => setVariantToAdd(e.target.value)} className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-xs">
                  <option value="">Regular</option>
                  {variantRows.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} — {currency(Number(v.priceOverride))}
                    </option>
                  ))}
                </select>
              )}
              {cart.length > 0 && (
                <div className="mt-3 grid gap-1.5">
                  {cart.map((item) => (
                    <div key={item.key} className="flex items-center justify-between text-xs">
                      <span>
                        {item.quantity}× {item.name}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-subtle">{currency(item.unitPrice * item.quantity)}</span>
                        <button type="button" onClick={() => removeFromCart(item.key)} className="text-subtle hover:text-destructive">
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
                <BarOrderRow
                  key={order.id}
                  order={order}
                  drinks={drinkRows}
                  onStartPreparing={() => startPreparing.mutate(order.id)}
                  onMarkServed={() => markServed.mutate(order.id)}
                  onCancel={() => cancel.mutate(order.id)}
                  onChanged={invalidate}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>
    </OpsShell>
  );
}

function BarOrderRow({
  order,
  drinks,
  onStartPreparing,
  onMarkServed,
  onCancel,
  onChanged,
}: {
  order: BarOrder;
  drinks: { id: string; name: string; price: string }[];
  onStartPreparing: () => void;
  onMarkServed: () => void;
  onCancel: () => void;
  onChanged: () => void;
}) {
  const payable = order.status === "SERVED";
  const [discountOpen, setDiscountOpen] = useState(false);
  const [discountAmount, setDiscountAmount] = useState("");
  const [discountReason, setDiscountReason] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [mpesaOpen, setMpesaOpen] = useState(false);
  const [mpesaPhone, setMpesaPhone] = useState("");
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidReason, setVoidReason] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [drinkToAdd, setDrinkToAdd] = useState("");
  const [splitMode, setSplitMode] = useState(false);
  const [splitItemIds, setSplitItemIds] = useState<string[]>([]);

  const balance = useQuery({ queryKey: ["bar-order-balance", order.id], queryFn: () => getBarOrderBalance(order.id), enabled: payable });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");
  const refreshBalance = () => balance.refetch();

  const applyDiscount = useMutation({
    mutationFn: () => applyBarOrderDiscount(order.id, { discountAmount: Number(discountAmount), discountReason: discountReason || undefined }),
    onSuccess: () => {
      toast.success("Discount applied");
      setDiscountOpen(false);
      setDiscountAmount("");
      setDiscountReason("");
      refreshBalance();
    },
    onError,
  });

  const pay = useMutation({
    mutationFn: (method: "CASH" | "CARD") => payBarOrder(order.id, { method, amount: payAmount ? Number(payAmount) : undefined }),
    onSuccess: (data) => {
      toast.success(data.status === "PAID" ? "Payment recorded — order settled" : "Partial payment recorded");
      setPayAmount("");
      onChanged();
      refreshBalance();
    },
    onError,
  });

  const payMpesa = useMutation({
    mutationFn: () => payBarOrder(order.id, { method: "MPESA", amount: payAmount ? Number(payAmount) : undefined, phoneNumber: mpesaPhone }),
    onSuccess: () => {
      toast.success("M-Pesa prompt sent — order settles once the guest enters their PIN");
      setMpesaOpen(false);
      setMpesaPhone("");
      setPayAmount("");
    },
    onError,
  });

  const doVoid = useMutation({
    mutationFn: () => voidBarOrder(order.id, { reason: voidReason || undefined }),
    onSuccess: () => {
      toast.success("Order voided");
      setVoidOpen(false);
      onChanged();
    },
    onError,
  });

  const addItems = useMutation({
    mutationFn: (items: CreateBarOrderItemInput[]) => addItemsToBarOrder(order.id, items),
    onSuccess: () => {
      toast.success("Added to the tab");
      setAddOpen(false);
      setDrinkToAdd("");
      onChanged();
    },
    onError,
  });

  const split = useMutation({
    mutationFn: () => splitBarOrder(order.id, splitItemIds),
    onSuccess: () => {
      toast.success("Order split into two checks");
      setSplitMode(false);
      setSplitItemIds([]);
      onChanged();
    },
    onError,
  });

  const due = balance.data?.balance;
  const isOpenTab = order.status === "OPEN" || order.status === "PREPARING" || order.status === "SERVED";

  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-medium">
            {order.table?.name ?? order.guestName ?? "Walk-in"}
            {order.guestId && <span className="ml-1.5 text-[10px] font-normal text-primary">· known guest</span>}
          </div>
          <div className="text-[11px] text-subtle">
            {order.items.map((i) => `${i.quantity}× ${i.drink?.name ?? "Drink"}${i.variantName ? ` (${i.variantName})` : ""}`).join(", ")} · {currency(orderTotal(order))}
          </div>
        </div>
        <span className={`shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[order.status]}`}>{STATUS_LABEL[order.status]}</span>
      </div>

      {payable && due !== undefined && (
        <div className="mt-2 flex items-center justify-between text-[11px]">
          <span className="text-subtle">Balance due</span>
          <span className={`font-semibold tabular-nums ${balance.data!.totalPaid > 0 ? "text-primary" : ""}`}>
            {currency(due)}
            {balance.data!.totalPaid > 0 && <span className="text-subtle font-normal"> ({currency(balance.data!.totalPaid)} paid)</span>}
          </span>
        </div>
      )}

      {isOpenTab && addOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <select value={drinkToAdd} onChange={(e) => setDrinkToAdd(e.target.value)} className="h-7 flex-1 border border-hairline bg-background text-[11px]">
            <option value="">Select a drink…</option>
            {drinks.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <button
            onClick={() => addItems.mutate([{ drinkId: drinkToAdd, quantity: 1 }])}
            disabled={!drinkToAdd || addItems.isPending}
            className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Add
          </button>
        </div>
      )}

      {splitMode && (
        <div className="mt-2 space-y-1 border border-hairline p-2">
          <p className="text-[11px] text-subtle">Select items to move to a new check:</p>
          {order.items.map((item) => (
            <label key={item.id} className="flex items-center gap-1.5 text-[11px]">
              <input
                type="checkbox"
                checked={splitItemIds.includes(item.id)}
                onChange={(e) => setSplitItemIds((prev) => (e.target.checked ? [...prev, item.id] : prev.filter((id) => id !== item.id)))}
              />
              {item.quantity}× {item.drink?.name}
            </label>
          ))}
          <button
            onClick={() => split.mutate()}
            disabled={splitItemIds.length === 0 || split.isPending}
            className="btn-primary text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Split off {splitItemIds.length} item{splitItemIds.length === 1 ? "" : "s"}
          </button>
        </div>
      )}

      {payable && discountOpen && (
        <div className="mt-2 grid grid-cols-2 gap-1.5">
          <Input type="number" placeholder="Discount" className="h-7 text-[11px]" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} />
          <Input placeholder="Reason" className="h-7 text-[11px]" value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} />
          <button
            onClick={() => applyDiscount.mutate()}
            disabled={!discountAmount || applyDiscount.isPending || Boolean(balance.data && balance.data.totalPaid > 0)}
            className="btn-primary col-span-2 text-[11px] px-2 py-1 disabled:opacity-50"
          >
            {balance.data && balance.data.totalPaid > 0 ? "Already part-paid — can't discount now" : "Apply discount"}
          </button>
        </div>
      )}

      {payable && due !== undefined && due > 0 && (
        <div className="mt-2">
          <Input type="number" placeholder={`Amount (default: full ${currency(due)})`} className="h-7 text-[11px]" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
        </div>
      )}

      {payable && mpesaOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <Input placeholder="2547XXXXXXXX" className="h-7 text-[11px]" value={mpesaPhone} onChange={(e) => setMpesaPhone(e.target.value)} />
          <button
            onClick={() => payMpesa.mutate()}
            disabled={!/^254\d{9}$/.test(mpesaPhone) || payMpesa.isPending}
            className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50"
          >
            Send STK push
          </button>
        </div>
      )}

      {voidOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <Input placeholder="Reason for voiding" className="h-7 text-[11px]" value={voidReason} onChange={(e) => setVoidReason(e.target.value)} />
          <button onClick={() => doVoid.mutate()} disabled={doVoid.isPending} className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50">
            Confirm void
          </button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {order.status === "OPEN" && (
          <button onClick={onStartPreparing} className="btn-ghost text-[11px] px-2 py-1">
            Start preparing
          </button>
        )}
        {order.status === "PREPARING" && (
          <button onClick={onMarkServed} className="btn-primary text-[11px] px-2 py-1">
            Mark served
          </button>
        )}
        {isOpenTab && (
          <button onClick={() => setAddOpen((v) => !v)} className={addOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
            <Plus className="h-3 w-3" /> Add round
          </button>
        )}
        {isOpenTab && order.items.length > 1 && (
          <button
            onClick={() => setSplitMode((v) => !v)}
            className={splitMode ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}
          >
            <Split className="h-3 w-3" /> Split check
          </button>
        )}
        {payable && (
          <>
            <button onClick={() => setDiscountOpen((v) => !v)} className={discountOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
              Discount
            </button>
            <button onClick={() => pay.mutate("CASH")} disabled={pay.isPending} className="btn-primary text-[11px] px-2 py-1 disabled:opacity-50">
              Pay cash
            </button>
            <button onClick={() => pay.mutate("CARD")} disabled={pay.isPending} className="btn-ghost text-[11px] px-2 py-1 disabled:opacity-50">
              Pay card
            </button>
            <button onClick={() => setMpesaOpen((v) => !v)} className={mpesaOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
              Pay M-Pesa
            </button>
          </>
        )}
        {(order.status === "OPEN" || order.status === "PREPARING" || order.status === "SERVED") && (
          <button onClick={onCancel} className="text-subtle hover:text-destructive">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
        {(order.status === "SERVED" || order.status === "PAID") && (
          <button onClick={() => setVoidOpen((v) => !v)} className={voidOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1 text-destructive"}>
            Void
          </button>
        )}
      </div>
    </div>
  );
}
