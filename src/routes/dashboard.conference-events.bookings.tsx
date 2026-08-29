import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarCheck, Loader2, Plus, Trash2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listVenues } from "@/lib/api/conferenceEvents";
import {
  listBookings,
  createBooking,
  sendQuote,
  markTentative,
  confirmBooking,
  startBooking,
  completeBooking,
  cancelBooking,
  payBooking,
  type ConferenceBookingStatus,
} from "@/lib/api/conferenceBookings";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/conference-events/bookings")({
  head: () => ({ meta: [{ title: "Bookings — Conference & Events" }, { name: "robots", content: "noindex" }] }),
  component: ConferenceBookingsPage,
});

const STATUS_LABEL: Record<ConferenceBookingStatus, string> = {
  INQUIRY: "Inquiry",
  QUOTED: "Quoted",
  TENTATIVE: "Tentative hold",
  CONFIRMED: "Confirmed",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

const STATUS_TONE: Record<ConferenceBookingStatus, string> = {
  INQUIRY: "bg-subtle/20 text-subtle",
  QUOTED: "bg-sky-500/15 text-sky-600",
  TENTATIVE: "bg-violet-500/15 text-violet-600",
  CONFIRMED: "bg-ink text-white",
  IN_PROGRESS: "bg-amber-500/15 text-amber-600",
  COMPLETED: "bg-blue-500/15 text-blue-600",
  PAID: "bg-primary text-primary-foreground",
  CANCELLED: "bg-destructive/15 text-destructive",
};

function ConferenceBookingsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const venues = useQuery({ queryKey: ["conference-events", "venues", filterPropertyId], queryFn: listVenues, enabled: isReady });
  const bookings = useQuery({ queryKey: ["conference-events", "bookings", filterPropertyId], queryFn: listBookings, enabled: isReady });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["conference-events", "bookings"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [venueId, setVenueId] = useState("");
  const [seatingConfigurationId, setSeatingConfigurationId] = useState("");
  const [clientName, setClientName] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [quotedPrice, setQuotedPrice] = useState("");

  const selectedVenue = (venues.data ?? []).find((v) => v.id === venueId);

  const create = useMutation({
    mutationFn: () =>
      createBooking({
        venueId,
        seatingConfigurationId: seatingConfigurationId || undefined,
        clientName,
        startTime: new Date(startTime).toISOString(),
        endTime: new Date(endTime).toISOString(),
        quotedPrice: Number(quotedPrice),
      }),
    onSuccess: () => {
      toast.success("Booking created");
      setVenueId("");
      setSeatingConfigurationId("");
      setClientName("");
      setStartTime("");
      setEndTime("");
      setQuotedPrice("");
      invalidate();
    },
    onError,
  });

  const [quoteValidUntil, setQuoteValidUntil] = useState<Record<string, string>>({});
  const quote = useMutation({
    mutationFn: ({ id, quoteValidUntil: validUntil }: { id: string; quoteValidUntil?: string }) =>
      sendQuote(id, { quoteValidUntil: validUntil || undefined }),
    onSuccess: () => {
      toast.success("Quote sent");
      invalidate();
    },
    onError,
  });
  const tentative = useMutation({ mutationFn: markTentative, onSuccess: invalidate, onError });
  const confirm = useMutation({ mutationFn: confirmBooking, onSuccess: invalidate, onError });
  const start = useMutation({ mutationFn: startBooking, onSuccess: invalidate, onError });
  const complete = useMutation({ mutationFn: completeBooking, onSuccess: invalidate, onError });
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

  const venueRows = venues.data ?? [];
  const bookingRows = bookings.data ?? [];
  const canSubmit = venueId && clientName.trim() && startTime && endTime && Number(quotedPrice) >= 0;

  return (
    <OpsShell brand="Hospitality" role={`Conference & Events · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <CalendarCheck className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Bookings</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Track an event from inquiry to payment — works whether or not this property runs Accommodation.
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
              <span className="text-subtle">Venue</span>
              <select
                value={venueId}
                onChange={(e) => {
                  setVenueId(e.target.value);
                  setSeatingConfigurationId("");
                }}
                className="border border-hairline bg-background px-3 py-2"
              >
                <option value="">Select a venue…</option>
                {venueRows.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} (cap. {v.capacity})
                  </option>
                ))}
              </select>
            </label>
            {selectedVenue && selectedVenue.seatingConfigurations.length > 0 && (
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Seating configuration (optional)</span>
                <select value={seatingConfigurationId} onChange={(e) => setSeatingConfigurationId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                  <option value="">None</option>
                  {selectedVenue.seatingConfigurations.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} (cap. {c.capacity})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Client name</span>
              <input value={clientName} onChange={(e) => setClientName(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">Start</span>
                <input type="datetime-local" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm" />
              </label>
              <label className="grid gap-1.5 text-sm">
                <span className="text-subtle">End</span>
                <input type="datetime-local" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="border border-hairline bg-background px-3 py-2 text-sm" />
              </label>
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Quoted price (KSh)</span>
              <input type="number" step="0.01" value={quotedPrice} onChange={(e) => setQuotedPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>

            <button type="submit" disabled={create.isPending || !canSubmit} className="btn-primary justify-center disabled:opacity-50">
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
                        {b.clientName} — {b.venue?.name}
                        {b.guestId && <span className="ml-1.5 text-[10px] font-normal text-primary" title="Submitted via Guest Portal">· guest enquiry</span>}
                      </div>
                      <div className="text-[11px] text-subtle">
                        {new Date(b.startTime).toLocaleString()} – {new Date(b.endTime).toLocaleTimeString()}
                        {b.seatingConfiguration ? ` · ${b.seatingConfiguration.name}` : ""} · {currency(Number(b.quotedPrice))}
                      </div>
                      {b.quoteValidUntil && <div className="text-[11px] text-subtle">Quote valid until {new Date(b.quoteValidUntil).toLocaleDateString()}</div>}
                    </div>
                    <span className={`shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[b.status]}`}>
                      {STATUS_LABEL[b.status]}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {b.status === "INQUIRY" && (
                      <>
                        <input
                          type="date"
                          value={quoteValidUntil[b.id] ?? ""}
                          onChange={(e) => setQuoteValidUntil((prev) => ({ ...prev, [b.id]: e.target.value }))}
                          className="border border-hairline bg-background px-2 py-1 text-xs"
                          title="Quote valid until (optional)"
                        />
                        <button
                          onClick={() => quote.mutate({ id: b.id, quoteValidUntil: quoteValidUntil[b.id] })}
                          className="btn-ghost text-xs"
                        >
                          Send quote
                        </button>
                      </>
                    )}
                    {b.status === "QUOTED" && (
                      <button onClick={() => tentative.mutate(b.id)} className="btn-ghost text-xs">
                        Mark tentative hold
                      </button>
                    )}
                    {b.status === "TENTATIVE" && (
                      <button onClick={() => confirm.mutate(b.id)} className="btn-ghost text-xs">
                        Confirm
                      </button>
                    )}
                    {b.status === "CONFIRMED" && (
                      <button onClick={() => start.mutate(b.id)} className="btn-ghost text-xs">
                        Start event
                      </button>
                    )}
                    {b.status === "IN_PROGRESS" && (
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
                    {(b.status === "INQUIRY" || b.status === "QUOTED" || b.status === "TENTATIVE" || b.status === "CONFIRMED" || b.status === "IN_PROGRESS") && (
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
