import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Calendar, Loader2, MapPin } from "lucide-react";
import { toast } from "sonner";
import heroHotel from "@/assets/hero-hotel.jpg";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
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
import {
  createPublicFacilityBooking,
  listPublicFacilities,
  listPublicProperties,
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
        <PrimaryButton variant="gold" size="sm">
          Reserve
        </PrimaryButton>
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
          <PrimaryButton
            variant="gold"
            className="w-full"
            disabled={!name || book.isPending}
            onClick={() => book.mutate()}
          >
            {book.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirm booking
          </PrimaryButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BookHome() {
  const properties = useQuery({ queryKey: ["public", "properties"], queryFn: listPublicProperties });
  const roomTypes = useQuery({ queryKey: ["public", "room-types"], queryFn: listPublicRoomTypes });
  const facilities = useQuery({ queryKey: ["public", "facilities"], queryFn: listPublicFacilities });

  const [checkIn, setCheckIn] = useState(defaultDate(1));
  const [checkOut, setCheckOut] = useState(defaultDate(3));

  const propertyName = properties.data?.[0]?.name ?? "Your stay";

  const search = useMemo(() => ({ checkIn, checkOut }), [checkIn, checkOut]);

  return (
    <div className="relative">
      {/* HERO */}
      <section className="relative isolate overflow-hidden">
        <img
          src={heroHotel}
          alt="Hotel exterior"
          width={1920}
          height={1200}
          className="absolute inset-0 -z-10 h-full w-full object-cover"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-background/40 via-background/60 to-background" />

        <div className="mx-auto max-w-[1400px] px-6 pb-40 pt-32 md:px-10 md:pb-56 md:pt-40">
          <div className="max-w-2xl animate-fade-up">
            <div className="text-eyebrow text-gold/80">{propertyName}</div>
            <h1 className="mt-6 font-display text-5xl font-medium leading-[1.05] tracking-tight text-balance text-foreground md:text-7xl">
              Book direct,<br />
              <span className="text-muted-foreground">pay with M-Pesa.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-foreground/80 md:text-lg">
              Real-time availability, no booking fees, and instant confirmation.
            </p>
          </div>
        </div>

        {/* Search widget */}
        <div className="relative mx-auto -mt-24 max-w-[900px] px-6 md:px-10">
          <GlassPanel strong className="grid grid-cols-1 gap-px overflow-hidden bg-white/5 md:grid-cols-[1fr_1fr_auto]">
            <Field
              icon={<Calendar className="h-4 w-4" />}
              label="Check-in"
              value={checkIn}
              onChange={setCheckIn}
            />
            <Field
              icon={<Calendar className="h-4 w-4" />}
              label="Check-out"
              value={checkOut}
              onChange={setCheckOut}
            />
            <div className="flex items-stretch bg-background/40 p-2">
              <a href="#rooms" className="w-full">
                <PrimaryButton variant="gold" className="h-full w-full">
                  See rooms
                  <ArrowUpRight className="h-4 w-4" />
                </PrimaryButton>
              </a>
            </div>
          </GlassPanel>
        </div>
      </section>

      {/* Rooms */}
      <section id="rooms" className="mx-auto max-w-[1400px] px-6 py-24 md:px-10">
        <div className="mb-10">
          <div className="text-eyebrow">Room types</div>
          <h2 className="mt-2 font-display text-3xl font-medium tracking-tight md:text-4xl">
            Choose your room
          </h2>
        </div>

        {roomTypes.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (roomTypes.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No room types published yet.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            {(roomTypes.data ?? []).map((r, i) => (
              <Link
                key={r.id}
                to="/rooms/$id"
                params={{ id: r.id }}
                search={search}
                className="group animate-fade-up"
                style={{ animationDelay: `${i * 100}ms` }}
              >
                <article className="flex h-full flex-col justify-between overflow-hidden rounded-xl border border-white/5 bg-surface/40 p-6 backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-white/15">
                  <div>
                    <div className="font-display text-xl font-medium text-foreground">{r.name}</div>
                  </div>
                  <div className="mt-6 flex items-end justify-between border-t border-white/5 pt-4">
                    <div>
                      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">From</div>
                      <div className="font-display text-xl text-foreground">
                        {currency(r.basePrice)}
                        <span className="text-xs text-muted-foreground"> / night</span>
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground group-hover:text-gold">Reserve →</div>
                  </div>
                </article>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Facilities — only shown when the tenant actually has any; most
          won't, since a facility type has to be enabled by Super Admin and
          then created by the property before it ever appears here. */}
      {(facilities.data ?? []).length > 0 && (
        <section className="mx-auto max-w-[1400px] px-6 pb-24 md:px-10">
          <div className="mb-10">
            <div className="text-eyebrow">Facilities</div>
            <h2 className="mt-2 font-display text-3xl font-medium tracking-tight md:text-4xl">
              Book a space
            </h2>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {(facilities.data ?? []).map((f) => (
              <article
                key={f.id}
                className="flex h-full flex-col justify-between overflow-hidden rounded-xl border border-white/5 bg-surface/40 p-6 backdrop-blur-md"
              >
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
                    {FACILITY_TYPE_LABELS[f.type]}
                  </div>
                  <div className="mt-1 font-display text-xl font-medium text-foreground">{f.name}</div>
                  {f.capacity && (
                    <p className="mt-2 text-xs text-muted-foreground">Up to {f.capacity} people</p>
                  )}
                </div>
                <div className="mt-6 flex items-end justify-between border-t border-white/5 pt-4">
                  <div>
                    <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Price</div>
                    <div className="font-display text-xl text-foreground">
                      {currency(f.basePrice)}
                      {f.pricingMode === "HOURLY" && <span className="text-xs text-muted-foreground"> / hour</span>}
                    </div>
                  </div>
                  <BookFacilityDialog facility={f} />
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="mx-auto max-w-[1400px] px-6 pb-24 md:px-10">
        <GlassPanel className="flex items-center gap-3 p-6">
          <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{propertyName}</p>
        </GlassPanel>
      </section>
    </div>
  );
}

function Field({
  icon,
  label,
  value,
  onChange,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-3 bg-background/40 p-4 md:p-5">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-white/5 text-muted-foreground ring-1 ring-white/10">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full truncate bg-transparent text-sm font-medium text-foreground focus:outline-none"
        />
      </div>
    </div>
  );
}
