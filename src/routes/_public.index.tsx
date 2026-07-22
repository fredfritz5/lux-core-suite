import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Calendar, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useReveal } from "@/hooks/use-reveal";
import { usePropertyName } from "@/hooks/use-property-name";
import {
  createPublicFacilityBooking,
  listPublicFacilities,
  listPublicRoomTypes,
} from "@/lib/api/public";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";
import type { Facility } from "@/lib/api/types";

const FACILITY_TYPE_LABELS: Record<Facility["type"], string> = {
  EVENT_SPACE: "Event space",
  CONFERENCE_ROOM: "Conference room",
  POOL: "Pool",
  GYM: "Gym",
  SPA: "Spa",
  RESTAURANT_TABLE: "Restaurant table",
  OTHER: "Facility",
};

export const Route = createFileRoute("/_public/")({
  component: BookHome,
});

function defaultDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function BookFacilityDialog({ facility }: { facility: Facility }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState(defaultDate(1));
  const [startTime, setStartTime] = useState("14:00");
  const [endTime, setEndTime] = useState("16:00");
  const queryClient = useQueryClient();

  const book = useMutation({
    mutationFn: () =>
      createPublicFacilityBooking({
        facilityId: facility.id,
        guest: { name, phone: phone || undefined },
        startsAt: new Date(`${date}T${startTime}`).toISOString(),
        endsAt: new Date(`${date}T${endTime}`).toISOString(),
      }),
    onSuccess: () => {
      toast.success("Booked — see you then!");
      queryClient.invalidateQueries({ queryKey: ["public", "facilities"] });
      setOpen(false);
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError && error.status === 409
          ? error.message
          : "Could not complete the booking. Please try again.",
      );
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button className="text-sm tracking-[0.18em] uppercase font-medium link-underline">Reserve</button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Book {facility.name}</DialogTitle>
          <DialogDescription>
            {FACILITY_TYPE_LABELS[facility.type]} · {currency(facility.basePrice)}
            {facility.pricingMode === "HOURLY" ? " / hour" : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="fb-name">Your name</Label>
            <Input id="fb-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="fb-phone">Phone</Label>
            <Input
              id="fb-phone"
              placeholder="2547XXXXXXXX"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="fb-date">Date</Label>
              <Input id="fb-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fb-start">Start</Label>
              <Input id="fb-start" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="fb-end">End</Label>
              <Input id="fb-end" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <button className="btn-luxe w-full" disabled={!name || book.isPending} onClick={() => book.mutate()}>
            {book.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirm booking
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BookHome() {
  const ref = useReveal<HTMLDivElement>();
  const propertyName = usePropertyName();
  const roomTypes = useQuery({ queryKey: ["public", "room-types"], queryFn: listPublicRoomTypes });
  const facilities = useQuery({ queryKey: ["public", "facilities"], queryFn: listPublicFacilities });

  const [checkIn, setCheckIn] = useState(defaultDate(1));
  const [checkOut, setCheckOut] = useState(defaultDate(3));
  const search = useMemo(() => ({ checkIn, checkOut }), [checkIn, checkOut]);

  return (
    <div ref={ref}>
      {/* CINEMATIC HERO */}
      <section className="relative isolate min-h-[92vh] overflow-hidden bg-[#0e1e17]">
        <div
          className="absolute inset-0 -z-10 slow-zoom"
          style={{
            background:
              "radial-gradient(1200px 700px at 20% 10%, rgb(47 107 79 / 0.35), transparent 60%), radial-gradient(900px 600px at 85% 90%, rgb(31 41 55 / 0.35), transparent 60%)",
          }}
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-black/40 via-black/20 to-background" />

        <div className="relative z-10 container-luxe flex min-h-[92vh] flex-col justify-end pb-40 pt-36">
          <div data-reveal className="reveal max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.22em] text-white/90 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {propertyName}
            </div>
            <h1 className="display-1 mt-8 text-white">
              A stay,
              <br />
              <span className="italic font-light text-white/85">unhurried.</span>
            </h1>
            <p className="mt-8 max-w-xl text-lg leading-relaxed text-white/85">
              Reserve directly with the property — real-time availability, instant confirmation, and
              settlement via M-Pesa or card, with no booking fees.
            </p>
          </div>
        </div>

        {/* Search widget */}
        <div className="relative z-10 mx-auto -mt-24 max-w-[900px] px-6 pb-20 md:px-10">
          <div className="glass-card shadow-luxe grid grid-cols-1 gap-px overflow-hidden bg-border md:grid-cols-[1fr_1fr_auto] rounded-sm">
            <label className="flex items-center gap-4 bg-card p-5">
              <Calendar className="h-4 w-4 text-primary shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="eyebrow !text-[10px]">Arrival</div>
                <input
                  type="date"
                  value={checkIn}
                  onChange={(e) => setCheckIn(e.target.value)}
                  className="w-full bg-transparent font-medium text-foreground focus:outline-none"
                />
              </div>
            </label>
            <label className="flex items-center gap-4 bg-card p-5">
              <Calendar className="h-4 w-4 text-primary shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="eyebrow !text-[10px]">Departure</div>
                <input
                  type="date"
                  value={checkOut}
                  onChange={(e) => setCheckOut(e.target.value)}
                  className="w-full bg-transparent font-medium text-foreground focus:outline-none"
                />
              </div>
            </label>
            <Link to="/rooms" search={search} className="flex items-stretch bg-card p-2">
              <span className="btn-luxe h-full w-full">
                View Rooms <ArrowUpRight className="h-4 w-4" />
              </span>
            </Link>
          </div>
        </div>
      </section>

      {/* Rooms teaser */}
      <section className="container-luxe py-28">
        <div className="mb-14 flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <div>
            <div className="eyebrow">Accommodation</div>
            <h2 className="display-2 mt-3">Choose your room</h2>
          </div>
          <Link to="/rooms" search={search} className="text-sm tracking-[0.18em] uppercase font-medium link-underline">
            View all rooms
          </Link>
        </div>

        {roomTypes.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (roomTypes.data ?? []).length === 0 ? (
          <p className="text-muted-foreground">No room types published yet.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            {(roomTypes.data ?? []).slice(0, 3).map((r, i) => (
              <Link
                key={r.id}
                to="/rooms/$id"
                params={{ id: r.id }}
                search={search}
                data-reveal
                style={{ transitionDelay: `${i * 90}ms` }}
                className="reveal group bg-card border border-border p-8 flex flex-col justify-between hover:border-primary/40 transition"
              >
                <div>
                  <div className="eyebrow text-primary/70">Suite</div>
                  <div className="mt-3 font-display text-2xl">{r.name}</div>
                </div>
                <div className="mt-10 flex items-end justify-between border-t border-border pt-6">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">From</div>
                    <div className="mt-1 font-display text-2xl">
                      {currency(r.basePrice)}
                      <span className="ml-1 text-sm font-normal text-muted-foreground">/ night</span>
                    </div>
                  </div>
                  <span className="text-sm tracking-[0.18em] uppercase font-medium link-underline">Reserve</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Facilities — only shown when the tenant actually has any */}
      {(facilities.data ?? []).length > 0 && (
        <section className="container-luxe pb-28">
          <div className="mb-10">
            <div className="eyebrow">On the Property</div>
            <h2 className="display-2 mt-3">Book a space</h2>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {(facilities.data ?? []).map((f) => (
              <div key={f.id} className="bg-card border border-border p-8 flex flex-col justify-between">
                <div>
                  <div className="eyebrow text-primary/70">{FACILITY_TYPE_LABELS[f.type]}</div>
                  <div className="mt-3 font-display text-2xl">{f.name}</div>
                  {f.capacity && <p className="mt-2 text-sm text-muted-foreground">Up to {f.capacity} people</p>}
                </div>
                <div className="mt-10 flex items-end justify-between border-t border-border pt-6">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">Price</div>
                    <div className="mt-1 font-display text-2xl">
                      {currency(f.basePrice)}
                      {f.pricingMode === "HOURLY" && (
                        <span className="ml-1 text-sm font-normal text-muted-foreground">/ hour</span>
                      )}
                    </div>
                  </div>
                  <BookFacilityDialog facility={f} />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
