import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowUpRight, Building2, Compass, LineChart, Server, UserCircle2 } from "lucide-react";
import { Atmosphere } from "@/components/hospitality/atmosphere";
import { BrandLockup } from "@/components/hospitality/brand-mark";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";

export const Route = createFileRoute("/platform")({
  component: Portal,
});

const apps = [
  {
    to: "/",
    eyebrow: "Guests",
    title: "Direct Booking",
    body: "The public-facing booking experience your guests fall in love with. Skyline hero, live availability, one-tap checkout. Lives at the hotel's own domain, e.g. hotel.com.",
    icon: Compass,
    accent: "gold" as const,
  },
  {
    to: "/admin",
    eyebrow: "Front of house",
    title: "Hotel Operations",
    body: "The full command center — reservations, rooms, housekeeping, payments, analytics. Meant for admin.hotel.com.",
    icon: Building2,
    accent: "emerald" as const,
  },
  {
    to: "/frontdesk",
    eyebrow: "Front of house",
    title: "Front Desk",
    body: "A lean, standalone screen for check-ins, check-outs and walk-ins — nothing else. Meant for frontdesk.hotel.com.",
    icon: UserCircle2,
    accent: "emerald" as const,
  },
  {
    to: "/owner",
    eyebrow: "Executive",
    title: "Owner Portfolio",
    body: "Multi-property performance for hotel owners. Occupancy, ADR, RevPAR, forecasts, and channel mix across every site.",
    icon: LineChart,
    accent: "emerald" as const,
  },
  {
    to: "/super",
    eyebrow: "Hospitality Core",
    title: "Platform Console",
    body: "Internal only. Tenants, subscriptions, system health, audit logs — the operational spine of the platform itself.",
    icon: Server,
    accent: "gold" as const,
  },
];

function Portal() {
  return (
    <div className="relative min-h-dvh overflow-hidden">
      <Atmosphere variant="lobby" intensity={0.28} />

      <div className="relative z-10">
        <header className="mx-auto flex max-w-7xl items-center justify-between px-6 py-8 md:px-10">
          <BrandLockup subtitle="Enterprise · v4.2" />
          <nav className="hidden items-center gap-8 text-xs uppercase tracking-widest text-muted-foreground md:flex">
            <a href="#platform" className="hover:text-foreground">Platform</a>
            <a href="#modules" className="hover:text-foreground">Modules</a>
            <a href="#trust" className="hover:text-foreground">Trust</a>
            <Link to="/" className="text-gold">Book a stay →</Link>
          </nav>
        </header>

        <section className="mx-auto max-w-7xl px-6 pb-20 pt-16 md:px-10 md:pb-32 md:pt-24">
          <div className="max-w-3xl animate-fade-up">
            <div className="text-eyebrow text-gold/80">The operating system for modern hospitality</div>
            <h1 className="mt-6 font-display text-5xl font-medium tracking-tight text-balance md:text-7xl">
              Every room. Every guest.<br />
              <span className="text-muted-foreground">One quiet system.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
              Hospitality Core unifies reservations, front desk, housekeeping, revenue and multi-property
              analytics — with a booking experience your guests actually finish. Built for hotels, resorts,
              villas and short-term rental operators who care what their software feels like.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              <Link to="/admin">
                <PrimaryButton variant="emerald" size="lg">Enter operations</PrimaryButton>
              </Link>
              <Link to="/">
                <PrimaryButton variant="ghost" size="lg">
                  See the guest experience
                  <ArrowUpRight className="h-4 w-4" />
                </PrimaryButton>
              </Link>
            </div>
          </div>
        </section>

        <section id="modules" className="mx-auto max-w-7xl px-6 pb-24 md:px-10 md:pb-32">
          <div className="mb-10 flex items-end justify-between">
            <div>
              <div className="text-eyebrow">Five surfaces · One platform</div>
              <h2 className="mt-2 font-display text-2xl font-medium tracking-tight md:text-3xl">
                Choose an experience
              </h2>
            </div>
            <div className="hidden text-xs uppercase tracking-widest text-muted-foreground md:block">
              Live · connected to your data
            </div>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            {apps.map((app, i) => (
              <Link key={app.to} to={app.to} className="group">
                <GlassPanel
                  className="relative flex h-full flex-col justify-between overflow-hidden p-8 transition-all duration-300 hover:-translate-y-0.5 hover:border-white/20"
                  style={{ animationDelay: `${i * 80}ms` }}
                >
                  <div
                    className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full opacity-40 blur-3xl transition-opacity group-hover:opacity-70"
                    style={{
                      background:
                        app.accent === "gold"
                          ? "radial-gradient(circle, color-mix(in oklab, var(--gold) 45%, transparent), transparent)"
                          : "radial-gradient(circle, color-mix(in oklab, var(--emerald) 45%, transparent), transparent)",
                    }}
                  />
                  <div className="relative">
                    <div className="flex items-center gap-3">
                      <div
                        className={
                          "grid h-10 w-10 place-items-center rounded-md ring-1 " +
                          (app.accent === "gold"
                            ? "bg-gold/10 text-gold ring-gold/30"
                            : "bg-emerald-soft text-emerald ring-emerald/30")
                        }
                      >
                        <app.icon className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="text-eyebrow">{app.eyebrow}</div>
                        <div className="font-display text-xl font-medium tracking-tight text-foreground">
                          {app.title}
                        </div>
                      </div>
                    </div>
                    <p className="mt-6 text-sm leading-relaxed text-muted-foreground">{app.body}</p>
                  </div>
                  <div className="relative mt-8 flex items-center justify-between border-t border-white/5 pt-4 text-xs">
                    <span className="uppercase tracking-widest text-muted-foreground">
                      Open surface
                    </span>
                    <ArrowUpRight className="h-4 w-4 text-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </div>
                </GlassPanel>
              </Link>
            ))}
          </div>
        </section>

        <footer className="border-t border-white/5 bg-background/60 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-4 px-6 py-8 text-xs uppercase tracking-widest text-muted-foreground md:flex-row md:items-center md:px-10">
            <div>© 2026 Hospitality Core</div>
            <span className="inline-flex items-center gap-2">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald animate-shimmer" />
              Reservations · Front desk · Housekeeping · Payments
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
