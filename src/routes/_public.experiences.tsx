import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { useReveal } from "@/hooks/use-reveal";
import { usePropertyName } from "@/hooks/use-property-name";
import { listPublicFacilities } from "@/lib/api/public";
import { currency } from "@/lib/format";
import type { FacilityType } from "@/lib/api/types";

export const Route = createFileRoute("/_public/experiences")({
  head: () => ({ meta: [{ title: "Experiences" }] }),
  component: Experiences,
});

const TYPE_LABEL: Record<FacilityType, string> = {
  EVENT_SPACE: "Events",
  CONFERENCE_ROOM: "Conference",
  POOL: "Pool",
  GYM: "Fitness",
  SPA: "Spa",
  RESTAURANT_TABLE: "Dining",
  OTHER: "Facility",
};

// Every dedicated deep-dive page this template has (spa/weddings/dining)
// vs. everything else, which honestly routes to /contact instead of a
// page that doesn't exist.
const TYPE_PAGE: Partial<Record<FacilityType, string>> = {
  SPA: "/spa",
  EVENT_SPACE: "/weddings",
  RESTAURANT_TABLE: "/dining",
};

// A real overview built from whatever facilities this property has
// actually enabled and created — not a curated list of invented tours
// or excursions, since this system has no such model yet.
function Experiences() {
  const ref = useReveal<HTMLDivElement>();
  const propertyName = usePropertyName();
  const facilities = useQuery({ queryKey: ["public", "facilities"], queryFn: listPublicFacilities });

  return (
    <div ref={ref} className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} transparent />
      <section className="container-luxe pt-40 pb-16">
        <div className="eyebrow">On the Property</div>
        <h1 className="display-1 mt-4 max-w-2xl">Experiences at {propertyName}</h1>
        <p className="mt-6 max-w-xl text-lg text-muted-foreground">
          Everything currently on offer — reserve ahead, or ask the team once you've arrived.
        </p>
      </section>

      <section className="container-luxe pb-28">
        {facilities.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (facilities.data ?? []).length === 0 ? (
          <p className="text-muted-foreground">Nothing published here yet — check back soon.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            {(facilities.data ?? []).map((f, i) => (
              <div
                key={f.id}
                data-reveal
                style={{ transitionDelay: `${i * 60}ms` }}
                className="reveal bg-card border border-border p-8 flex flex-col justify-between"
              >
                <div>
                  <div className="eyebrow">{TYPE_LABEL[f.type]}</div>
                  <div className="mt-3 font-display text-2xl">{f.name}</div>
                  {f.capacity && <p className="mt-2 text-sm text-muted-foreground">Up to {f.capacity} guests</p>}
                </div>
                <div className="mt-10 flex items-end justify-between border-t border-border pt-6">
                  <div className="font-display text-xl text-primary">
                    {currency(f.basePrice)}
                    {f.pricingMode === "HOURLY" && <span className="ml-1 text-sm text-muted-foreground">/ hr</span>}
                  </div>
                  <Link
                    to={TYPE_PAGE[f.type] ?? "/contact"}
                    className="text-sm tracking-[0.18em] uppercase font-medium link-underline"
                  >
                    Learn more
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
