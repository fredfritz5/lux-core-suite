import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarRange, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { listConferenceVenues, createConferenceEnquiry, listMyConferenceBookings, type GuestConferenceBooking } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";

const STATUS_LABEL: Record<GuestConferenceBooking["status"], string> = {
  INQUIRY: "Enquiry received",
  QUOTED: "Quote sent",
  TENTATIVE: "Tentatively held",
  CONFIRMED: "Confirmed",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

export const Route = createFileRoute("/account/conference")({
  head: () => ({ meta: [{ title: "Conference & Events — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: ConferencePage,
});

function ConferencePage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [venueId, setVenueId] = useState("");
  const [seatingConfigurationId, setSeatingConfigurationId] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [notes, setNotes] = useState("");

  const venues = useQuery({ queryKey: ["guest", "conference", "venues"], queryFn: listConferenceVenues, enabled: isReady });
  const bookings = useQuery({ queryKey: ["guest", "conference", "bookings"], queryFn: listMyConferenceBookings, enabled: isReady });

  const selectedVenue = (venues.data ?? []).find((v) => v.id === venueId);

  const submit = useMutation({
    mutationFn: () =>
      createConferenceEnquiry({
        venueId,
        seatingConfigurationId: seatingConfigurationId || undefined,
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
        notes: notes || undefined,
      }),
    onSuccess: () => {
      toast.success("Enquiry sent — our events team will follow up with a quote");
      setVenueId("");
      setSeatingConfigurationId("");
      setStartTime("");
      setEndTime("");
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["guest", "conference", "bookings"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not send that enquiry."),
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

  const venueRows = venues.data ?? [];
  const bookingRows = bookings.data ?? [];
  const canSubmit = venueId && startTime && endTime;

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <CalendarRange className="h-5 w-5 text-primary" />
          <div className="eyebrow">Conference &amp; Events</div>
        </div>
        <h1 className="display-lg mt-3">Planning a meeting or event?</h1>
        <p className="mt-3 max-w-xl text-subtle">
          Send us the details and our events team will get back to you with a quote — no obligation until you confirm.
        </p>

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <div className="bg-card border border-hairline p-8">
            <h2 className="font-display text-xl">New enquiry</h2>
            <div className="mt-6 grid gap-4">
              <div>
                <Label>Venue</Label>
                <select
                  value={venueId}
                  onChange={(e) => {
                    setVenueId(e.target.value);
                    setSeatingConfigurationId("");
                  }}
                  className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm"
                >
                  <option value="">Select a venue…</option>
                  {venueRows.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} (cap. {v.capacity})
                    </option>
                  ))}
                </select>
              </div>
              {selectedVenue && selectedVenue.seatingConfigurations.length > 0 && (
                <div>
                  <Label>Seating (optional)</Label>
                  <select
                    value={seatingConfigurationId}
                    onChange={(e) => setSeatingConfigurationId(e.target.value)}
                    className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm"
                  >
                    <option value="">No preference</option>
                    {selectedVenue.seatingConfigurations.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} (cap. {c.capacity})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Start</Label>
                  <input
                    type="datetime-local"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <Label>End</Label>
                  <input
                    type="datetime-local"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="mt-1.5 w-full border border-hairline bg-background px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div>
                <Label>What are you planning? (optional)</Label>
                <Textarea className="mt-1.5" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="~40 guests, boardroom style, need a projector" />
              </div>
              <button
                onClick={() => {
                  if (!canSubmit) {
                    toast.error("Select a venue and start/end time.");
                    return;
                  }
                  submit.mutate();
                }}
                disabled={submit.isPending}
                className="btn-primary mt-2 justify-center"
              >
                {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send enquiry"}
              </button>
            </div>
          </div>

          <div>
            <h2 className="font-display text-xl">Your enquiries</h2>
            <div className="mt-6">
              {bookings.isLoading ? (
                <div className="grid h-32 place-items-center">
                  <Loader2 className="h-5 w-5 animate-spin text-subtle" />
                </div>
              ) : bookingRows.length === 0 ? (
                <p className="text-sm text-subtle">No enquiries yet.</p>
              ) : (
                <ul className="divide-y divide-hairline border border-hairline">
                  {bookingRows.map((b) => (
                    <li key={b.id} className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-medium text-sm">{b.venue?.name ?? "Venue"}</div>
                          <div className="mt-1 text-[11px] text-subtle">{new Date(b.startTime).toLocaleString()}</div>
                          {b.status !== "INQUIRY" && Number(b.quotedPrice) > 0 && (
                            <div className="mt-1 text-[11px] text-subtle">Quoted: KSh {Number(b.quotedPrice).toLocaleString()}</div>
                          )}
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
