import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight, Calendar, MapPin, Star, Users } from "lucide-react";
import heroHotel from "@/assets/hero-hotel.jpg";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { roomTypes } from "@/lib/mock-data";

export const Route = createFileRoute("/book/")({
  head: () => ({
    meta: [
      { title: "Lumière Collection — Quietly modern hotels & villas" },
      {
        name: "description",
        content:
          "A small collection of independently owned hotels and villas in Paris, Istanbul, Bali, Dubai and Nice. Direct booking, best rates.",
      },
      { property: "og:title", content: "Lumière Collection — Quietly modern hotels & villas" },
      { property: "og:description", content: "Direct booking. Best rate guaranteed." },
    ],
  }),
  component: BookHome,
});

function BookHome() {
  return (
    <div className="relative">
      {/* HERO */}
      <section className="relative isolate overflow-hidden">
        <img
          src={heroHotel}
          alt="Lumière Grand hotel exterior at blue hour"
          width={1920}
          height={1200}
          className="absolute inset-0 -z-10 h-full w-full object-cover"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-background/40 via-background/60 to-background" />

        <div className="mx-auto max-w-[1400px] px-6 pb-40 pt-32 md:px-10 md:pb-56 md:pt-40">
          <div className="max-w-2xl animate-fade-up">
            <div className="text-eyebrow text-gold/80">Lumière Collection · Est. 1998</div>
            <h1 className="mt-6 font-display text-5xl font-medium leading-[1.05] tracking-tight text-balance text-foreground md:text-7xl">
              An unhurried welcome,<br />
              <span className="text-muted-foreground">wherever you go.</span>
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-foreground/80 md:text-lg">
              A private collection of five hotels and villa retreats. Direct booking includes daily
              breakfast, guaranteed room upgrades, and 4pm late checkout.
            </p>
          </div>
        </div>

        {/* Search widget */}
        <div className="relative mx-auto -mt-24 max-w-[1200px] px-6 md:px-10">
          <GlassPanel strong className="grid grid-cols-1 gap-px overflow-hidden bg-white/5 md:grid-cols-[1.4fr_1fr_1fr_1fr_auto]">
            <Field icon={<MapPin className="h-4 w-4" />} label="Destination" value="Paris — Lumière Grand" />
            <Field icon={<Calendar className="h-4 w-4" />} label="Arrival" value="Fri, 12 Nov" />
            <Field icon={<Calendar className="h-4 w-4" />} label="Departure" value="Mon, 15 Nov" />
            <Field icon={<Users className="h-4 w-4" />} label="Guests" value="2 adults · 1 room" />
            <div className="flex items-stretch bg-background/40 p-2">
              <PrimaryButton variant="gold" className="w-full md:w-auto">
                Check availability
                <ArrowUpRight className="h-4 w-4" />
              </PrimaryButton>
            </div>
          </GlassPanel>
        </div>
      </section>

      {/* Rooms */}
      <section className="mx-auto max-w-[1400px] px-6 py-24 md:px-10">
        <div className="mb-10 flex items-end justify-between">
          <div>
            <div className="text-eyebrow">The rooms</div>
            <h2 className="mt-2 font-display text-3xl font-medium tracking-tight md:text-4xl">
              Chosen with intention
            </h2>
          </div>
          <Link
            to="/book"
            className="hidden text-xs uppercase tracking-widest text-muted-foreground hover:text-foreground md:block"
          >
            View all 24 rooms →
          </Link>
        </div>

        <div className="grid gap-6 md:grid-cols-3">
          {roomTypes.map((r, i) => (
            <Link
              key={r.id}
              to="/book/rooms/$id"
              params={{ id: r.id }}
              className="group animate-fade-up"
              style={{ animationDelay: `${i * 100}ms` }}
            >
              <article className="flex h-full flex-col overflow-hidden rounded-xl border border-white/5 bg-surface/40 backdrop-blur-md transition-all hover:-translate-y-0.5 hover:border-white/15">
                <div className="relative aspect-[4/3] overflow-hidden">
                  <img
                    src={r.image}
                    alt={r.name}
                    loading="lazy"
                    width={1600}
                    height={1067}
                    className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-background/70 via-transparent" />
                  <div className="absolute bottom-4 left-4 right-4 flex items-end justify-between">
                    <div>
                      <div className="text-[10px] uppercase tracking-widest text-gold/90">{r.subtitle}</div>
                      <div className="font-display text-xl font-medium text-foreground">{r.name}</div>
                    </div>
                  </div>
                </div>
                <div className="flex flex-1 flex-col justify-between p-6">
                  <p className="text-sm leading-relaxed text-muted-foreground">{r.description}</p>
                  <div className="mt-6 flex items-end justify-between border-t border-white/5 pt-4">
                    <div>
                      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">From</div>
                      <div className="font-display text-xl text-foreground">
                        ${r.price}
                        <span className="text-xs text-muted-foreground"> / night</span>
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground group-hover:text-gold">Reserve →</div>
                  </div>
                </div>
              </article>
            </Link>
          ))}
        </div>
      </section>

      {/* Experiences strip */}
      <section className="mx-auto max-w-[1400px] px-6 pb-24 md:px-10">
        <div className="grid gap-6 md:grid-cols-3">
          {[
            { title: "Table Lumière", sub: "One Michelin star", body: "Chef Aria Doucet's seasonal tasting menu, served in the walnut-panelled dining room." },
            { title: "Spa & Hammam", sub: "By reservation", body: "Marble hammam, saltwater plunge, six treatment suites overlooking the courtyard." },
            { title: "The Concierge", sub: "24 / 7", body: "Private galleries, hard-to-get tables, cars and drivers, quietly arranged." },
          ].map((e) => (
            <GlassPanel key={e.title} className="p-8">
              <div className="text-eyebrow text-gold/80">{e.sub}</div>
              <h3 className="mt-3 font-display text-2xl font-medium">{e.title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{e.body}</p>
              <button className="mt-6 inline-flex items-center gap-1 text-xs uppercase tracking-widest text-foreground hover:text-gold">
                Discover <ArrowUpRight className="h-3 w-3" />
              </button>
            </GlassPanel>
          ))}
        </div>
      </section>

      {/* Testimonial */}
      <section className="mx-auto max-w-[1000px] px-6 pb-24 text-center md:px-10">
        <div className="flex justify-center gap-1 text-gold">
          {Array.from({ length: 5 }).map((_, i) => (
            <Star key={i} className="h-4 w-4 fill-current" />
          ))}
        </div>
        <blockquote className="mt-6 font-display text-2xl font-medium leading-snug text-foreground text-balance md:text-4xl">
          &ldquo;The room was ready an hour before check-in. The bath was drawn. Someone remembered
          how I take my espresso. It was the smallest luxury and it was everything.&rdquo;
        </blockquote>
        <div className="mt-6 text-xs uppercase tracking-widest text-muted-foreground">
          — Condé Nast Traveler · 2025 Gold List
        </div>
      </section>
    </div>
  );
}

function Field({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-center gap-3 bg-background/40 p-4 md:p-5">
      <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-white/5 text-muted-foreground ring-1 ring-white/10">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
        <div className="truncate text-sm font-medium text-foreground">{value}</div>
      </div>
    </div>
  );
}
