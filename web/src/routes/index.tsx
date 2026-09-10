import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BedDouble,
  Building2,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  Coffee,
  CreditCard,
  Dumbbell,
  LineChart,
  Lock,
  Martini,
  Menu,
  Package,
  ShieldCheck,
  Shirt,
  Sparkles,
  UserCircle2,
  Users,
  UtensilsCrossed,
  Waves,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { SectionHeading } from "@/components/site/SectionHeading";
import heroLobby from "@/assets/brand-hero-lobby.jpg";
import brandDining from "@/assets/brand-dining.jpg";
import brandSuite from "@/assets/brand-suite.jpg";
import brandSpa from "@/assets/brand-spa.jpg";


export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Razzo Stay | One Platform for Every Part of Your Hospitality Business" },
      {
        name: "description",
        content:
          "Razzo Stay brings accommodation, dining, wellness, events, recreation, transport and day-to-day operations into one connected system, whether you run one Business Unit or an entire hospitality operation.",
      },
      { property: "og:title", content: "Razzo Stay | Hospitality Operations, Connected" },
      {
        property: "og:description",
        content: "Start with what you need. Add more as your business grows.",
      },
    ],
  }),
  component: LandingPage,
});

/* ---------------------------------- BUSINESS UNITS (shared data) ---------------------------------- */

const BUSINESS_UNITS: { icon: LucideIcon; name: string; desc: string }[] = [
  { icon: BedDouble, name: "Accommodation", desc: "Reservations, rooms, guests, housekeeping and the complete stay." },
  { icon: UtensilsCrossed, name: "Restaurant", desc: "Menus, tables, orders, kitchen operations, POS and service." },
  { icon: Martini, name: "Bar & Lounge", desc: "Tabs, tables, drinks, orders, POS, inventory and service." },
  { icon: Coffee, name: "Coffee Shop / Cafeteria", desc: "Fast service, menus, modifiers, orders, POS and inventory." },
  { icon: Sparkles, name: "Spa & Wellness", desc: "Appointments, treatments, therapists, packages, clients and POS." },
  { icon: Dumbbell, name: "Gym & Fitness", desc: "Memberships, members, services, attendance and payments." },
  { icon: CalendarRange, name: "Conference & Events", desc: "Venues, enquiries, bookings, quotations, events and payments." },
  { icon: Shirt, name: "Laundry Services", desc: "Laundry operations, requests, processing, tracking and billing." },
  { icon: Waves, name: "Pool & Recreation", desc: "Activities, facilities, bookings, rentals and payments." },
  { icon: Building2, name: "Airport Transfers", desc: "Transport requests, vehicles, trips, dispatch and payments." },
];

function LandingPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <MarketingHeader />
      <main>
        <Hero />
        <Showcase />
        <BusinessUnitStrip />

        <StandaloneOrConnected />
        <ConnectedEcosystem />
        <MasterPOS />
        <Branches />
        <GuestExperience />
        <Operations />
        <StaffManagement />
        <InventoryFinance />
        <Analytics />
        <WhyHospitalityCore />
        <HowItWorks />
        <PricingPreview />
        <Trust />
        <FinalCTA />
      </main>
      <MarketingFooter />
    </div>
  );
}

/* ---------------------------------- HEADER ---------------------------------- */

const NAV_LINKS = [
  { label: "Platform", href: "#platform" },
  { label: "Business Units", href: "#business-units" },
  { label: "How It Works", href: "#how-it-works" },
  { label: "Pricing", href: "#pricing" },
  { label: "About", href: "#about" },
];

function MarketingHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-50 border-b border-hairline bg-background/90 backdrop-blur-md">
      <div className="container-page flex h-20 items-center justify-between">
        <Link to="/" className="font-display text-2xl tracking-tight text-foreground">
          Razzo <span className="text-primary">Stay</span>
        </Link>
        <nav className="hidden items-center gap-8 lg:flex">
          {NAV_LINKS.map((n) => (
            <a key={n.href} href={n.href} className="link-underline text-[13px] tracking-[0.1em] uppercase font-medium text-foreground/75 hover:text-foreground">
              {n.label}
            </a>
          ))}
        </nav>
        <div className="hidden items-center gap-4 lg:flex">
          <Link to="/dashboard-login" className="text-[13px] tracking-[0.1em] uppercase font-medium link-underline text-foreground">
            Sign in
          </Link>
          <Link to="/portal" className="btn-primary">
            Get started
          </Link>
        </div>
        <button onClick={() => setOpen((v) => !v)} className="p-2 text-foreground lg:hidden" aria-label="Menu">
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>
      {open && (
        <div className="border-t border-hairline bg-background lg:hidden">
          <div className="container-page flex flex-col gap-5 py-6">
            {NAV_LINKS.map((n) => (
              <a key={n.href} href={n.href} onClick={() => setOpen(false)} className="text-sm uppercase tracking-[0.1em] text-foreground">
                {n.label}
              </a>
            ))}
            <div className="hairline my-1" />
            <Link to="/dashboard-login" onClick={() => setOpen(false)} className="text-sm uppercase tracking-[0.1em] text-foreground">
              Sign in
            </Link>
            <Link to="/portal" onClick={() => setOpen(false)} className="btn-primary self-start">
              Get started
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}

/* ---------------------------------- HERO ---------------------------------- */

function Hero() {
  const stats = [
    { value: "10", label: "Business Units" },
    { value: "1", label: "Connected platform" },
    { value: "24/7", label: "Live operations" },
  ];

  return (
    <section className="relative isolate overflow-hidden surface-emerald">
      <img
        src={heroLobby}
        alt="Luxury hotel lobby at dusk with emerald marble and brass detailing"
        width={1600}
        height={1100}
        className="absolute inset-0 -z-10 h-full w-full object-cover opacity-35"
      />
      <div
        className="absolute inset-0 -z-10"
        style={{ background: "linear-gradient(120deg, rgba(14,42,34,0.94) 0%, rgba(14,42,34,0.78) 45%, rgba(20,80,63,0.55) 100%)" }}
      />

      <div className="container-page relative py-24 md:py-32 lg:py-40">
        <div className="max-w-3xl reveal">
          <div className="flex items-center gap-3">
            <span className="rule-brass" />
            <span className="text-[11px] font-semibold uppercase tracking-[0.24em] text-[#E2C182]">
              Hospitality Operations, Connected
            </span>
          </div>
          <h1 className="mt-7 display-xl uppercase text-[#F6F1E7]">
            One platform.
            <br />
            Every part of your
            <br />
            <span className="text-[#E2C182]">hospitality business.</span>
          </h1>
          <p className="mt-8 max-w-xl text-[17px] leading-relaxed text-[#DCE7E0]">
            Razzo Stay brings your accommodation, dining, wellness, events, recreation,
            transport and day-to-day operations into one connected system, whether you run one
            Business Unit or an entire hospitality operation.
          </p>
          <div className="mt-10 flex flex-wrap gap-4">
            <Link
              to="/portal"
              className="inline-flex h-12 items-center gap-2 rounded-md bg-[#C79A4B] px-7 text-sm font-semibold uppercase tracking-[0.12em] text-[#0E2A22] transition-colors hover:bg-[#E2C182]"
            >
              Get started <ArrowRight className="h-4 w-4" />
            </Link>
            <a
              href="#platform"
              className="inline-flex h-12 items-center rounded-md border border-white/25 px-7 text-sm font-semibold uppercase tracking-[0.12em] text-[#F6F1E7] transition-colors hover:bg-white/10"
            >
              Explore the platform
            </a>
          </div>
        </div>

        <dl className="mt-16 grid max-w-2xl grid-cols-3 gap-6 border-t border-white/15 pt-8">
          {stats.map((s) => (
            <div key={s.label}>
              <dt className="font-display text-4xl text-[#E2C182]">{s.value}</dt>
              <dd className="mt-1 text-xs uppercase tracking-[0.14em] text-[#B9CCC2]">{s.label}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

/* ---------------------------------- SHOWCASE BENTO ---------------------------------- */

function Showcase() {
  const tiles = [
    {
      img: brandSuite,
      title: "Accommodation",
      copy: "Reservations, rooms, guests and housekeeping across the whole stay.",
      className: "lg:col-span-2 lg:row-span-2",
      tall: true,
    },
    {
      img: brandDining,
      title: "Dining & Bar",
      copy: "Menus, tables, orders, kitchen flow and point of sale.",
      className: "lg:col-span-2",
      tall: false,
    },
    {
      img: brandSpa,
      title: "Spa & Wellness",
      copy: "Appointments, therapists, treatments and packages.",
      className: "lg:col-span-2",
      tall: false,
    },
  ];

  return (
    <section className="border-t border-hairline py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="The experience"
          title="Operations that feel as considered as the stay."
          intro="Every Business Unit gets a purpose-built workspace, tuned to the way that part of your property actually runs."
          align="center"
        />
        <div className="mt-14 grid gap-5 lg:grid-cols-4">
          {tiles.map((t) => (
            <article key={t.title} className={`bento group ${t.className}`}>
              <img
                src={t.img}
                alt={t.title}
                loading="lazy"
                width={1200}
                height={900}
                className={`w-full object-cover transition-transform duration-500 group-hover:scale-[1.03] ${t.tall ? "h-72 lg:h-[26rem]" : "h-56"}`}
              />
              <div className="p-6">
                <span className="rule-brass block" />
                <h3 className="mt-4 font-display text-2xl uppercase tracking-wide text-foreground">{t.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-subtle">{t.copy}</p>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}


/* ---------------------------------- BUSINESS UNIT STRIP ---------------------------------- */

function BusinessUnitStrip() {
  return (
    <section id="business-units" className="border-t border-hairline py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="Business Units"
          title="Built around the way your business operates."
          intro="Choose the operations you need today. Connect more as your business grows."
          align="center"
        />
        <div className="mt-14 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {BUSINESS_UNITS.map((u) => (
            <div key={u.name} className="border border-hairline bg-card p-5 transition-colors duration-150 hover:border-primary/40">
              <span className="grid h-9 w-9 place-items-center rounded-md bg-primary-soft text-primary">
                <u.icon className="h-4 w-4" />
              </span>
              <div className="mt-4 text-sm font-semibold text-foreground">{u.name}</div>
              <p className="mt-1.5 text-[13px] leading-relaxed text-subtle">{u.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- STANDALONE OR CONNECTED ---------------------------------- */

function StandaloneOrConnected() {
  const examples: { label: string; title: string; pages: string[] }[] = [
    { label: "Standalone Restaurant", title: "Restaurant", pages: ["Restaurant POS", "Menu", "Orders", "Kitchen", "Inventory", "Staff", "Reports"] },
    { label: "Standalone Spa", title: "Spa", pages: ["Appointments", "Treatments", "Therapists", "Clients", "POS", "Staff", "Reports"] },
    { label: "Connected Hospitality Operation", title: "Hotel", pages: ["Accommodation", "Restaurant", "Bar", "Spa", "Pool", "Events", "Laundry", "Transport"] },
  ];
  return (
    <section id="platform" className="bg-surface-secondary py-24 md:py-32">
      <div className="container-page">
        <SectionHeading eyebrow="Platform" title="Start with one. Connect everything." align="center" />
        <p className="mx-auto mt-5 max-w-2xl text-center text-[15px] leading-relaxed text-subtle">
          Razzo Stay does not force you into a full hotel system. Run a standalone
          Restaurant POS. Manage a Spa on its own. Operate a Gym independently. Or connect
          multiple Business Units into one hospitality operation.
        </p>
        <div className="mt-14 grid gap-6 lg:grid-cols-3">
          {examples.map((e) => (
            <div key={e.label} className="flex h-full flex-col border border-hairline bg-card p-7">
              <div className="eyebrow">{e.title}</div>
              <ul className="mt-5 flex-1 space-y-2.5">
                {e.pages.map((p) => (
                  <li key={p} className="flex items-center gap-2.5 text-sm text-foreground/85">
                    <span className="h-1 w-1 shrink-0 rounded-full bg-primary" />
                    {p}
                  </li>
                ))}
              </ul>
              <div className="mt-6 border-t border-hairline pt-4 text-[13px] font-medium text-subtle">{e.label}</div>
            </div>
          ))}
        </div>
        <p className="mt-10 text-center text-sm text-subtle">Your system grows with the way you operate.</p>
      </div>
    </section>
  );
}

/* ---------------------------------- CONNECTED ECOSYSTEM ---------------------------------- */

function ConnectedEcosystem() {
  const nodes: { icon: LucideIcon; label: string }[] = [
    { icon: BedDouble, label: "Accommodation" },
    { icon: UtensilsCrossed, label: "Restaurant" },
    { icon: Martini, label: "Bar" },
    { icon: Coffee, label: "Coffee Shop" },
    { icon: Sparkles, label: "Spa" },
    { icon: Dumbbell, label: "Gym" },
    { icon: CalendarRange, label: "Events" },
    { icon: Shirt, label: "Laundry" },
    { icon: Waves, label: "Pool" },
    { icon: Building2, label: "Transport" },
  ];
  const radius = 42;

  return (
    <section className="py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="One connected system"
          title="Everything works better when it works together."
          intro="A guest may book a room, order from the restaurant, visit the bar, use the spa, book an activity and request airport transportation, all during the same stay. Razzo Stay connects these operations while allowing each Business Unit to operate independently."
          align="center"
        />

        <div className="relative mx-auto mt-16 aspect-square w-full max-w-[560px]">
          <div className="absolute left-1/2 top-1/2 grid h-32 w-32 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-primary/25 bg-primary-soft text-center shadow-[var(--shadow-sm)]">
            <div>
              <div className="font-display text-sm font-semibold leading-tight text-primary">
                Hospitality
                <br />
                .Core
              </div>
            </div>
          </div>
          {nodes.map((n, i) => {
            const angle = (360 / nodes.length) * i - 90;
            const rad = (angle * Math.PI) / 180;
            const x = 50 + radius * Math.cos(rad);
            const y = 50 + radius * Math.sin(rad);
            return (
              <div
                key={n.label}
                className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1.5"
                style={{ left: `${x}%`, top: `${y}%` }}
              >
                <div className="grid h-11 w-11 place-items-center rounded-full border border-hairline bg-card text-primary shadow-[var(--shadow-sm)]">
                  <n.icon className="h-4 w-4" />
                </div>
                <span className="whitespace-nowrap text-[11px] font-medium text-subtle">{n.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- MASTER POS ---------------------------------- */

function MasterPOS() {
  const categories = ["All", "Coffee", "Food", "Bar", "Spa"];
  const items = [
    { name: "Cappuccino", price: "KSh 350" },
    { name: "Club Sandwich", price: "KSh 850" },
    { name: "House Red, glass", price: "KSh 700" },
    { name: "60-min Massage", price: "KSh 4,500" },
    { name: "Fresh Juice", price: "KSh 300" },
    { name: "Grilled Chicken", price: "KSh 1,200" },
  ];
  return (
    <section className="border-t border-hairline bg-surface-secondary py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="Master POS"
          title="Every Business Unit can sell."
          intro="Razzo Stay gives each operational Business Unit the tools to sell its own products, services, bookings or activities, while bringing transactions together through one connected payment and reporting layer. Each POS is adapted to the operation (a spa's checkout isn't a restaurant's checkout), but they all run on the same underlying platform."
          align="center"
        />

        <div className="mx-auto mt-14 max-w-3xl border border-hairline bg-card shadow-[var(--shadow-sm)]">
          <div className="flex items-center gap-2 border-b border-hairline p-3">
            {categories.map((c, i) => (
              <span key={c} className={`rounded-md px-3 py-1.5 text-xs font-medium ${i === 0 ? "bg-primary text-primary-foreground" : "text-subtle"}`}>
                {c}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr]">
            <div className="grid grid-cols-2 gap-2 p-4 sm:grid-cols-3">
              {items.map((it) => (
                <div key={it.name} className="rounded-md border border-hairline bg-background p-3">
                  <div className="text-xs font-medium text-foreground">{it.name}</div>
                  <div className="mt-1 text-[11px] text-subtle">{it.price}</div>
                </div>
              ))}
            </div>
            <div className="border-t border-hairline p-4 sm:border-l sm:border-t-0">
              <div className="text-[11px] uppercase tracking-[0.1em] text-subtle">Current order</div>
              <div className="mt-2 space-y-1.5 text-xs text-foreground/85">
                <div className="flex justify-between">
                  <span>1× Cappuccino</span>
                  <span>KSh 350</span>
                </div>
                <div className="flex justify-between">
                  <span>1× Club Sandwich</span>
                  <span>KSh 850</span>
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between rounded-md bg-primary-wash px-3 py-2">
                <span className="text-[11px] uppercase tracking-wide text-subtle">Total</span>
                <span className="text-base font-semibold tabular-nums text-foreground">KSh 1,200</span>
              </div>
              <div className="mt-3 inline-flex h-9 w-full items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
                Charge to room
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- BRANCHES ---------------------------------- */

function Branches() {
  const branches = [
    { label: "Branch 01", name: "Baraka Suites Nairobi" },
    { label: "Branch 02", name: "Baraka Suites Mombasa" },
    { label: "Branch 03", name: "Baraka Restaurant Kisumu" },
  ];
  return (
    <section className="py-24 md:py-32">
      <div className="container-page grid gap-14 lg:grid-cols-2 lg:items-center">
        <div>
          <SectionHeading
            eyebrow="Branches"
            title="One organization. Multiple branches."
            intro="Manage multiple branches from one organization while keeping each branch's operations, staff, revenue and Business Units properly separated. Choose a branch and work inside its operational context."
          />
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-subtle">
            Portfolio-level visibility lets owners understand the whole organization, while
            branch-level context keeps day-to-day operations focused.
          </p>
        </div>
        <div className="border border-hairline bg-card shadow-[var(--shadow-sm)]">
          <div className="border-b border-hairline p-5">
            <div className="text-[11px] uppercase tracking-[0.1em] text-subtle">Your organization</div>
            <div className="mt-1 font-display text-lg font-semibold text-foreground">Baraka Hospitality Group</div>
          </div>
          <div className="divide-y divide-hairline">
            {branches.map((b) => (
              <div key={b.label} className="flex items-center justify-between p-5">
                <div>
                  <div className="text-[11px] uppercase tracking-[0.08em] text-subtle">{b.label}</div>
                  <div className="mt-0.5 text-sm font-medium text-foreground">{b.name}</div>
                </div>
                <Building2 className="h-4 w-4 text-primary" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- GUEST EXPERIENCE ---------------------------------- */

function GuestExperience() {
  const items = ["Room information", "Restaurant", "Bar", "Spa", "Coffee Shop", "Pool & Recreation", "Laundry", "Transportation", "Guest requests", "Notifications"];
  return (
    <section className="border-t border-hairline bg-surface-secondary py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="Guest Portal · when Accommodation is active"
          title="Connect the guest experience to the operation."
          intro="When Accommodation is part of your operation, guests can discover and request the services your hospitality business actually offers, without your teams having to manage disconnected systems."
        />
        <div className="mt-10 flex flex-wrap gap-2.5">
          {items.map((it) => (
            <span key={it} className="rounded-full border border-hairline bg-card px-4 py-2 text-[13px] font-medium text-foreground/85">
              {it}
            </span>
          ))}
        </div>
        <p className="mt-8 max-w-2xl text-sm text-subtle">
          A guest sees only the Business Units your organization actually operates and has
          activated. A Spa-only business never shows a hotel Guest Portal.
        </p>
      </div>
    </section>
  );
}

/* ---------------------------------- OPERATIONS ---------------------------------- */

function Operations() {
  const groups: { icon: LucideIcon; title: string; items: string[] }[] = [
    { icon: UserCircle2, title: "Front Desk", items: ["Guests", "Reservations", "Check-in", "Check-out", "Guest requests"] },
    { icon: UtensilsCrossed, title: "Restaurant", items: ["Orders", "Kitchen", "Tables", "Menu", "POS"] },
    { icon: Sparkles, title: "Spa", items: ["Appointments", "Therapists", "Treatments", "Clients"] },
    { icon: BedDouble, title: "Housekeeping", items: ["Rooms", "Tasks", "Assignments", "Status"] },
    { icon: Users, title: "Management", items: ["Staff", "Attendance", "Leave", "Work allocation"] },
    { icon: Wallet, title: "Finance", items: ["Payments", "Revenue", "Invoices", "Reports"] },
  ];
  return (
    <section className="py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="Operations"
          title="From the front desk to the back office."
          intro="Razzo Stay brings operational work into one place, not just dashboards and reports."
          align="center"
        />
        <div className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <div key={g.title} className="border border-hairline bg-card p-6">
              <div className="flex items-center gap-2.5">
                <g.icon className="h-4 w-4 text-primary" />
                <div className="text-sm font-semibold text-foreground">{g.title}</div>
              </div>
              <ul className="mt-4 space-y-1.5">
                {g.items.map((it) => (
                  <li key={it} className="text-[13px] text-subtle">{it}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- STAFF MANAGEMENT ---------------------------------- */

function StaffManagement() {
  const items = ["Staff records", "Roles", "Departments", "Business Units", "Shifts", "Clock in / clock out", "Attendance", "Leave", "Work allocation", "Assignments"];
  return (
    <section className="border-t border-hairline bg-surface-secondary py-24 md:py-32">
      <div className="container-page grid gap-14 lg:grid-cols-2 lg:items-center">
        <div>
          <SectionHeading
            eyebrow="Staff"
            title="Manage people, not just permissions."
            intro="Hospitality operations depend on people doing specific work at specific times. Razzo Stay helps managers organize the workforce behind the operation."
          />
          <div className="mt-8 border-l-2 border-primary bg-card py-3 pl-5 pr-4">
            <p className="text-sm leading-relaxed text-foreground/85">
              <span className="font-semibold text-foreground">Not every staff member needs a system login.</span>{" "}
              Maintain staff records for everyone working in your operation, while giving system
              access only to employees who need it.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          {items.map((it) => (
            <span key={it} className="rounded-full border border-hairline bg-card px-4 py-2 text-[13px] font-medium text-foreground/85">
              {it}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- INVENTORY + FINANCE ---------------------------------- */

function InventoryFinance() {
  const revenueSources = ["Restaurant", "Bar", "Spa", "Coffee Shop", "Accommodation"];
  return (
    <section className="py-24 md:py-32">
      <div className="container-page grid gap-14 lg:grid-cols-2">
        <div>
          <div className="flex items-center gap-2.5">
            <Package className="h-4 w-4 text-primary" />
            <div className="eyebrow">Inventory &amp; purchasing</div>
          </div>
          <h3 className="mt-3 display-md text-foreground">Know what you have. Know what you use.</h3>
          <p className="mt-4 text-[15px] leading-relaxed text-subtle">
            Track the products, ingredients, supplies and operational items your Business Units
            depend on: restaurant ingredients, bar stock, spa products, coffee shop supplies,
            laundry and pool supplies, with stock movements, suppliers and purchasing all in one
            place.
          </p>
        </div>
        <div>
          <div className="flex items-center gap-2.5">
            <Wallet className="h-4 w-4 text-primary" />
            <div className="eyebrow">Finance</div>
          </div>
          <h3 className="mt-3 display-md text-foreground">Bring the numbers together.</h3>
          <p className="mt-4 text-[15px] leading-relaxed text-subtle">
            Sales can happen across different Business Units. Razzo Stay brings those
            transactions into one connected view: payments, revenue, invoices, suppliers,
            accounting and reports.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2 border border-hairline bg-card p-4">
            {revenueSources.map((s, i) => (
              <span key={s} className="flex items-center gap-2 text-[13px] text-subtle">
                {i > 0 && <span className="text-hairline">+</span>}
                {s}
              </span>
            ))}
            <ArrowRight className="mx-1 h-3.5 w-3.5 text-primary" />
            <span className="rounded-md bg-primary-soft px-2.5 py-1 text-[12px] font-semibold text-primary">Unified revenue view</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- ANALYTICS ---------------------------------- */

function Analytics() {
  const metrics = ["Revenue", "Orders", "Occupancy", "Bookings", "Appointments", "Memberships", "Staff activity", "Business Unit performance"];
  const bars = [30, 55, 40, 68, 52, 74];
  return (
    <section className="border-t border-hairline bg-surface-secondary py-24 md:py-32">
      <div className="container-page grid gap-14 lg:grid-cols-2 lg:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <LineChart className="h-4 w-4 text-primary" />
            <div className="eyebrow">Analytics</div>
          </div>
          <h3 className="mt-3 display-md text-foreground">See what is happening across your operation.</h3>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-subtle">
            Understand performance at the Business Unit, branch and organization level.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            {metrics.map((m) => (
              <span key={m} className="rounded-full border border-hairline bg-card px-3.5 py-1.5 text-[12px] font-medium text-foreground/80">
                {m}
              </span>
            ))}
          </div>
        </div>
        <div className="border border-hairline bg-card p-6 shadow-[var(--shadow-sm)]">
          <div className="flex h-40 items-end gap-3">
            {bars.map((h, i) => (
              <div key={i} className="flex-1 rounded-sm" style={{ height: `${h}%`, background: i === bars.length - 1 ? "var(--gold)" : "var(--primary)", opacity: i === bars.length - 1 ? 1 : 0.75 }} />
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between text-[11px] text-subtle">
            <span>Revenue by Business Unit</span>
            <span>Last 6 months</span>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- WHY HOSPITALITY.CORE ---------------------------------- */

function WhyHospitalityCore() {
  const reasons = [
    { n: "01", icon: Lock, title: "One connected platform", desc: "Run multiple hospitality operations without stitching together unrelated systems." },
    { n: "02", icon: ShieldCheck, title: "Modular by design", desc: "Use one Business Unit or combine several. Your platform reflects how your business actually operates." },
    { n: "03", icon: Building2, title: "Branch-aware", desc: "Manage multiple branches while keeping operational data properly separated." },
    { n: "04", icon: ClipboardList, title: "Operational, not just administrative", desc: "From orders and appointments to staff assignments and payments, the system is built around the work your teams actually do." },
  ];
  return (
    <section className="py-24 md:py-32">
      <div className="container-page">
        <SectionHeading eyebrow="Why Razzo Stay" title="Built for hospitality complexity." align="center" />
        <div className="mt-14 grid gap-6 sm:grid-cols-2">
          {reasons.map((r) => (
            <div key={r.n} className="border border-hairline bg-card p-7">
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-md bg-primary-soft text-primary">
                  <r.icon className="h-5 w-5" />
                </span>
                <span className="font-display text-3xl text-primary/25">{r.n}</span>
              </div>
              <h3 className="mt-6 font-display text-xl font-semibold text-foreground">{r.title}</h3>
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
    { n: "01", title: "Tell us what you operate.", desc: "Choose the Business Units your organization needs." },
    { n: "02", title: "Set up your branches.", desc: "Tell us where those operations are located." },
    { n: "03", title: "Choose your plan.", desc: "Your subscription determines the Business Units and capacity available to your organization." },
    { n: "04", title: "Configure your operation.", desc: "Set up your menus, treatments, services, staff, inventory, facilities and workflows." },
    { n: "05", title: "Run your business.", desc: "Operate your hospitality business from one connected platform." },
  ];
  return (
    <section id="how-it-works" className="border-t border-hairline bg-surface-secondary py-24 md:py-32">
      <div className="container-page">
        <SectionHeading eyebrow="How it works" title="Get started in a few steps." align="center" />
        <div className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((s) => (
            <div key={s.n}>
              <div className="font-display text-4xl text-primary/30">{s.n}</div>
              <h3 className="mt-4 text-[15px] font-semibold text-foreground">{s.title}</h3>
              <p className="mt-2 text-[13px] leading-relaxed text-subtle">{s.desc}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- PRICING PREVIEW ---------------------------------- */

function PricingPreview() {
  const plans = [
    { name: "Single Unit", desc: "For businesses starting with one Business Unit.", features: ["One Business Unit", "One branch", "Core operations & POS"] },
    { name: "Starter", desc: "For growing operations with multiple capabilities.", features: ["A few Business Units", "One branch", "Reporting & staff management"] },
    { name: "Professional", desc: "For broader hospitality operations and multiple Business Units/branches.", features: ["Multiple Business Units", "Multiple branches", "Portfolio-level reporting"], popular: true },
    { name: "Enterprise", desc: "For larger, more complex organizations.", features: ["Every Business Unit", "Unlimited branches", "Dedicated onboarding"] },
  ];
  return (
    <section id="pricing" className="py-24 md:py-32">
      <div className="container-page">
        <SectionHeading
          eyebrow="Pricing"
          title="A plan that fits the way you operate."
          intro="Whether you run one Business Unit or a broader hospitality operation, choose the capacity that matches your business."
          align="center"
        />
        <div className="mt-14 grid gap-6 lg:grid-cols-4">
          {plans.map((p) => (
            <div key={p.name} className={`flex h-full flex-col border p-7 ${p.popular ? "border-primary shadow-[var(--shadow-md)]" : "border-hairline"}`}>
              {p.popular && (
                <span className="mb-4 inline-flex w-fit rounded-full bg-primary-soft px-2.5 py-1 text-[10px] font-semibold uppercase tracking-widest text-primary">
                  Most chosen
                </span>
              )}
              <div className="font-display text-xl font-semibold text-foreground">{p.name}</div>
              <p className="mt-2 text-[13px] leading-relaxed text-subtle">{p.desc}</p>
              <ul className="mt-6 flex-1 space-y-2.5">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-2.5 text-[13px] text-foreground/85">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mt-10 flex justify-center">
          <Link to="/portal" className="btn-primary">
            Explore plans <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- TRUST / ABOUT ---------------------------------- */

function Trust() {
  const points = [
    { icon: Lock, label: "Secure" },
    { icon: Building2, label: "Branch-aware" },
    { icon: ShieldCheck, label: "Role-aware" },
    { icon: Package, label: "Modular" },
    { icon: CreditCard, label: "Operational" },
  ];
  return (
    <section id="about" className="border-t border-hairline bg-surface-secondary py-24 md:py-32">
      <div className="container-page text-center">
        <p className="mx-auto max-w-2xl font-display text-2xl font-semibold leading-snug text-foreground">
          Designed to bring hospitality operations into one connected system.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-x-10 gap-y-4">
          {points.map((p) => (
            <div key={p.label} className="flex items-center gap-2 text-sm font-medium text-subtle">
              <p.icon className="h-4 w-4 text-primary" />
              {p.label}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- FINAL CTA ---------------------------------- */

function FinalCTA() {
  return (
    <section className="py-24 md:py-32">
      <div className="container-page">
        <div className="border border-hairline bg-card px-8 py-16 text-center md:px-16 md:py-24">
          <div className="eyebrow">Ready when you are</div>
          <h2 className="mt-6 display-lg text-foreground">Build the hospitality operation that fits your business.</h2>
          <p className="mx-auto mt-4 max-w-xl text-lg text-subtle">
            Start with one Business Unit or connect the operations that make your business unique.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/portal" className="btn-primary">
              Get started <ArrowRight className="h-4 w-4" />
            </Link>
            <a href="#platform" className="btn-ghost">
              Explore the platform
            </a>
          </div>
          <p className="mt-6 text-sm text-subtle">Set up your organization and choose the Business Units you need.</p>
        </div>
      </div>
    </section>
  );
}

/* ---------------------------------- FOOTER ---------------------------------- */

function MarketingFooter() {
  const businessUnits = BUSINESS_UNITS.map((u) => u.name);
  return (
    <footer className="bg-ink text-white">
      <div className="container-page py-20">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_1fr_1fr_1fr_1fr]">
          <div>
            <div className="font-display text-2xl">
              Razzo <span className="text-primary">Stay</span>
            </div>
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/60">
              Connected operations for modern hospitality.
            </p>
          </div>

          <FooterCol title="Product" links={[
            ["Platform", "#platform"],
            ["Business Units", "#business-units"],
            ["Pricing", "#pricing"],
            ["How It Works", "#how-it-works"],
          ]} />

          <div>
            <div className="eyebrow text-white/60 !text-white/60">Business Units</div>
            <ul className="mt-6 space-y-3">
              {businessUnits.slice(0, 5).map((label) => (
                <li key={label} className="text-[13px] text-white/70">{label}</li>
              ))}
            </ul>
          </div>
          <div>
            <div className="eyebrow text-white/60 !text-white/60 lg:invisible">More</div>
            <ul className="mt-6 space-y-3 lg:mt-6">
              {businessUnits.slice(5).map((label) => (
                <li key={label} className="text-[13px] text-white/70">{label}</li>
              ))}
            </ul>
          </div>

          <div>
            <div className="eyebrow text-white/60 !text-white/60">Account</div>
            <ul className="mt-6 space-y-3">
              <li><Link to="/dashboard-login" className="text-[15px] text-white/80 transition hover:text-white">Sign in</Link></li>
              <li><Link to="/portal" className="text-[15px] text-white/80 transition hover:text-white">Get started</Link></li>
              <li><a href="#about" className="text-[15px] text-white/80 transition hover:text-white">About</a></li>
            </ul>
          </div>
        </div>

        <div className="mt-16 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-8 text-[13px] text-white/50 sm:flex-row sm:items-center">
          <div>© {new Date().getFullYear()} Razzo Stay. All rights reserved.</div>
          <div className="flex gap-6">
            <span className="text-white/40">Privacy</span>
            <span className="text-white/40">Terms</span>
          </div>
        </div>
      </div>
    </footer>
  );
}

function FooterCol({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <div className="eyebrow text-white/60 !text-white/60">{title}</div>
      <ul className="mt-6 space-y-3">
        {links.map(([label, href]) => (
          <li key={label}>
            <a href={href} className="text-[15px] text-white/80 transition hover:text-white">
              {label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
