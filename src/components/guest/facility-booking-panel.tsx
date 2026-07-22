import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { listPublicFacilities } from "@/lib/api/public";
import { createMyFacilityBooking, listMyFacilityBookings } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";
import type { Facility, FacilityType } from "@/lib/api/types";

const FACILITY_TYPE_LABELS: Record<FacilityType, string> = {
  EVENT_SPACE: "Event space",
  CONFERENCE_ROOM: "Conference room",
  POOL: "Pool",
  GYM: "Gym",
  SPA: "Spa",
  RESTAURANT_TABLE: "Restaurant table",
  OTHER: "Facility",
};

function defaultDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function BookFacilityForm({ facility, onBooked }: { facility: Facility; onBooked: () => void }) {
  const [date, setDate] = useState(defaultDate(1));
  const [startTime, setStartTime] = useState("14:00");
  const [endTime, setEndTime] = useState("16:00");

  const book = useMutation({
    mutationFn: () =>
      createMyFacilityBooking({
        facilityId: facility.id,
        startsAt: new Date(`${date}T${startTime}`).toISOString(),
        endsAt: new Date(`${date}T${endTime}`).toISOString(),
      }),
    onSuccess: () => {
      toast.success(`Booked ${facility.name}`);
      onBooked();
    },
    onError: (error) =>
      toast.error(
        error instanceof ApiError && error.status === 409 ? error.message : "Could not complete the booking.",
      ),
  });

  return (
    <div className="mt-3 grid grid-cols-3 gap-2">
      <div className="space-y-1">
        <Label htmlFor={`date-${facility.id}`} className="text-[10px]">
          Date
        </Label>
        <Input id={`date-${facility.id}`} type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`start-${facility.id}`} className="text-[10px]">
          Start
        </Label>
        <Input
          id={`start-${facility.id}`}
          type="time"
          value={startTime}
          onChange={(e) => setStartTime(e.target.value)}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`end-${facility.id}`} className="text-[10px]">
          End
        </Label>
        <Input id={`end-${facility.id}`} type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
      </div>
      <button
        onClick={() => book.mutate()}
        disabled={book.isPending}
        className="btn-luxe col-span-3 mt-1 disabled:opacity-50"
      >
        {book.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        Confirm Booking
      </button>
    </div>
  );
}

export function FacilityBookingPanel() {
  const queryClient = useQueryClient();
  const [openFacilityId, setOpenFacilityId] = useState<string | null>(null);

  const facilities = useQuery({ queryKey: ["public", "facilities"], queryFn: listPublicFacilities });
  const myBookings = useQuery({ queryKey: ["guest", "facility-bookings"], queryFn: listMyFacilityBookings });

  const upcomingBookings = (myBookings.data ?? []).filter(
    (b) => b.status === "CONFIRMED" && new Date(b.startsAt) >= new Date(),
  );

  return (
    <div className="bg-card border border-border p-6">
      <div className="flex items-center gap-2 font-display text-lg">
        <CalendarClock className="h-4 w-4 text-muted-foreground" /> Book a Facility
      </div>

      {upcomingBookings.length > 0 && (
        <div className="mt-5 space-y-2">
          <div className="eyebrow !text-[10px]">Your Upcoming Bookings</div>
          {upcomingBookings.map((b) => (
            <div key={b.id} className="flex items-center justify-between text-sm">
              <span>{b.facility?.name}</span>
              <span className="text-muted-foreground">
                {formatDate(b.startsAt)} · {new Date(b.startsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="mt-6 space-y-4">
        {facilities.isLoading ? (
          <div className="grid h-20 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (facilities.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No bookable facilities at this property yet.</p>
        ) : (
          (facilities.data ?? []).map((f) => (
            <div key={f.id} className="border-t border-border pt-4 first:border-0 first:pt-0">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="eyebrow !text-[10px] text-primary/70">{FACILITY_TYPE_LABELS[f.type]}</div>
                  <div className="font-medium">{f.name}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground">
                    {currency(f.basePrice)}
                    {f.pricingMode === "HOURLY" ? " / hr" : ""}
                  </span>
                  <button
                    onClick={() => setOpenFacilityId(openFacilityId === f.id ? null : f.id)}
                    className="text-sm tracking-[0.14em] uppercase font-medium link-underline"
                  >
                    {openFacilityId === f.id ? "Close" : "Book"}
                  </button>
                </div>
              </div>
              {openFacilityId === f.id && (
                <BookFacilityForm
                  facility={f}
                  onBooked={() => {
                    setOpenFacilityId(null);
                    queryClient.invalidateQueries({ queryKey: ["guest", "facility-bookings"] });
                  }}
                />
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
