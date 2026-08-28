import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Receipt, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listServices } from "@/lib/api/transportationServices";
import { listVehicles } from "@/lib/api/transportationVehicles";
import { listDrivers } from "@/lib/api/transportationDrivers";
import { listLocations } from "@/lib/api/transportationLocations";
import {
  listBookings,
  createBooking,
  confirmBooking,
  startTrip,
  completeTrip,
  cancelBooking,
  payBooking,
  type TransferBookingStatus,
} from "@/lib/api/transferBookings";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/transportation/bookings")({
  head: () => ({ meta: [{ title: "Bookings — Transportation" }, { name: "robots", content: "noindex" }] }),
  component: TransferBookingsPage,
});

const STATUS_LABEL: Record<TransferBookingStatus, string> = {
  REQUESTED: "Requested",
  CONFIRMED: "Confirmed",
  EN_ROUTE: "En route",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

const STATUS_TONE: Record<TransferBookingStatus, string> = {
  REQUESTED: "bg-subtle/20 text-subtle",
  CONFIRMED: "bg-ink text-white",
  EN_ROUTE: "bg-amber-500/15 text-amber-600",
  COMPLETED: "bg-blue-500/15 text-blue-600",
  PAID: "bg-primary text-primary-foreground",
  CANCELLED: "bg-destructive/15 text-destructive",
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
  const bookings = useQuery({ queryKey: ["transportation", "bookings", filterPropertyId], queryFn: listBookings, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["transportation", "bookings"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [serviceId, setServiceId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [pickupLocationId, setPickupLocationId] = useState("");
  const [dropoffLocationId, setDropoffLocationId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");

  const create = useMutation({
    mutationFn: () =>
      createBooking({
        serviceId,
        vehicleId: vehicleId || undefined,
        driverId: driverId || undefined,
        pickupLocationId: pickupLocationId || undefined,
        dropoffLocationId: dropoffLocationId || undefined,
        guestName: guestName || undefined,
        scheduledTime: new Date(scheduledTime).toISOString(),
      }),
    onSuccess: () => {
      toast.success("Trip booked");
      setServiceId("");
      setVehicleId("");
      setDriverId("");
      setPickupLocationId("");
      setDropoffLocationId("");
      setGuestName("");
      setScheduledTime("");
      invalidate();
    },
    onError,
  });

  const confirm = useMutation({ mutationFn: confirmBooking, onSuccess: invalidate, onError });
  const enRoute = useMutation({ mutationFn: startTrip, onSuccess: invalidate, onError });
  const complete = useMutation({ mutationFn: completeTrip, onSuccess: invalidate, onError });
  const cancel = useMutation({ mutationFn: cancelBooking, onSuccess: invalidate, onError });
  const pay = useMutation({
    mutationFn: ({ id, method }: { id: string; method: "CASH" | "CARD" }) => payBooking(id, method),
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

  const serviceRows = (services.data ?? []).filter((s) => s.isAvailable);
  const vehicleRows = vehicles.data ?? [];
  const driverRows = drivers.data ?? [];
  const locationRows = locations.data ?? [];
  const bookingRows = bookings.data ?? [];
  const canSubmit = serviceId && scheduledTime;

  return (
    <OpsShell brand="Hospitality" role={`Transportation · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Receipt className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Bookings</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Book a trip, dispatch it, settle it — works whether or not this property runs Accommodation.
      </p>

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
                    {s.name} — {currency(Number(s.price))}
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
              <span className="text-subtle">Scheduled time</span>
              <input type="datetime-local" value={scheduledTime} onChange={(e) => setScheduledTime(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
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
                      <div className="font-medium">{b.service?.name} — {b.guestName ?? "Walk-in"}</div>
                      <div className="text-[11px] text-subtle">
                        {new Date(b.scheduledTime).toLocaleString()}
                        {b.vehicle ? ` · ${b.vehicle.plateNumber}` : ""} {b.driver ? ` · ${b.driver.name}` : ""} · {currency(Number(b.price))}
                      </div>
                    </div>
                    <span className={`shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[b.status]}`}>
                      {STATUS_LABEL[b.status]}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {b.status === "REQUESTED" && (
                      <button onClick={() => confirm.mutate(b.id)} className="btn-ghost text-xs">
                        Confirm
                      </button>
                    )}
                    {b.status === "CONFIRMED" && (
                      <button onClick={() => enRoute.mutate(b.id)} className="btn-ghost text-xs">
                        En route
                      </button>
                    )}
                    {b.status === "EN_ROUTE" && (
                      <button onClick={() => complete.mutate(b.id)} className="btn-ghost text-xs">
                        Mark completed
                      </button>
                    )}
                    {b.status === "COMPLETED" && (
                      <>
                        <button onClick={() => pay.mutate({ id: b.id, method: "CASH" })} disabled={pay.isPending} className="btn-primary text-xs disabled:opacity-50">
                          Pay cash
                        </button>
                        <button onClick={() => pay.mutate({ id: b.id, method: "CARD" })} disabled={pay.isPending} className="btn-ghost text-xs disabled:opacity-50">
                          Pay card
                        </button>
                      </>
                    )}
                    {(b.status === "REQUESTED" || b.status === "CONFIRMED" || b.status === "EN_ROUTE") && (
                      <button onClick={() => cancel.mutate(b.id)} className="text-subtle hover:text-destructive">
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
