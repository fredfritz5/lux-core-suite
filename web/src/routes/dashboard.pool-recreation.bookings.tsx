import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listActivities } from "@/lib/api/poolActivities";
import { listCabanas, listEquipment } from "@/lib/api/poolRentals";
import { listRooms } from "@/lib/api/tenants";
import {
  listBookings,
  createBooking,
  completeBooking,
  cancelBooking,
  payBooking,
  payBookingWithMpesa,
  type PoolBooking,
  type PoolBookingItemKind,
  type PoolBookingStatus,
} from "@/lib/api/poolBookings";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/pool-recreation/bookings")({
  head: () => ({ meta: [{ title: "Bookings | Pool & Recreation" }, { name: "robots", content: "noindex" }] }),
  component: PoolBookingsPage,
});

const STATUS_LABEL: Record<PoolBookingStatus, string> = {
  OPEN: "Open",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

const STATUS_VARIANT: Record<PoolBookingStatus, "info" | "warning" | "success" | "error"> = {
  OPEN: "info",
  COMPLETED: "warning",
  PAID: "success",
  CANCELLED: "error",
};

function bookingTotal(booking: PoolBooking) {
  return booking.items.reduce((sum, item) => sum + Number(item.unitPrice) * item.quantity, 0);
}

type CartLine = { kind: PoolBookingItemKind; id: string; name: string; unitPrice: number; quantity: number; scheduledTime?: string };

function PoolBookingsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const activities = useQuery({ queryKey: ["pool-recreation", "activities", filterPropertyId], queryFn: () => listActivities(), enabled: isReady });
  const cabanas = useQuery({ queryKey: ["pool-recreation", "cabanas", filterPropertyId], queryFn: () => listCabanas(), enabled: isReady });
  const equipment = useQuery({ queryKey: ["pool-recreation", "equipment", filterPropertyId], queryFn: () => listEquipment(), enabled: isReady });
  const bookings = useQuery({ queryKey: ["pool-recreation", "bookings", filterPropertyId], queryFn: listBookings, enabled: isReady });
  const rooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(), enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["pool-recreation", "bookings"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [guestName, setGuestName] = useState("");
  const [roomId, setRoomId] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [kindToAdd, setKindToAdd] = useState<PoolBookingItemKind>("ACTIVITY");
  const [itemToAdd, setItemToAdd] = useState("");
  const [scheduledTimeToAdd, setScheduledTimeToAdd] = useState("");
  const [cardCheckout, setCardCheckout] = useState<{ id: string; url: string } | null>(null);

  const create = useMutation({
    mutationFn: () =>
      createBooking({
        guestName: guestName || undefined,
        items: cart.map((c) => ({
          kind: c.kind,
          activityId: c.kind === "ACTIVITY" ? c.id : undefined,
          cabanaId: c.kind === "CABANA" ? c.id : undefined,
          equipmentItemId: c.kind === "EQUIPMENT" ? c.id : undefined,
          quantity: c.quantity,
          scheduledTime: c.scheduledTime ? new Date(c.scheduledTime).toISOString() : undefined,
        })),
        roomId: roomId || undefined,
      }),
    onSuccess: () => {
      toast.success("Booking created");
      setGuestName("");
      setRoomId("");
      setCart([]);
      invalidate();
    },
    onError,
  });

  const complete = useMutation({ mutationFn: completeBooking, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelBooking, onSuccess: invalidate, onError });
  const pay = useMutation({
    mutationFn: ({ id, method }: { id: string; method: "CASH" | "CARD" }) => payBooking(id, method),
    onSuccess: (data, variables) => {
      if (data.paymentPending && data.checkoutUrl) {
        setCardCheckout({ id: variables.id, url: data.checkoutUrl });
        return;
      }
      toast.success("Payment recorded");
      invalidate();
    },
    onError,
  });
  const [mpesaPhoneById, setMpesaPhoneById] = useState<Record<string, string>>({});
  const payMpesa = useMutation({
    mutationFn: ({ id, phoneNumber }: { id: string; phoneNumber: string }) => payBookingWithMpesa(id, phoneNumber),
    onSuccess: () => {
      toast.success("M-Pesa prompt sent. Booking settles once the guest enters their PIN");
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

  const activityRows = (activities.data ?? []).filter((a) => a.isAvailable);
  const cabanaRows = cabanas.data ?? [];
  const equipmentRows = equipment.data ?? [];
  const bookingRows = bookings.data ?? [];
  const roomRows = rooms.data ?? [];
  const optionsForKind = kindToAdd === "ACTIVITY" ? activityRows : kindToAdd === "CABANA" ? cabanaRows : equipmentRows;
  const cartTotal = cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);

  const addToCart = () => {
    if (!itemToAdd) return;
    const item = optionsForKind.find((i) => i.id === itemToAdd);
    if (!item) return;
    const unitPrice = "rentalPrice" in item ? Number(item.rentalPrice) : Number(item.price);
    setCart((prev) => [
      ...prev,
      { kind: kindToAdd, id: item.id, name: item.name, unitPrice, quantity: 1, scheduledTime: kindToAdd === "ACTIVITY" ? scheduledTimeToAdd || undefined : undefined },
    ]);
    setItemToAdd("");
    setScheduledTimeToAdd("");
  };
  const removeFromCart = (index: number) => setCart((prev) => prev.filter((_, i) => i !== index));

  return (
    <OpsShell brand="Hospitality" role={`Pool & Recreation · ${user!.email}`} items={navItems} propertySwitcher>
      <PageHeader
        title="Bookings"
        subtitle="Sell activity access and cabana rentals, settle with cash or card. Works whether or not this property runs Accommodation."
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New booking">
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
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} placeholder="Walk-in" className="border border-hairline bg-background px-3 py-2" />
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
                <select
                  value={kindToAdd}
                  onChange={(e) => {
                    setKindToAdd(e.target.value as PoolBookingItemKind);
                    setItemToAdd("");
                  }}
                  className="border border-hairline bg-background px-2 py-2 text-sm"
                >
                  <option value="ACTIVITY">Activity</option>
                  <option value="CABANA">Cabana</option>
                  <option value="EQUIPMENT">Equipment</option>
                </select>
                <select value={itemToAdd} onChange={(e) => setItemToAdd(e.target.value)} className="flex-1 border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="">Select…</option>
                  {optionsForKind.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} · {currency(Number("rentalPrice" in i ? i.rentalPrice : i.price))}
                    </option>
                  ))}
                </select>
                <button type="button" onClick={addToCart} disabled={!itemToAdd} className="btn-ghost text-xs disabled:opacity-40">
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              {kindToAdd === "ACTIVITY" && (
                <label className="mt-2 grid gap-1 text-xs">
                  <span className="text-subtle">Session time (optional, enables capacity check)</span>
                  <input
                    type="datetime-local"
                    value={scheduledTimeToAdd}
                    onChange={(e) => setScheduledTimeToAdd(e.target.value)}
                    className="border border-hairline bg-background px-2 py-1"
                  />
                </label>
              )}
              {cart.length > 0 && (
                <div className="mt-3 grid gap-1.5">
                  {cart.map((line, index) => (
                    <div key={index} className="flex items-center justify-between text-xs">
                      <span>
                        {line.kind === "ACTIVITY" ? "Activity" : line.kind === "CABANA" ? "Cabana" : "Equipment"}: {line.name}
                        {line.scheduledTime && ` @ ${new Date(line.scheduledTime).toLocaleString()}`}
                      </span>
                      <div className="flex items-center gap-2">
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
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Create booking
            </button>
          </form>
        </Panel>

        <Panel title="Bookings">
          {bookings.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : bookingRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No bookings yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {bookingRows.map((b) => (
                <div key={b.id} className="p-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="font-medium">
                        {b.guestName ?? b.guest?.name ?? "Walk-in"}
                        {b.guestId && <span className="ml-1.5 text-[10px] font-normal text-primary" title="Submitted via Guest Portal">· guest booking</span>}
                      </div>
                      <div className="text-[11px] text-subtle">
                        {b.items.map((i) => `${i.quantity}× ${i.activity?.name ?? i.cabana?.name ?? i.equipmentItem?.name ?? "Item"}`).join(", ")} · {currency(bookingTotal(b))}
                      </div>
                    </div>
                    <Badge variant={STATUS_VARIANT[b.status]} className="shrink-0">
                      {STATUS_LABEL[b.status]}
                    </Badge>
                  </div>

                  {b.status === "COMPLETED" && !b.reservationId && (
                    <div className="mt-3 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
                      <span className="text-[11px] uppercase tracking-wide text-subtle">Amount due</span>
                      <span className="text-base font-semibold tabular-nums text-foreground">{currency(bookingTotal(b))}</span>
                    </div>
                  )}
                  {b.status === "COMPLETED" && b.reservationId && (
                    <div className="mt-3 rounded-md bg-stone/50 px-3 py-2 text-[11px] text-primary">
                      Billed to room {b.room?.label ?? ""} · settles at checkout
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {b.status === "OPEN" && (
                      <button onClick={() => complete.mutate(b.id)} className="btn-ghost text-xs">
                        Mark completed
                      </button>
                    )}
                    {(b.status === "OPEN" || b.status === "COMPLETED") && (
                      <button onClick={() => cancel.mutate(b.id)} className="text-subtle hover:text-destructive">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Payment is the moment that closes the sale — a visually
                      distinct, larger-touch-target row separated from the
                      compact management actions above, per the design
                      system's "payment actions should be prominent" rule. */}
                  {b.status === "COMPLETED" && !b.reservationId && (
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
                      <button
                        onClick={() => pay.mutate({ id: b.id, method: "CASH" })}
                        disabled={pay.isPending}
                        className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary-hover disabled:opacity-50"
                      >
                        Pay cash
                      </button>
                      <button
                        onClick={() => pay.mutate({ id: b.id, method: "CARD" })}
                        disabled={pay.isPending}
                        className="inline-flex h-9 items-center justify-center rounded-md border border-input px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-50"
                      >
                        Pay card
                      </button>
                      <input
                        value={mpesaPhoneById[b.id] ?? ""}
                        onChange={(e) => setMpesaPhoneById((prev) => ({ ...prev, [b.id]: e.target.value }))}
                        placeholder="2547XXXXXXXX"
                        className="h-9 w-32 rounded-md border border-input bg-background px-3 text-xs"
                      />
                      <button
                        onClick={() => mpesaPhoneById[b.id] && payMpesa.mutate({ id: b.id, phoneNumber: mpesaPhoneById[b.id] })}
                        disabled={payMpesa.isPending || !mpesaPhoneById[b.id]}
                        className="inline-flex h-9 items-center justify-center rounded-md border border-input px-4 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:opacity-40"
                      >
                        Pay M-Pesa
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {cardCheckout && (
        <CardCheckoutDialog
          checkoutUrl={cardCheckout.url}
          settled={bookingRows.find((b) => b.id === cardCheckout.id)?.status === "PAID"}
          onPoll={invalidate}
          onClose={() => setCardCheckout(null)}
        />
      )}
    </OpsShell>
  );
}
