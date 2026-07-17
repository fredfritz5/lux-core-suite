import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, Calendar, Loader2, MapPin } from "lucide-react";
import heroHotel from "@/assets/hero-hotel.jpg";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { listPublicProperties, listPublicRoomTypes } from "@/lib/api/public";
import { currency } from "@/lib/format";

export const Route = createFileRoute("/_public/")({
  component: BookHome,
});

function defaultDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function BookHome() {
  const properties = useQuery({ queryKey: ["public", "properties"], queryFn: listPublicProperties });
  const roomTypes = useQuery({ queryKey: ["public", "room-types"], queryFn: listPublicRoomTypes });

  const [checkIn, setCheckIn] = useState(defaultDate(1));
  const [checkOut, setCheckOut] = useState(defaultDate(3));

  const propertyName = properties.data?.[0]?.name ?? "Your stay";

  const search = useMemo(() => ({ checkIn, checkOut }), [checkIn, checkOut]);

  return (
    <div className="relative">
      {/* CINEMATIC HERO */}
      <section className="relative isolate min-h-[92vh] overflow-hidden">
        <div className="absolute inset-0 -z-10 overflow-hidden">
          <img
            src={heroHotel}
            alt="Luxury hotel"
            width={1920}
            height={1200}
            className="absolute inset-0 h-full w-full animate-slow-zoom object-cover"
          />
        </div>
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#0b1410]/70 via-[#0b1410]/45 to-background" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#0b1410]/55 via-transparent to-transparent" />

        {/* Top brand strip */}
        <div className="relative z-10 mx-auto flex max-w-[1400px] items-center justify-between px-6 pt-8 md:px-10">
          <div className="font-display text-sm font-semibold tracking-tight text-white">
            Hospitality<span className="text-white/60"> Core</span>
          </div>
          <div className="hidden items-center gap-8 text-xs font-medium uppercase tracking-[0.18em] text-white/75 md:flex">
            <a href="#rooms" className="transition-colors hover:text-white">Rooms</a>
            <a href="#property" className="transition-colors hover:text-white">The property</a>
            <a href="#rooms" className="transition-colors hover:text-white">Reserve</a>
          </div>
        </div>

        <div className="relative z-10 mx-auto max-w-[1400px] px-6 pb-40 pt-24 md:px-10 md:pb-56 md:pt-36">
          <div className="max-w-3xl animate-fade-up">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.22em] text-white/90 backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              {propertyName}
            </div>
            <h1 className="mt-8 font-display text-[56px] font-semibold leading-[1.02] tracking-[-0.035em] text-white text-balance md:text-[80px]">
              A stay,<br />
              <span className="font-light italic text-white/85">unhurried.</span>
            </h1>
            <p className="mt-8 max-w-xl text-lg leading-relaxed text-white/85 md:text-xl">
              Reserve directly with the property. Real-time availability, instant confirmation,
              and settlement via M-Pesa or card — no booking fees.
            </p>
          </div>
        </div>

        {/* Search widget */}
        <div className="relative z-10 mx-auto -mt-28 max-w-[960px] px-6 md:px-10">
          <GlassPanel strong className="grid grid-cols-1 gap-px overflow-hidden bg-border md:grid-cols-[1fr_1fr_auto]">
            <Field
              icon={<Calendar className="h-4 w-4" />}
              label="Arrival"
              value={checkIn}
              onChange={setCheckIn}
            />
            <Field
              icon={<Calendar className="h-4 w-4" />}
              label="Departure"
              value={checkOut}
              onChange={setCheckOut}
            />
            <div className="flex items-stretch bg-white p-2.5">
              <a href="#rooms" className="w-full">
                <PrimaryButton variant="emerald" size="lg" className="h-full w-full rounded-lg">
                  View rooms
                  <ArrowUpRight className="h-4 w-4" />
                </PrimaryButton>
              </a>
            </div>
          </GlassPanel>
        </div>
      </section>

      {/* Rooms */}
      <section id="rooms" className="mx-auto max-w-[1400px] px-6 py-32 md:px-10">
        <div className="mb-14 flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
          <div>
            <div className="text-eyebrow">Accommodation</div>
            <h2 className="mt-3 font-display text-4xl font-semibold tracking-[-0.03em] md:text-5xl">
              Choose your room
            </h2>
            <p className="mt-4 max-w-md text-base text-muted-foreground">
              Each room considered, each detail intentional. Rates reflect your selected dates.
            </p>
          </div>
        </div>

        {roomTypes.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (roomTypes.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No room types published yet.</p>
        ) : (
          <div className="grid gap-8 md:grid-cols-3">
            {(roomTypes.data ?? []).map((r, i) => (
              <Link
                key={r.id}
                to="/rooms/$id"
                params={{ id: r.id }}
                search={search}
                className="group animate-fade-up"
                style={{ animationDelay: `${i * 90}ms` }}
              >
                <article className="flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-border bg-card p-8 shadow-elegant transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_24px_50px_-20px_rgb(17_24_39/0.18)]">
                  <div>
                    <div className="text-eyebrow text-primary/70">Suite</div>
                    <div className="mt-3 font-display text-2xl font-semibold tracking-tight text-foreground">
                      {r.name}
                    </div>
                  </div>
                  <div className="mt-10 flex items-end justify-between border-t border-border pt-6">
                    <div>
                      <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">From</div>
                      <div className="mt-1 font-display text-3xl font-semibold tracking-tight text-foreground">
                        {currency(r.basePrice)}
                        <span className="ml-1 text-sm font-normal text-muted-foreground">/ night</span>
                      </div>
                    </div>
                    <div className="rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground transition-colors group-hover:border-primary group-hover:bg-primary group-hover:text-primary-foreground">
                      Reserve →
                    </div>
                  </div>
                </article>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section id="property" className="mx-auto max-w-[1400px] px-6 pb-32 md:px-10">
        <GlassPanel className="flex flex-col gap-3 p-8 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4">
            <div className="grid h-10 w-10 place-items-center rounded-full bg-primary/10 text-primary">
              <MapPin className="h-4 w-4" />
            </div>
            <div>
              <div className="text-eyebrow">The property</div>
              <div className="mt-1 font-display text-lg font-medium text-foreground">{propertyName}</div>
            </div>
          </div>
          <a href="#rooms" className="text-sm font-medium text-primary hover:underline">
            See availability →
          </a>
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
    <div className="flex items-center gap-4 bg-white p-5 md:p-6">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/10 text-primary">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">{label}</div>
        <input
          type="date"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full truncate bg-transparent text-base font-medium text-foreground focus:outline-none"
        />
      </div>
    </div>
  );
}

