import { ChargeToRoomPanel } from "@/components/payments/ChargeToRoomPanel";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Split, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listAreas, listTables, listSeats } from "@/lib/api/bar";
import { listRooms } from "@/lib/api/tenants";
import { listDrinks, type BarDrink } from "@/lib/api/barDrinks";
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
  voidBarOrderItem,
  holdBarOrder,
  resumeBarOrder,
  mergeBarOrders,
  type BarOrder,
  type BarOrderStatus,
  type CreateBarOrderItemInput,
} from "@/lib/api/barOrders";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/shared/PageHeader";

export const Route = createFileRoute("/dashboard/bar/orders")({
  head: () => ({ meta: [{ title: "Orders | Bar & Lounge" }, { name: "robots", content: "noindex" }] }),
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

const STATUS_VARIANT: Record<BarOrderStatus, "neutral" | "warning" | "info" | "success" | "error"> = {
  OPEN: "neutral",
  PREPARING: "warning",
  SERVED: "info",
  PAID: "success",
  VOIDED: "error",
  CANCELLED: "error",
};

function orderTotal(order: BarOrder) {
  return order.items.reduce((sum, item) => {
    if (item.voidedAt) return sum;
    const modifiersTotal = (item.modifiers ?? []).reduce((s, m) => s + Number(m.priceDelta), 0);
    return sum + (Number(item.unitPrice) + modifiersTotal) * item.quantity;
  }, 0);
}

function BarOrdersPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const areas = useQuery({ queryKey: ["bar", "areas", filterPropertyId], queryFn: listAreas, enabled: isReady });
  const tables = useQuery({ queryKey: ["bar", "tables", filterPropertyId], queryFn: () => listTables(), enabled: isReady });
  const seats = useQuery({ queryKey: ["bar", "seats", filterPropertyId], queryFn: () => listSeats(), enabled: isReady });
  const drinks = useQuery({ queryKey: ["bar", "drinks", "", filterPropertyId], queryFn: () => listDrinks(), enabled: isReady });
  const orders = useQuery({ queryKey: ["bar", "orders", filterPropertyId], queryFn: listBarOrders, enabled: isReady });
  const rooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(), enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["bar", "orders"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [tableId, setTableId] = useState("");
  const [seatId, setSeatId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [cart, setCart] = useState<{ key: string; drinkId: string; variantId?: string; modifierIds: string[]; name: string; quantity: number; unitPrice: number }[]>([]);
  const [drinkToAdd, setDrinkToAdd] = useState("");
  const [variantToAdd, setVariantToAdd] = useState("");
  const [modifiersToAdd, setModifiersToAdd] = useState<string[]>([]);

  const variantsForDrink = useQuery({
    queryKey: ["item-variants", "bar_drink", drinkToAdd],
    queryFn: () => listItemVariants("bar_drink", drinkToAdd),
    enabled: Boolean(drinkToAdd),
  });

  const create = useMutation({
    mutationFn: () =>
      createBarOrder({
        tableId: tableId || undefined,
        seatId: seatId || undefined,
        roomId: roomId || undefined,
        guestName: guestName || undefined,
        guestPhone: guestPhone || undefined,
        items: cart.map((c) => ({ drinkId: c.drinkId, variantId: c.variantId, modifierIds: c.modifierIds.length > 0 ? c.modifierIds : undefined, quantity: c.quantity })),
      }),
    onSuccess: () => {
      toast.success("Order created");
      setTableId("");
      setSeatId("");
      setRoomId("");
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
  const seatRows = seats.data ?? [];
  const roomRows = rooms.data ?? [];
  const drinkRows = drinks.data ?? [];
  const orderRows = orders.data ?? [];
  const variantRows = variantsForDrink.data ?? [];

const selectedDrink = drinkRows.find((d) => d.id === drinkToAdd);
  const modifierGroupsForSelectedDrink = (selectedDrink?.modifierLinks ?? []).map((l) => l.modifierGroup);

  const addToCart = () => {
    if (!drinkToAdd) return;
    const drink = drinkRows.find((d) => d.id === drinkToAdd);
    if (!drink) return;
    const variant = variantRows.find((v) => v.id === variantToAdd);
    const allModifiers = modifierGroupsForSelectedDrink.flatMap((g) => g.modifiers);
    const selectedModifiers = allModifiers.filter((m) => modifiersToAdd.includes(m.id));
    const modifiersTotal = selectedModifiers.reduce((sum, m) => sum + Number(m.priceDelta), 0);
    const unitPrice = (variant ? Number(variant.priceOverride) : Number(drink.price)) + modifiersTotal;
    const modNames = selectedModifiers.map((m) => m.name).join(", ");
    const name = [drink.name, variant?.name, modNames].filter(Boolean).join(" · ");
    setCart((prev) => [
      ...prev,
      { key: `${drinkToAdd}-${variantToAdd}-${Date.now()}`, drinkId: drinkToAdd, variantId: variantToAdd || undefined, modifierIds: modifiersToAdd, name, quantity: 1, unitPrice },
    ]);
    setDrinkToAdd("");
    setVariantToAdd("");
    setModifiersToAdd([]);
  };
  const removeFromCart = (key: string) => setCart((prev) => prev.filter((i) => i.key !== key));
  const cartTotal = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

  return (
    <OpsShell brand="Hospitality" role={`Bar & Lounge · ${user!.email}`} items={navItems} propertySwitcher>
      <PageHeader title="Orders" subtitle="Open a tab, add rounds as they order, split checks, settle with cash, card, or M-Pesa." />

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
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Table (optional)</span>
                <select value={tableId} onChange={(e) => setTableId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                  <option value="">No table</option>
                  {tableRows.map((t) => {
                    const area = areaRows.find((a) => a.id === t.areaId);
                    return (
                      <option key={t.id} value={t.id}>
                        {area ? `${area.name} · ${t.name}` : t.name}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Seat (optional)</span>
                <select value={seatId} onChange={(e) => setSeatId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                  <option value="">No seat</option>
                  {seatRows.map((s) => {
                    const area = areaRows.find((a) => a.id === s.areaId);
                    return (
                      <option key={s.id} value={s.id}>
                        {area ? `${area.name} · ${s.name}` : s.name}
                      </option>
                    );
                  })}
                </select>
              </label>
            </div>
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
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Bill to room (optional)</span>
              <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Pay directly</option>
                {roomRows.map((r) => (
                  <option key={r.id} value={r.id}>
                    Room {r.label}
                  </option>
                ))}
              </select>
            </label>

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
                      {d.name} · {currency(Number(d.price))}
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
                      {v.name} · {currency(Number(v.priceOverride))}
                    </option>
                  ))}
                </select>
              )}
              {drinkToAdd && modifierGroupsForSelectedDrink.length > 0 && (
                <div className="mt-1.5 grid gap-1.5 border border-hairline p-2">
                  {modifierGroupsForSelectedDrink.map((group) => (
                    <div key={group.id}>
                      <div className="text-[10px] uppercase tracking-wide text-subtle">{group.name}</div>
                      {group.modifiers.map((m) => (
                        <label key={m.id} className="flex items-center gap-1.5 text-xs">
                          <Checkbox
                            checked={modifiersToAdd.includes(m.id)}
                            onCheckedChange={(v) => setModifiersToAdd((prev) => (v ? [...prev, m.id] : prev.filter((id) => id !== m.id)))}
                          />
                          {m.name}
                          {Number(m.priceDelta) > 0 && ` (+${currency(Number(m.priceDelta))})`}
                        </label>
                      ))}
                    </div>
                  ))}
                </div>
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
                  <div className="mt-2 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
                    <span className="text-xs font-medium text-subtle">Total</span>
                    <span className="text-base font-semibold tabular-nums text-foreground">{currency(cartTotal)}</span>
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
            <p className="p-8 text-center text-sm text-subtle">No orders yet. Take your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {orderRows.map((order) => (
                <BarOrderRow
                  key={order.id}
                  order={order}
                  drinks={drinkRows}
                  mergeCandidates={orderRows.filter((c) => c.id !== order.id && !["PAID", "VOIDED", "CANCELLED"].includes(c.status))}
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
  mergeCandidates,
  onStartPreparing,
  onMarkServed,
  onCancel,
  onChanged,
}: {
  order: BarOrder;
  drinks: BarDrink[];
  mergeCandidates: BarOrder[];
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
  const [holdOpen, setHoldOpen] = useState(false);
  const [holdReason, setHoldReasonState] = useState("");
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [cardCheckoutUrl, setCardCheckoutUrl] = useState<string | null>(null);

  const balance = useQuery({ queryKey: ["bar-order-balance", order.id], queryFn: () => getBarOrderBalance(order.id), enabled: payable });
  // Refetch on error, not just success — a 409 usually means the order's
  // real state moved out from under this card (e.g. voided elsewhere);
  // without this the card keeps showing a now-invalid action that just
  // 409s again on every retry.
  const onError = (error: unknown) => {
    toast.error(error instanceof ApiError ? error.message : "That action failed.");
    onChanged();
  };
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
      if (data.paymentPending && data.checkoutUrl) {
        setCardCheckoutUrl(data.checkoutUrl);
        setPayAmount("");
        return;
      }
      toast.success(data.status === "PAID" ? "Payment recorded. Order settled" : "Partial payment recorded");
      setPayAmount("");
      onChanged();
      refreshBalance();
    },
    onError,
  });

  const payMpesa = useMutation({
    mutationFn: () => payBarOrder(order.id, { method: "MPESA", amount: payAmount ? Number(payAmount) : undefined, phoneNumber: mpesaPhone }),
    onSuccess: () => {
      toast.success("M-Pesa prompt sent. Order settles once the guest enters their PIN");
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

  const doHold = useMutation({
    mutationFn: () => holdBarOrder(order.id, { reason: holdReason || undefined }),
    onSuccess: () => {
      toast.success("Tab put on hold");
      setHoldOpen(false);
      setHoldReasonState("");
      onChanged();
    },
    onError,
  });

  const doResume = useMutation({
    mutationFn: () => resumeBarOrder(order.id),
    onSuccess: () => {
      toast.success("Tab resumed");
      onChanged();
    },
    onError,
  });

  const doVoidItem = useMutation({
    mutationFn: (itemId: string) => voidBarOrderItem(order.id, itemId, {}),
    onSuccess: () => {
      toast.success("Line voided");
      onChanged();
      refreshBalance();
    },
    onError,
  });

  const doMerge = useMutation({
    mutationFn: () => mergeBarOrders(order.id, mergeTargetId),
    onSuccess: () => {
      toast.success("Tab merged");
      setMergeOpen(false);
      setMergeTargetId("");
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
            {order.isOnHold && <Badge variant="warning" className="ml-1.5 text-[9px] uppercase tracking-wide">On hold</Badge>}
          </div>
          <div className="mt-0.5 text-[11px] text-subtle">Total: {currency(orderTotal(order))}</div>
        </div>
        <Badge variant={STATUS_VARIANT[order.status]} className="shrink-0 text-[10px] uppercase tracking-wide">{STATUS_LABEL[order.status]}</Badge>
      </div>

      {(() => {
        const canVoidLines = !["PAID", "VOIDED", "CANCELLED"].includes(order.status) && !(payable && (balance.data?.totalPaid ?? 0) > 0);
        return (
          <ul className="mt-1.5 space-y-0.5 text-[11px] text-subtle">
            {order.items.map((item) => (
              <li key={item.id} className={`flex items-center justify-between gap-1.5 ${item.voidedAt ? "line-through opacity-50" : ""}`}>
                <span>
                  {item.quantity}× {item.comboId ? item.comboName : item.drink?.name ?? "Drink"}
                  {item.variantName && ` (${item.variantName})`}
                  {(item.modifiers ?? []).length > 0 && ` (${(item.modifiers ?? []).map((m) => m.name).join(", ")})`}
                </span>
                {canVoidLines && !item.voidedAt && (
                  <button onClick={() => doVoidItem.mutate(item.id)} className="shrink-0 text-destructive hover:underline">
                    void
                  </button>
                )}
              </li>
            ))}
          </ul>
        );
      })()}

      {payable && due !== undefined && (
        <div className="mt-3 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
          <span className="text-[11px] uppercase tracking-wide text-subtle">Balance due</span>
          <span className={`text-base font-semibold tabular-nums ${balance.data!.totalPaid > 0 ? "text-primary" : "text-foreground"}`}>
            {currency(due)}
            {balance.data!.totalPaid > 0 && <span className="ml-1 text-[11px] font-normal text-subtle">({currency(balance.data!.totalPaid)} paid)</span>}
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
            {balance.data && balance.data.totalPaid > 0 ? "Already part-paid. Can't discount now" : "Apply discount"}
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

      {holdOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <Input placeholder="Reason (optional)" className="h-7 text-[11px]" value={holdReason} onChange={(e) => setHoldReasonState(e.target.value)} />
          <button onClick={() => doHold.mutate()} disabled={doHold.isPending} className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50">
            Confirm hold
          </button>
        </div>
      )}

      {mergeOpen && (
        <div className="mt-2 flex items-center gap-1.5">
          <Select value={mergeTargetId} onValueChange={setMergeTargetId}>
            <SelectTrigger className="h-7 text-[11px]">
              <SelectValue placeholder="Merge into which tab?" />
            </SelectTrigger>
            <SelectContent>
              {mergeCandidates.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.table?.name ?? c.guestName ?? "Walk-in"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <button onClick={() => doMerge.mutate()} disabled={!mergeTargetId || doMerge.isPending} className="btn-primary shrink-0 text-[11px] px-2 py-1 disabled:opacity-50">
            Merge
          </button>
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-1.5">
        {order.status === "OPEN" && !order.isOnHold && (
          <button onClick={() => setHoldOpen((v) => !v)} className={holdOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
            Hold
          </button>
        )}
        {order.status === "OPEN" && order.isOnHold && (
          <button onClick={() => doResume.mutate()} disabled={doResume.isPending} className="btn-primary text-[11px] px-2 py-1 disabled:opacity-50">
            Resume
          </button>
        )}
        {isOpenTab && mergeCandidates.length > 0 && (
          <button onClick={() => setMergeOpen((v) => !v)} className={mergeOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
            Merge
          </button>
        )}
        {order.status === "OPEN" && !order.isOnHold && (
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
          <button onClick={() => setDiscountOpen((v) => !v)} className={discountOpen ? "btn-primary text-[11px] px-2 py-1" : "btn-ghost text-[11px] px-2 py-1"}>
            Discount
          </button>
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

      {/* Payment is the moment that closes the sale — a visually distinct,
          larger-touch-target row separated from the compact management
          actions above, per the design system's "payment actions should be
          prominent" rule. */}
      {payable && !order.reservationId && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
          <button
            onClick={() => pay.mutate("CASH")}
            disabled={pay.isPending}
            className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
          >
            Pay cash
          </button>
          <button
            onClick={() => pay.mutate("CARD")}
            disabled={pay.isPending}
            className="inline-flex h-9 items-center justify-center rounded-md border border-input px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
          >
            Pay card
          </button>
          <button
            onClick={() => setMpesaOpen((v) => !v)}
            className={`inline-flex h-9 items-center justify-center rounded-md border px-4 text-xs font-medium transition-colors ${
              mpesaOpen ? "border-primary bg-primary-soft text-primary" : "border-input text-foreground hover:bg-accent"
            }`}
          >
            Pay M-Pesa
          </button>
        </div>
      )}
      {payable && order.reservationId && (
        <div className="mt-3 rounded-md bg-stone/50 px-3 py-2 text-[11px] text-primary">
          Billed to room {order.room?.label ?? ""} · settles at checkout
        </div>
      )}

      {payable && !order.reservationId && <ChargeToRoomPanel sourceType="bar_order" sourceId={order.id} propertyId={order.propertyId} onDone={onChanged} />}

      {cardCheckoutUrl && (
        <CardCheckoutDialog
          checkoutUrl={cardCheckoutUrl}
          settled={order.status === "PAID"}
          onPoll={onChanged}
          onClose={() => {
            setCardCheckoutUrl(null);
            refreshBalance();
          }}
        />
      )}
    </div>
  );
}
