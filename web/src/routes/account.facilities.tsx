import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarRange, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { listPublicFacilities } from "@/lib/api/public";
import { createMyFacilityBooking, listMyFacilityBookings } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";
import type { Facility, FacilityType } from "@/lib/api/types";

const TYPE_LABEL: Record<FacilityType, string> = {
  EVENT_SPACE: "Event space",
  CONFERENCE_ROOM: "Conference room",
  POOL: "Pool",
  GYM: "Gym",
  SPA: "Spa",
  RESTAURANT_TABLE: "Restaurant table",
  OTHER: "Facility",
};

export const Route = createFileRoute("/account/facilities")({
  head: () => ({
    meta: [{ title: "Facilities — Guest Portal" }, { name: "robots", content: "noindex" }],
  }),
  component: FacilitiesPage,
});

function FacilitiesPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const facilities = useQuery({
    queryKey: ["public", "facilities"],
    queryFn: () => listPublicFacilities(),
    enabled: isReady,
  });
  const bookings = useQuery({
    queryKey: ["guest", "facility-bookings"],
    queryFn: listMyFacilityBookings,
    enabled: isReady,
  });
  const [bookingFor, setBookingFor] = useState<Facility | null>(null);

  if (isLoading || !isReady) {
    return (
      <SiteShell portal>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  return (
    <SiteShell portal>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <CalendarRange className="h-5 w-5 text-primary" />
          <div className="eyebrow">Facilities</div>
        </div>
        <h1 className="display-lg mt-3">Book the property, not just the room.</h1>

        <div className="mt-12 grid gap-6 md:grid-cols-2">
          {facilities.isLoading ? (
            <div className="grid h-40 place-items-center">
              <Loader2 className="h-6 w-6 animate-spin text-subtle" />
            </div>
          ) : (facilities.data ?? []).length === 0 ? (
            <p className="text-sm text-subtle">No bookable facilities published yet.</p>
          ) : (
            (facilities.data ?? []).map((f) => (
              <div key={f.id} className="bg-card border border-hairline p-6">
                <div className="text-[10px] uppercase tracking-widest text-subtle">
                  {TYPE_LABEL[f.type]}
                </div>
                <h3 className="font-display text-xl mt-1">{f.name}</h3>
                {f.description && <p className="mt-2 text-sm text-subtle">{f.description}</p>}
                <div className="mt-4 flex items-center justify-between">
                  <span className="font-semibold text-sm">
                    {currency(f.basePrice)}
                    <span className="text-subtle text-xs">
                      {" "}
                      {f.pricingMode === "HOURLY" ? "/ hour" : "flat"}
                    </span>
                  </span>
                  <button onClick={() => setBookingFor(f)} className="btn-ghost text-xs">
                    Book
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="mt-16">
          <h2 className="font-display text-xl">Your bookings</h2>
          <div className="mt-6">
            {bookings.isLoading ? (
              <div className="grid h-24 place-items-center">
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              </div>
            ) : (bookings.data ?? []).length === 0 ? (
              <p className="text-sm text-subtle">No facility bookings yet.</p>
            ) : (
              <ul className="divide-y divide-hairline border border-hairline">
                {(bookings.data ?? []).map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 p-4">
                    <div>
                      <div className="font-medium text-sm">{b.facility?.name}</div>
                      <div className="mt-0.5 text-[11px] text-subtle">
                        {formatDate(b.startsAt, "MMM d, yyyy · h:mm a")} –{" "}
                        {formatDate(b.endsAt, "h:mm a")}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${b.status === "CONFIRMED" ? "bg-primary text-primary-foreground" : "bg-destructive/15 text-destructive"}`}
                    >
                      {b.status}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {bookingFor && (
        <BookFacilityDialog facility={bookingFor} onClose={() => setBookingFor(null)} />
      )}
    </SiteShell>
  );
}

function BookFacilityDialog({ facility, onClose }: { facility: Facility; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");

  const book = useMutation({
    mutationFn: () => createMyFacilityBooking({ facilityId: facility.id, startsAt, endsAt }),
    onSuccess: () => {
      toast.success("Facility booked");
      queryClient.invalidateQueries({ queryKey: ["guest", "facility-bookings"] });
      onClose();
    },
    onError: (error: unknown) =>
      toast.error(
        error instanceof ApiError
          ? error.message
          : "Could not book this facility — it may already be taken for that time.",
      ),
  });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm bg-background border border-hairline p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display text-xl">{facility.name}</h2>
        <div className="mt-6 grid gap-4">
          <div>
            <Label>Starts</Label>
            <Input
              type="datetime-local"
              className="mt-1.5"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          </div>
          <div>
            <Label>Ends</Label>
            <Input
              type="datetime-local"
              className="mt-1.5"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>
          <button
            onClick={() => {
              if (!startsAt || !endsAt) {
                toast.error("Pick a start and end time.");
                return;
              }
              book.mutate();
            }}
            disabled={book.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {book.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm booking"}
          </button>
        </div>
      </div>
    </div>
  );
}
