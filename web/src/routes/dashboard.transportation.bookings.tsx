import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { PageHeader } from "@/components/shared/PageHeader";
import { Badge } from "@/components/ui/badge";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listServices } from "@/lib/api/transportationServices";
import { listVehicles } from "@/lib/api/transportationVehicles";
import { listDrivers } from "@/lib/api/transportationDrivers";
import { listLocations } from "@/lib/api/transportationLocations";
import { listRooms } from "@/lib/api/tenants";
import {
  listBookings,
  createBooking,
  confirmBooking,
  assignBooking,
  startTrip,
  markArrived,
  startProgress,
  completeTrip,
  cancelBooking,
  payBooking,
  type TransferBookingStatus,
} from "@/lib/api/transferBookings";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/transportation/bookings")({
  head: () => ({ meta: [{ title: "Bookings | Transportation" }, { name: "robots", content: "noindex" }] }),
  component: TransferBookingsPage,
});

const STATUS_LABEL: Record<TransferBookingStatus, string> = {
  REQUESTED: "Requested",
  CONFIRMED: "Confirmed",
  ASSIGNED: "Assigned",
  EN_ROUTE: "En route",
  ARRIVED: "Arrived",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

const STATUS_VARIANT: Record<TransferBookingStatus, "neutral" | "success" | "info" | "warning" | "error"> = {
  REQUESTED: "neutral",
  CONFIRMED: "success",
  ASSIGNED: "info",
  EN_ROUTE: "warning",
  ARRIVED: "warning",
  IN_PROGRESS: "warning",
  COMPLETED: "success",
  PAID: "success",
  CANCELLED: "error",
};

function TransferBookingsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const services = useQuery({ queryKey: ["transportation", "services", filterPropertyId], queryFn: () => listServices(), enabled: isReady });
  const vehicles = useQuery({ queryKey: ["transportation", "vehicles", filterPropertyId], queryFn: listVehicles, enabled: isReady });
  const drivers = useQuery({ queryKey: ["transportation", "drivers", filterPropertyId], queryFn: listDrivers, enabled: isReady });
  const locations = useQuery({ queryKey: ["transportation", "locations", filterPropertyId], queryFn: listLocations, enabled: isReady });
  const rooms = useQuery({ queryKey: ["rooms", filterPropertyId], queryFn: () => listRooms(), enabled: isReady });
  const bookings = useQuery({ queryKey: ["transportation", "bookings", filterPropertyId], queryFn: listBookings, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["transportation", "bookings"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [serviceId, setServiceId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [pickupLocationId, setPickupLocationId] = useState("");
  const [dropoffLocationId, setDropoffLocationId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [roomId, setRoomId] = useState("");
  const [cardCheckout, setCardCheckout] = useState<{ id: string; url: string } | null>(null);

  const create = useMutation({
    mutationFn: () =>
      createBooking({
        serviceId,
        vehicleId: vehicleId || undefined,
        driverId: driverId || undefined,
        pickupLocationId: pickupLocationId || undefined,
        dropoffLocationId: dropoffLocationId || undefined,
        guestName: guestName || undefined,
        guestPhone: guestPhone || undefined,
        scheduledTime: new Date(scheduledTime).toISOString(),
        roomId: roomId || undefined,
      }),
    onSuccess: () => {
      toast.success("Trip booked");
      setServiceId("");
      setVehicleId("");
      setDriverId("");
      setPickupLocationId("");
      setDropoffLocationId("");
      setGuestName("");
      setGuestPhone("");
      setScheduledTime("");
      setRoomId("");
      invalidate();
    },
    onError,
  });

  const confirm = useMutation({ mutationFn: confirmBooking, onSuccess: invalidate, onError });
  const assign = useMutation({
    mutationFn: ({ id, vehicleId: vId, driverId: dId }: { id: string; vehicleId?: string; driverId?: string }) =>
      assignBooking(id, { vehicleId: vId, driverId: dId }),
    onSuccess: invalidate,
    onError,
  });
  const enRoute = useMutation({ mutationFn: startTrip, onSuccess: invalidate, onError });
  const arrived = useMutation({ mutationFn: markArrived, onSuccess: invalidate, onError });
  const inProgress = useMutation({ mutationFn: startProgress, onSuccess: invalidate, onError });
  const complete = useMutation({ mutationFn: completeTrip, onSuccess: invalidate, onError });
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

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const serviceRows = (services.data ?? []).filter((s) => s.isAvailable);
  const vehicleRows = vehicles.data ?? [];
  const driverRows = drivers.data ?? [];
  const locationRows = locations.data ?? [];
  const bookingRows = bookings.data ?? [];
  const canSubmit = serviceId && scheduledTime;
  const availableVehicles = vehicleRows.filter((v) => v.status === "AVAILABLE");

  return (
    <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
      <PageHeader
        title="Bookings"
        subtitle="Book a trip, dispatch it, settle it. Works whether or not this property runs Accommodation."
      />

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New booking">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!canSubmit) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Service</span>
              <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a service…</option>
                {serviceRows.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {currency(Number(s.price))}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Vehicle (optional)</span>
                <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="">Unassigned</option>
                  {vehicleRows.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.plateNumber} ({v.make} {v.model})
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Driver (optional)</span>
                <select value={driverId} onChange={(e) => setDriverId(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="">Unassigned</option>
                  {driverRows.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Pickup (optional)</span>
                <select value={pickupLocationId} onChange={(e) => setPickupLocationId(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="">None</option>
                  {locationRows.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Dropoff (optional)</span>
                <select value={dropoffLocationId} onChange={(e) => setDropoffLocationId(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="">None</option>
                  {locationRows.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest name (optional)</span>
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest phone (optional, links to guest record)</span>
              <input value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="254..." className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Scheduled time</span>
              <input type="datetime-local" value={scheduledTime} onChange={(e) => setScheduledTime(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Bill to room (optional)</span>
              <select value={roomId} onChange={(e) => setRoomId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Pay directly</option>
                {(rooms.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    Room {r.label}
                  </option>
                ))}
              </select>
              <span className="text-[11px] text-subtle">Only resolves if that room currently has a checked-in guest.</span>
            </label>

            <button type="submit" disabled={create.isPending || !canSubmit} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Book trip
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
                      <div className="font-medium">{b.service?.name} · {b.guestName ?? b.guest?.name ?? "Walk-in"}</div>
                      <div className="text-[11px] text-subtle">
                        {new Date(b.scheduledTime).toLocaleString()}
                        {b.vehicle ? ` · ${b.vehicle.plateNumber}` : ""} {b.driver ? ` · ${b.driver.name}` : ""} · {currency(Number(b.price))}
                      </div>
                      {b.reservationId && <div className="text-[11px] text-primary">Billed to room {b.room?.label ?? ""} · settles at checkout</div>}
                    </div>
                    <Badge variant={STATUS_VARIANT[b.status]} className="shrink-0">
                      {STATUS_LABEL[b.status]}
                    </Badge>
                  </div>

                  {b.status === "COMPLETED" && !b.reservationId && (
                    <div className="mt-3 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
                      <span className="text-[11px] uppercase tracking-wide text-subtle">Amount due</span>
                      <span className="text-base font-semibold tabular-nums text-foreground">{currency(Number(b.price))}</span>
                    </div>
                  )}

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {b.status === "REQUESTED" && (
                      <button onClick={() => confirm.mutate(b.id)} className="btn-ghost text-xs">
                        Confirm
                      </button>
                    )}
                    {b.status === "CONFIRMED" && (
                      <>
                        <select
                          value={b.vehicleId ?? ""}
                          onChange={(e) => assign.mutate({ id: b.id, vehicleId: e.target.value || undefined, driverId: b.driverId ?? undefined })}
                          className="border border-hairline bg-background px-2 py-1 text-xs"
                        >
                          <option value="">No vehicle</option>
                          {(b.vehicle ? [b.vehicle, ...availableVehicles] : availableVehicles).map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.plateNumber}
                            </option>
                          ))}
                        </select>
                        <button onClick={() => assign.mutate({ id: b.id, vehicleId: b.vehicleId ?? undefined, driverId: b.driverId ?? undefined })} className="btn-ghost text-xs">
                          Assign &amp; dispatch
                        </button>
                      </>
                    )}
                    {b.status === "ASSIGNED" && (
                      <button onClick={() => enRoute.mutate(b.id)} className="btn-ghost text-xs">
                        En route
                      </button>
                    )}
                    {b.status === "EN_ROUTE" && (
                      <button onClick={() => arrived.mutate(b.id)} className="btn-ghost text-xs">
                        Arrived
                      </button>
                    )}
                    {b.status === "ARRIVED" && (
                      <button onClick={() => inProgress.mutate(b.id)} className="btn-ghost text-xs">
                        Guest aboard
                      </button>
                    )}
                    {b.status === "IN_PROGRESS" && (
                      <button onClick={() => complete.mutate(b.id)} className="btn-ghost text-xs">
                        Mark completed
                      </button>
                    )}
                    {(b.status === "REQUESTED" ||
                      b.status === "CONFIRMED" ||
                      b.status === "ASSIGNED" ||
                      b.status === "EN_ROUTE" ||
                      b.status === "ARRIVED" ||
                      b.status === "IN_PROGRESS") && (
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
