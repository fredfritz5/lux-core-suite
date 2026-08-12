import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BedDouble,
  Building2,
  Calculator,
  CalendarCheck,
  ChefHat,
  ClipboardList,
  CreditCard,
  Lock,
  Radio,
  ShieldCheck,
  ShieldOff,
  Shirt,
  Smartphone,
  Truck,
  UserCircle2,
  Users,
} from "lucide-react";
import heroAerial from "@/assets/hero-aerial.jpg";
import { SectionHeading } from "@/components/site/SectionHeading";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Hospitality Core — The Operating System for Modern Hotels" },
      {
        name: "description",
        content:
          "One platform for reservations, front desk, housekeeping, dining, spa, payments, and ownership — built for hotels, resorts, and lodges.",
      },
      {
        property: "og:title",
        content: "Hospitality Core — The Operating System for Modern Hotels",
      },
      {
        property: "og:description",
        content:
          "Bookings, operations, and guest experience unified in one quiet, powerful platform.",
      },
    ],
  }),
  component: LandingPage,
});

function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <MarketingHeader />
      <main>
        <Hero />
        <Modules />
        <WhyHospitalityCore />
        <HowItWorks />
        <Plans />
        <CTA />
      </main>
      <MarketingFooter />
    </div>
  );
}

/* ---------------------------------- HEADER ---------------------------------- */

function MarketingHeader() {
  return (
    <header className="absolute inset-x-0 top-0 z-50">
      <div className="container-page flex h-20 items-center justify-between">
        <Link to="/" className="font-display text-2xl text-white">
          Hospitality<span className="text-primary">.</span>Core
        </Link>
        <div className="hidden items-center gap-8 sm:flex">
          <a
            href="#modules"
            className="link-underline text-[13px] tracking-[0.12em] uppercase font-medium text-white/90 hover:text-white"
          >
            Modules
          </a>
          <a
            href="#plans"
            className="link-underline text-[13px] tracking-[0.12em] uppercase font-medium text-white/90 hover:text-white"
          >
            Plans
          </a>
          <Link
            to="/dashboard-login"
            className="link-underline text-[13px] tracking-[0.12em] uppercase font-medium text-white/90 hover:text-white"
          >
            Sign in
          </Link>
          <Link to="/portal" className="btn-inverse">
            Get started
          </Link>
        </div>
        <Link to="/portal" className="btn-inverse sm:hidden">
          Get started
        </Link>
      </div>
    </header>
  );
}

/* ---------------------------------- HERO ---------------------------------- */

function Hero() {
  return (
    <section className="relative h-[100svh] min-h-[640px] w-full overflow-hidden">
      <img
        src={heroAerial}
        alt=""
        className="absolute inset-0 h-full w-full object-cover ken-burns"
        fetchPriority="high"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-black/55 via-black/35 to-black/75" />
      <div className="relative z-10 h-full container-page flex flex-col justify-end pb-32">
        <div className="max-w-3xl reveal">
          <div className="eyebrow !text-white/80">Hospitality Operations Platform</div>
          <h1 className="mt-6 display-xl text-white">
            One system to run <em className="italic font-light">every</em> part of your property.
          </h1>
          <p className="mt-8 max-w-xl text-white/85 text-lg leading-relaxed">
            Reservations, front desk, housekeeping, kitchen, laundry, security, payments, and a
            guest-facing booking site — for one property or a whole portfolio, with no
            double-booking, ever.
          </p>
          <div className="mt-10 flex flex-wrap gap-4">
            <Link to="/portal" className="btn-primary">
              Get started <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/dashboard-login" className="btn-inverse">
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- MODULES ---------------------------------- */

function Modules() {
  const mods = [
    { icon: UserCircle2, name: "Front Desk" },
    { icon: CalendarCheck, name: "Reservations" },
    { icon: BedDouble, name: "Rooms & Housekeeping" },
    { icon: ChefHat, name: "Kitchen" },
    { icon: Shirt, name: "Laundry" },
    { icon: ShieldOff, name: "Security" },
    { icon: Truck, name: "Suppliers" },
    { icon: Calculator, name: "Accounting" },
    { icon: CreditCard, name: "Payments · M-Pesa" },
    { icon: Building2, name: "Facilities" },
    { icon: Radio, name: "OTA Sync" },
    { icon: Users, name: "Guest Portal" },
  ];
  return (
    <section id="modules" className="py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="Modules"
          title="Every department, already built in."
          intro="Not a booking widget with an admin panel bolted on — a complete operations platform, department by department."
          align="center"
        />
        <div className="mt-14 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
          {mods.map((m) => (
            <div
              key={m.name}
              className="flex items-center gap-3 border border-hairline bg-card px-4 py-4 transition hover:border-primary/40"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center bg-stone text-primary">
                <m.icon className="h-4 w-4" />
              </span>
              <span className="text-sm font-medium">{m.name}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- WHY ---------------------------------- */

function WhyHospitalityCore() {
  const reasons = [
    {
      icon: Lock,
      title: "Double-booking is structurally impossible",
      desc: "Not just an application-level check — a database constraint rejects an overlapping reservation before it can ever be saved.",
    },
    {
      icon: ShieldCheck,
      title: "Every tenant's data is isolated by the database itself",
      desc: "Row-level security policies enforce tenant isolation at the Postgres level, not just in application code.",
    },
    {
      icon: Smartphone,
      title: "M-Pesa built in, not bolted on",
      desc: "Guests and front desk staff can settle a stay via M-Pesa directly, with real-time payment confirmation.",
    },
    {
      icon: Building2,
      title: "Built for one property or a whole portfolio",
      desc: "A group with several properties gets one login, cross-property reporting, and per-property data scoping from day one.",
    },
  ];
  return (
    <section className="bg-stone/60 py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="Why Hospitality Core"
          title="A few decisions we didn't take shortcuts on."
          align="center"
        />
        <div className="mt-14 grid gap-6 sm:grid-cols-2">
          {reasons.map((r) => (
            <div key={r.title} className="h-full border border-hairline bg-card p-7">
              <span className="grid h-11 w-11 place-items-center bg-stone text-primary">
                <r.icon className="h-5 w-5" />
              </span>
              <h3 className="mt-6 font-display text-xl">{r.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-subtle">{r.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- HOW IT WORKS ---------------------------------- */

function HowItWorks() {
  const steps = [
    {
      n: "01",
      title: "Create your account",
      desc: "Tell us your property name and you're the owner — no sales call required to start.",
    },
    {
      n: "02",
      title: "Set up your property",
      desc: "Add room types, rooms, staff accounts, and pricing from your own dashboard.",
    },
    {
      n: "03",
      title: "Go live",
      desc: "Your guest booking site is ready to share the moment you've set up your first room type.",
    },
  ];
  return (
    <section className="py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="How it works"
          title="Live in minutes, not months."
          align="center"
        />
        <div className="mt-14 grid gap-8 md:grid-cols-3">
          {steps.map((s) => (
            <div key={s.n}>
              <div className="font-display text-5xl text-primary/30">{s.n}</div>
              <h3 className="mt-4 font-display text-xl">{s.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-subtle max-w-xs">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- PLANS ---------------------------------- */

function Plans() {
  const plans = [
    {
      name: "Starter",
      desc: "For a single property getting started with modern operations software.",
      features: [
        "Front desk & reservations",
        "Housekeeping",
        "Guest booking site",
        "Email support",
      ],
    },
    {
      name: "Professional",
      desc: "The full operating system, for a hotel running every department on one platform.",
      features: [
        "Everything in Starter",
        "Kitchen, laundry & security",
        "Suppliers & accounting",
        "OTA sync & M-Pesa payments",
      ],
      popular: true,
    },
    {
      name: "Enterprise",
      desc: "For groups managing a portfolio of properties.",
      features: [
        "Everything in Professional",
        "Multi-property & central reporting",
        "Dedicated onboarding",
      ],
    },
  ];
  return (
    <section id="plans" className="bg-ink py-24 text-white md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="Plans"
          title="Pricing built around your property, not a generic tier."
          intro="Reach out and we'll size a plan to your property — no per-booking fees, ever."
          align="center"
        />
        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {plans.map((p) => (
            <div
              key={p.name}
              className={`flex h-full flex-col border p-8 ${
                p.popular ? "border-primary bg-white/5" : "border-white/10"
              }`}
            >
              {p.popular && (
                <span className="mb-4 inline-flex w-fit bg-primary px-2 py-1 text-[10px] font-semibold uppercase tracking-widest text-primary-foreground">
                  Most complete
                </span>
              )}
              <div className="font-display text-2xl">{p.name}</div>
              <p className="mt-2 text-sm text-white/60">{p.desc}</p>
              <ul className="mt-8 flex-1 space-y-3 text-sm">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-3 text-white/85">
                    <ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link to="/portal" className="btn-inverse mt-8 justify-center">
                Get started
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- CTA ---------------------------------- */

function CTA() {
  return (
    <section className="py-24 md:py-32">
      <div className="container-page">
        <div className="border border-hairline bg-stone/60 px-8 py-16 text-center md:px-16 md:py-24">
          <div className="eyebrow">Ready when you are</div>
          <h2 className="mt-6 display-lg">Run your property on Hospitality Core.</h2>
          <p className="mx-auto mt-4 max-w-xl text-lg text-subtle">
            Create your account and set up your first property in minutes.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/portal" className="btn-primary">
              Get started <ArrowRight className="h-4 w-4" />
            </Link>
            <Link to="/dashboard-login" className="btn-ghost">
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- FOOTER ---------------------------------- */

function MarketingFooter() {
  return (
    <footer className="bg-ink text-white">
      <div className="container-page py-16 flex flex-col items-center gap-6 text-center sm:flex-row sm:justify-between sm:text-left">
        <div className="font-display text-2xl">
          Hospitality<span className="text-primary">.</span>Core
        </div>
        <div className="flex flex-wrap items-center justify-center gap-6 text-[13px] uppercase tracking-[0.14em] text-white/70">
          <Link to="/portal" className="link-underline hover:text-white">
            Get started
          </Link>
          <Link to="/dashboard-login" className="link-underline hover:text-white">
            Staff sign in
          </Link>
        </div>
        <div className="text-[13px] text-white/50">
          © {new Date().getFullYear()} Hospitality Core
        </div>
      </div>
    </footer>
  );
}
