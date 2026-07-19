import { createFileRoute, Link, Outlet, useSearch } from "@tanstack/react-router";
import { BrandLockup } from "@/components/hospitality/brand-mark";
import { Atmosphere } from "@/components/hospitality/atmosphere";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { getPublicSiteName } from "@/lib/api/public-server";

export const Route = createFileRoute("/_public")({
  loader: () => getPublicSiteName(),
  head: ({ loaderData }) => {
    if (loaderData?.isPlatformDomain) {
      return {
        meta: [
          { title: "Hospitality Core — Run your property, direct-book your guests" },
          {
            name: "description",
            content: "The operations platform for hotels, lodges, and short-stay properties in Kenya.",
          },
        ],
      };
    }
    const name = loaderData?.propertyName;
    return {
      meta: [
        { title: name ? `${name} — Book Direct` : "Book direct — Hospitality Core" },
        {
          name: "description",
          content: name
            ? `Book your stay at ${name} directly — real-time availability, no third-party fees, pay by M-Pesa.`
            : "Book your stay directly, no third-party fees.",
        },
      ],
    };
  },
  component: RootPage,
});

// The bare platform domain is never a tenant's own domain — every tenant's
// guest site is required to live on its own separate domain now, so there's
// nothing to book here. This is our own marketing homepage instead: what the
// platform is, and where to sign up or log in.
function MarketingHome() {
  return (
    <div className="relative min-h-dvh">
      <Atmosphere variant="lobby" intensity={0.2} />
      <div className="relative z-10">
        <header className="border-b border-white/5 bg-background/70 backdrop-blur-xl">
          <div className="mx-auto flex max-w-[1200px] items-center justify-between px-6 py-4 md:px-10">
            <BrandLockup subtitle="Hotel operations, run properly" />
            <div className="flex items-center gap-3">
              <Link to="/login">
                <PrimaryButton variant="ghost" size="sm">Log in</PrimaryButton>
              </Link>
              <Link to="/signup">
                <PrimaryButton variant="emerald" size="sm">Sign up</PrimaryButton>
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-[1200px] px-6 py-24 md:px-10">
          <div className="max-w-2xl">
            <div className="text-eyebrow text-gold/80">Hospitality Core</div>
            <h1 className="mt-6 font-display text-4xl font-medium leading-[1.1] tracking-tight text-foreground md:text-5xl">
              One system for reservations, front desk, housekeeping, and direct bookings.
            </h1>
            <p className="mt-6 max-w-lg text-base leading-relaxed text-muted-foreground">
              Run your property from here — reservations, staff, payments, reporting. Your guests book on your
              own domain, with real-time availability and M-Pesa payment, no double-booking possible.
            </p>
            <div className="mt-10 flex flex-wrap gap-3">
              <Link to="/signup">
                <PrimaryButton variant="emerald" size="lg">Sign up your property</PrimaryButton>
              </Link>
              <Link to="/login">
                <PrimaryButton variant="ghost" size="lg">Log in</PrimaryButton>
              </Link>
            </div>
          </div>

          <div className="mt-20 grid gap-4 md:grid-cols-3">
            <GlassPanel className="p-6">
              <div className="text-eyebrow">Reservations</div>
              <p className="mt-2 text-sm text-muted-foreground">
                A single ledger that makes double-booking structurally impossible — every booking, from any
                channel, goes through the same guarantee.
              </p>
            </GlassPanel>
            <GlassPanel className="p-6">
              <div className="text-eyebrow">Direct bookings</div>
              <p className="mt-2 text-sm text-muted-foreground">
                Your guests book on your own domain, real-time availability, paid by M-Pesa — no third-party
                commission.
              </p>
            </GlassPanel>
            <GlassPanel className="p-6">
              <div className="text-eyebrow">Front desk &amp; housekeeping</div>
              <p className="mt-2 text-sm text-muted-foreground">
                Check-ins, room status, and every department — kitchen, laundry, security, suppliers — connected
                in one place.
              </p>
            </GlassPanel>
          </div>
        </main>

        <footer className="border-t border-white/5 bg-background/60">
          <div className="mx-auto px-6 py-6 text-[10px] uppercase tracking-widest text-muted-foreground md:px-10">
            © Hospitality Core
          </div>
        </footer>
      </div>
    </div>
  );
}

function RootPage() {
  const { isPlatformDomain } = Route.useLoaderData();
  if (isPlatformDomain) {
    return <MarketingHome />;
  }
  return <GuestBookLayout />;
}

function GuestBookLayout() {
  const { propertyName } = Route.useLoaderData();
  // Set by our own embeddable widget snippet (widget.js appends ?embed=1 to
  // the iframe src) — not a route param any page needs to know about, just
  // an ambient flag this layout reads to hide the one link that would be
  // wrong to show a guest booking through another hotel's own website: our
  // internal dev "back to platform" convenience link.
  const search = useSearch({ strict: false }) as { embed?: string | number | boolean };
  // TanStack Router's default search parser JSON-decodes values, so "?embed=1"
  // may arrive as the number 1 rather than the string "1" — compare loosely
  // rather than assuming one specific type.
  const isEmbed = String(search.embed) === "1" || search.embed === true;

  return (
    <div className="relative min-h-dvh">
      <Atmosphere variant="skyline" intensity={0.15} />
      <div className="relative z-10">
        <header className="sticky top-0 z-30 border-b border-white/5 bg-background/70 backdrop-blur-xl">
          <div className="mx-auto flex max-w-[1400px] items-center justify-between px-6 py-4 md:px-10">
            <Link to="/">
              {propertyName ? (
                <span className="font-display text-lg font-medium tracking-tight text-foreground">
                  {propertyName}
                </span>
              ) : (
                <BrandLockup subtitle="Book direct" />
              )}
            </Link>
          </div>
        </header>
        <Outlet />
        <footer className="mt-24 border-t border-white/5 bg-background/60">
          <div className="mx-auto max-w-[1400px] px-6 py-10 md:px-10">
            {propertyName && (
              <div className="font-display text-lg font-medium tracking-tight text-foreground">
                {propertyName}
              </div>
            )}
            <p className="mt-4 max-w-sm text-xs leading-relaxed text-muted-foreground">
              Book your stay directly — no third-party fees, and payment happens right here via M-Pesa.
            </p>
          </div>
          <div className="border-t border-white/5">
            <div className="mx-auto flex max-w-[1400px] items-center justify-between px-6 py-6 text-[10px] uppercase tracking-widest text-muted-foreground md:px-10">
              <span>Powered by Hospitality Core</span>
              {!isEmbed && (
                <Link to="/platform" className="hover:text-foreground">Back to platform</Link>
              )}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
