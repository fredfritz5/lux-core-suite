import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Truck } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { listTransferServices, createTransferBooking, listMyTransferBookings, type GuestTransferBooking } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";

const STATUS_LABEL: Record<GuestTransferBooking["status"], string> = {
  REQUESTED: "Requested",
  CONFIRMED: "Confirmed",
  ASSIGNED: "Driver assigned",
  EN_ROUTE: "Driver en route",
  ARRIVED: "Driver arrived",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

export const Route = createFileRoute("/account/transportation")({
  head: () => ({ meta: [{ title: "Airport Transfers — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: TransportationPage,
});

function TransportationPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [serviceId, setServiceId] = useState("");
  const [scheduledTime, setScheduledTime] = useState("");
  const [notes, setNotes] = useState("");

  const services = useQuery({ queryKey: ["guest", "transportation", "services"], queryFn: listTransferServices, enabled: isReady });
  const bookings = useQuery({ queryKey: ["guest", "transportation", "bookings"], queryFn: listMyTransferBookings, enabled: isReady });

  const submit = useMutation({
    mutationFn: () => createTransferBooking({ serviceId, scheduledTime: new Date(scheduledTime).toISOString(), notes: notes || undefined }),
    onSuccess: () => {
      toast.success("Trip requested — billed to your room");
      setServiceId("");
      setScheduledTime("");
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["guest", "transportation", "bookings"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not request that trip."),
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

  const serviceRows = services.data ?? [];
  const bookingRows = bookings.data ?? [];
  const canSubmit = serviceId && scheduledTime;

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <Truck className="h-5 w-5 text-primary" />
          <div className="eyebrow">Airport Transfers</div>
        </div>
        <h1 className="display-lg mt-3">Book a ride, billed to your room.</h1>

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <div className="bg-card border border-hairline p-8">
            <h2 className="font-display text-xl">New trip</h2>
            <div className="mt-6 grid gap-4">
              <div>
                <Label>Service</Label>
                <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm">
                  <option value="">Select a service…</option>
                  {serviceRows.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} — KSh {Number(s.price).toLocaleString()}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Scheduled time</Label>
                <input
                  type="datetime-local"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm"
                />
              </div>
              <div>
                <Label>Notes (optional)</Label>
                <Textarea className="mt-1.5" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Flight number, number of bags…" />
              </div>
              <button
                onClick={() => {
                  if (!canSubmit) {
                    toast.error("Select a service and time.");
                    return;
                  }
                  submit.mutate();
                }}
                disabled={submit.isPending}
                className="btn-primary mt-2 justify-center"
              >
                {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request trip"}
              </button>
            </div>
          </div>

          <div>
            <h2 className="font-display text-xl">Your trips</h2>
            <div className="mt-6">
              {bookings.isLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              ) : bookingRows.length === 0 ? (
                <p className="text-sm text-subtle">No trips booked yet.</p>
              ) : (
                <ul className="divide-y divide-hairline border border-hairline">
                  {bookingRows.map((b) => (
                    <li key={b.id} className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-medium text-sm">{b.service?.name}</div>
                          <div className="mt-1 text-[11px] text-subtle">{new Date(b.scheduledTime).toLocaleString()}</div>
                        </div>
                        <span className="shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium bg-stone text-subtle">
                          {STATUS_LABEL[b.status]}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </SiteShell>
  );
}
