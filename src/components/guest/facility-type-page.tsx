import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { useReveal } from "@/hooks/use-reveal";
import { listPublicFacilities } from "@/lib/api/public";
import { currency } from "@/lib/format";
import { usePropertyName } from "@/hooks/use-property-name";
import type { Facility, FacilityType } from "@/lib/api/types";

// Real per-type settings a facility might have on file (see
// facility-fields.ts on the admin side) — shown when present, never
// invented when absent. Different types use different keys, so this reads
// loosely rather than assuming a fixed shape.
function readHours(facility: Facility): string | null {
  const s = facility.settings as Record<string, unknown> | null;
  const open = s?.openingTime;
  const close = s?.closingTime;
  if (typeof open === "string" && typeof close === "string") return `${open} – ${close}`;
  return null;
}

export function FacilityTypePage({
  facilityType,
  eyebrow,
  title,
  gradient,
  fallbackDescription,
}: {
  facilityType: FacilityType;
  eyebrow: string;
  title: string;
  /** A tasteful CSS gradient for the hero — no stock photo pretends to be this specific property's own space. */
  gradient: string;
  fallbackDescription: string;
}) {
  const ref = useReveal<HTMLDivElement>();
  const propertyName = usePropertyName();
  const facilities = useQuery({ queryKey: ["public", "facilities"], queryFn: listPublicFacilities });
  const facility = (facilities.data ?? []).find((f) => f.type === facilityType);

  return (
    <div ref={ref} className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} transparent />
      <section className="relative h-[70vh] min-h-[480px] overflow-hidden" style={{ background: gradient }}>
        <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/10 to-background" />
        <div className="relative container-luxe h-full flex flex-col justify-end pb-24 text-white float-up">
          <div className="eyebrow !text-white/80">{eyebrow}</div>
          <h1 className="display-1 mt-4 max-w-3xl">{title}</h1>
        </div>
      </section>

      <section className="py-24">
        <div className="container-luxe grid lg:grid-cols-[1.3fr_1fr] gap-16">
          {facilities.isLoading ? (
            <div className="flex h-40 items-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : facility ? (
            <>
              <div data-reveal className="reveal">
                <p className="text-xl leading-relaxed text-foreground/85">
                  {facility.description || fallbackDescription}
                </p>
                {facility.capacity && (
                  <p className="mt-6 text-sm text-muted-foreground">Up to {facility.capacity} guests</p>
                )}
              </div>
              <aside data-reveal className="reveal bg-card border border-border p-8 h-fit lg:sticky lg:top-28">
                <div className="eyebrow">Reservation</div>
                <div className="mt-3 font-display text-2xl">{facility.name}</div>
                <dl className="mt-6 divide-y divide-border">
                  {readHours(facility) && (
                    <div className="flex justify-between py-3">
                      <dt className="text-muted-foreground">Hours</dt>
                      <dd>{readHours(facility)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between py-3">
                    <dt className="text-muted-foreground">From</dt>
                    <dd className="font-display text-primary text-xl">
                      {currency(facility.basePrice)}
                      {facility.pricingMode === "HOURLY" ? " / hr" : ""}
                    </dd>
                  </div>
                </dl>
                <Link to="/booking" className="btn-luxe w-full mt-6">
                  Enquire to Reserve
                </Link>
                <Link
                  to="/contact"
                  className="w-full mt-3 inline-flex items-center justify-center py-3 text-sm tracking-[0.18em] uppercase font-medium border border-border hover:border-primary hover:text-primary transition"
                >
                  Ask the Property
                </Link>
              </aside>
            </>
          ) : (
            <div data-reveal className="reveal">
              <p className="text-xl leading-relaxed text-foreground/85">
                {propertyName} doesn't currently offer this. Reach out directly and the team can let you
                know if that changes.
              </p>
              <Link to="/contact" className="btn-luxe mt-8 inline-flex">
                Contact the Property
              </Link>
            </div>
          )}
        </div>
      </section>

      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
