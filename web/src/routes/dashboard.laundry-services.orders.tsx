import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listServices } from "@/lib/api/laundryServices";
import { listPayments } from "@/lib/api/payments";
import {
  listOrders,
  createOrder,
  receiveOrder,
  advanceStage,
  markCollected,
  markDelivered,
  cancelOrder,
  payOrder,
  payOrderWithMpesa,
  type LaundryOrderStatus,
} from "@/lib/api/laundryServices";
import { listRooms } from "@/lib/api/tenants";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";
import { PageHeader } from "@/components/shared/PageHeader";

export const Route = createFileRoute("/dashboard/laundry-services/orders")({
  head: () => ({ meta: [{ title: "Orders | Laundry Services" }, { name: "robots", content: "noindex" }] }),
  component: LaundryOrdersPage,
});

// The real production pipeline — a linear chain, one step at a time.
const PIPELINE: LaundryOrderStatus[] = ["RECEIVED", "INSPECTION", "SORTING", "WASHING", "DRYING", "IRONING", "FOLDING", "QUALITY_CHECK", "READY"];

const STATUS_LABEL: Record<LaundryOrderStatus, string> = {
  REQUESTED: "Requested",
  RECEIVED: "Received",
  INSPECTION: "Inspection",
  SORTING: "Sorting",
  WASHING: "Washing",
  DRYING: "Drying",
  IRONING: "Ironing",
  FOLDING: "Folding",
  QUALITY_CHECK: "Quality check",
  READY: "Ready",
  COLLECTED: "Collected",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

type BadgeVariant = NonNullable<BadgeProps["variant"]>;

const STATUS_VARIANT: Record<LaundryOrderStatus, BadgeVariant> = {
  REQUESTED: "neutral",
  RECEIVED: "info",
  INSPECTION: "info",
  SORTING: "info",
  WASHING: "info",
  DRYING: "info",
  IRONING: "info",
  FOLDING: "info",
  QUALITY_CHECK: "info",
  READY: "success",
  COLLECTED: "success",
  DELIVERED: "success",
  CANCELLED: "error",
};

function orderTotal(items: { unitPrice: string; quantity: number }[]) {
  return items.reduce((sum, i) => sum + Number(i.unitPrice) * i.quantity, 0);
}

type CartLine = { serviceId: string; name: string; unitPrice: number; quantity: number };

function LaundryOrdersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const services = useQuery({ queryKey: ["laundry-services", "services", filterPropertyId], queryFn: () => listServices(), enabled: isReady });
  const rooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(), enabled: isReady });
  const orders = useQuery({ queryKey: ["laundry-services", "orders", filterPropertyId], queryFn: listOrders, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["laundry-services", "orders"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [guestName, setGuestName] = useState("");
  const [roomId, setRoomId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [serviceToAdd, setServiceToAdd] = useState("");
  const [mpesaPhoneById, setMpesaPhoneById] = useState<Record<string, string>>({});
  // A LaundryOrder has no "PAID" lifecycle status of its own (payment is
  // tracked purely in the Payment ledger — see laundryOrderService.payOrder's
  // own comment), so unlike Bar/Kitchen/Spa/etc. there's no order field that
  // flips once the gateway confirms. Poll the Payment ledger directly by the
  // paymentId the CARD branch returned instead.
  const [cardCheckout, setCardCheckout] = useState<{ url: string; paymentId: string } | null>(null);
  const cardPayment = useQuery({
    queryKey: ["payments", "laundry_services", filterPropertyId],
    queryFn: () => listPayments(filterPropertyId, { businessUnitId: "laundry_services" }),
    enabled: Boolean(cardCheckout),
  });
  const cardSettled = Boolean(
    cardCheckout && (cardPayment.data ?? []).some((p) => p.id === cardCheckout.paymentId && p.status === "COMPLETED"),
  );

  const create = useMutation({
    mutationFn: () =>
      createOrder({
        guestName: guestName || undefined,
        roomId: roomId || undefined,
        startAtReceived: true,
        items: cart.map((c) => ({ serviceId: c.serviceId, quantity: c.quantity })),
      }),
    onSuccess: () => {
      toast.success("Order logged and received");
      setGuestName("");
      setRoomId("");
      setCart([]);
      invalidate();
    },
    onError,
  });

  const receive = useMutation({ mutationFn: receiveOrder, onSuccess: invalidate, onError });
  const advance = useMutation({ mutationFn: advanceStage, onSuccess: invalidate, onError });
  const collect = useMutation({ mutationFn: markCollected, onSuccess: invalidate, onError });
  const deliver = useMutation({ mutationFn: markDelivered, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelOrder, onSuccess: invalidate, onError });
  const pay = useMutation({
    mutationFn: ({ id, method }: { id: string; method: "CASH" | "CARD" }) => payOrder(id, method),
    onSuccess: (data) => {
      if (data.paymentPending && data.checkoutUrl && data.paymentId) {
        setCardCheckout({ url: data.checkoutUrl, paymentId: data.paymentId });
        return;
      }
      toast.success("Payment recorded");
      invalidate();
    },
    onError,
  });
  const payMpesa = useMutation({
    mutationFn: ({ id, phoneNumber }: { id: string; phoneNumber: string }) => payOrderWithMpesa(id, phoneNumber),
    onSuccess: () => {
      toast.success("M-Pesa prompt sent");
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

  const serviceRows = (services.data ?? []).filter((s) => s.isAvailable);
  const roomRows = rooms.data ?? [];
  const orderRows = orders.data ?? [];
  const cartTotal = cart.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);

  const addToCart = () => {
    if (!serviceToAdd) return;
    const svc = serviceRows.find((s) => s.id === serviceToAdd);
    if (!svc) return;
    setCart((prev) => [...prev, { serviceId: svc.id, name: svc.name, unitPrice: Number(svc.price), quantity: 1 }]);
    setServiceToAdd("");
  };
  const removeFromCart = (index: number) => setCart((prev) => prev.filter((_, i) => i !== index));

  return (
    <OpsShell brand="Hospitality" role={`Laundry Services · ${user!.email}`} items={navItems} propertySwitcher>
      <PageHeader
        title="Orders"
        subtitle="A real production pipeline, not just a drop-off log: Received → Inspection → Sorting → Washing → Drying → Ironing → Folding → Quality Check → Ready."
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="Log a walk-in drop-off">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (cart.length === 0) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest name (optional)</span>
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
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
              <span className="text-sm text-subtle">Items</span>
              <div className="mt-1.5 flex items-center gap-2">
                <select value={serviceToAdd} onChange={(e) => setServiceToAdd(e.target.value)} className="flex-1 border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="">Select a service…</option>
                  {serviceRows.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {currency(Number(s.price))}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={addToCart} disabled={!serviceToAdd} className="btn-ghost text-xs disabled:opacity-40">
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              {cart.length > 0 && (
                <div className="mt-3 grid gap-1.5">
                  {cart.map((line, index) => (
                    <div key={index} className="flex items-center justify-between text-xs">
                      <span>{line.name}</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={1}
                          value={line.quantity}
                          onChange={(e) =>
                            setCart((prev) => prev.map((l, i) => (i === index ? { ...l, quantity: Number(e.target.value) || 1 } : l)))
                          }
                          className="w-14 border border-hairline bg-background px-1 py-0.5"
                        />
                        <span className="text-subtle">{currency(line.unitPrice * line.quantity)}</span>
                        <button type="button" onClick={() => removeFromCart(index)} className="text-subtle hover:text-destructive">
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
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Receive drop-off
            </button>
          </form>
        </Panel>

        <Panel title="Orders">
          {orders.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : orderRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No orders yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {orderRows.map((o) => {
                const inPipeline = PIPELINE.includes(o.status) && o.status !== "READY";
                const payable = o.status === "READY" || o.status === "COLLECTED" || o.status === "DELIVERED";
                return (
                  <div key={o.id} className="p-4">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="font-medium">
                          {o.guestName ?? o.guest?.name ?? "Walk-in"}
                          {o.guestId && <span className="ml-1.5 text-[10px] font-normal text-primary" title="Submitted via Guest Portal">· guest request</span>}
                        </div>
                        <div className="text-[11px] text-subtle">
                          {o.items.map((i) => `${i.quantity}× ${i.service?.name ?? "Item"}`).join(", ")} · {currency(orderTotal(o.items))}
                        </div>
                        {o.reservationId && <div className="text-[11px] text-primary">Billed to room {o.room?.label ?? ""} · settles at checkout</div>}
                      </div>
                      <Badge variant={STATUS_VARIANT[o.status]} className="shrink-0">
                        {STATUS_LABEL[o.status]}
                      </Badge>
                    </div>

                    {payable && !o.reservationId && (
                      <div className="mt-3 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
                        <span className="text-[11px] uppercase tracking-wide text-subtle">Balance due</span>
                        <span className="text-base font-semibold tabular-nums text-foreground">{currency(orderTotal(o.items))}</span>
                      </div>
                    )}

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {o.status === "REQUESTED" && (
                        <button onClick={() => receive.mutate(o.id)} className="btn-ghost text-xs">
                          Receive
                        </button>
                      )}
                      {inPipeline && (
                        <button onClick={() => advance.mutate(o.id)} className="btn-ghost text-xs">
                          Advance to next stage
                        </button>
                      )}
                      {o.status === "READY" && (
                        <>
                          <button onClick={() => collect.mutate(o.id)} className="btn-ghost text-xs">
                            Collected
                          </button>
                          <button onClick={() => deliver.mutate(o.id)} className="btn-ghost text-xs">
                            Delivered
                          </button>
                        </>
                      )}
                      {o.status !== "COLLECTED" && o.status !== "DELIVERED" && o.status !== "CANCELLED" && (
                        <button onClick={() => cancel.mutate(o.id)} className="text-subtle hover:text-destructive">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Payment is the moment that closes the sale — a visually
                        distinct, larger-touch-target row separated from the
                        compact management actions above, per the design
                        system's "payment actions should be prominent" rule. */}
                    {payable && !o.reservationId && (
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
                        <button
                          onClick={() => pay.mutate({ id: o.id, method: "CASH" })}
                          disabled={pay.isPending}
                          className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
                        >
                          Pay cash
                        </button>
                        <button
                          onClick={() => pay.mutate({ id: o.id, method: "CARD" })}
                          disabled={pay.isPending}
                          className="inline-flex h-9 items-center justify-center rounded-md border border-input px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
                        >
                          Pay card
                        </button>
                        <input
                          value={mpesaPhoneById[o.id] ?? ""}
                          onChange={(e) => setMpesaPhoneById((prev) => ({ ...prev, [o.id]: e.target.value }))}
                          placeholder="2547XXXXXXXX"
                          className="h-9 w-32 border border-hairline bg-background px-2 text-xs"
                        />
                        <button
                          onClick={() => mpesaPhoneById[o.id] && payMpesa.mutate({ id: o.id, phoneNumber: mpesaPhoneById[o.id] })}
                          disabled={payMpesa.isPending || !mpesaPhoneById[o.id]}
                          className="inline-flex h-9 items-center justify-center rounded-md border border-input px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
                        >
                          Pay M-Pesa
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      {cardCheckout && (
        <CardCheckoutDialog
          checkoutUrl={cardCheckout.url}
          settled={cardSettled}
          onPoll={() => {
            cardPayment.refetch();
            invalidate();
          }}
          onClose={() => {
            setCardCheckout(null);
            invalidate();
          }}
        />
      )}
    </OpsShell>
  );
}
