import { createFileRoute, Link, Outlet, useSearch } from "@tanstack/react-router";
import { BrandLockup } from "@/components/hospitality/brand-mark";
import { Atmosphere } from "@/components/hospitality/atmosphere";
import { getPublicSiteName } from "@/lib/api/public-server";

export const Route = createFileRoute("/_public")({
  loader: () => getPublicSiteName(),
  head: ({ loaderData }) => {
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
  component: BookLayout,
});

function BookLayout() {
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
