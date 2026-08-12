import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import { listPublicProperties, listPublicFacilities } from "@/lib/api/public";
import { currency } from "@/lib/format";
import { useScrollReveal } from "@/hooks/use-scroll-reveal";
import pool from "@/assets/facility-pool.jpg";
import spa from "@/assets/spa.jpg";
import heroLobby from "@/assets/hero-lobby.jpg";
import dining from "@/assets/dining.jpg";
import wedding from "@/assets/experience-wedding.jpg";
import type { Facility, FacilityType } from "@/lib/api/types";

export const Route = createFileRoute("/$tenantSlug/guest/facilities")({
  head: () => ({
    meta: [
      { title: "Facilities — Hospitality Core" },
      { name: "description", content: "Every amenity the property actually offers." },
      { property: "og:title", content: "Facilities — Hospitality Core" },
    ],
  }),
  component: FacilitiesPage,
});

const IMAGES: Record<FacilityType, string> = {
  POOL: pool,
  SPA: spa,
  RESTAURANT_TABLE: dining,
  EVENT_SPACE: wedding,
  CONFERENCE_ROOM: heroLobby,
  GYM: heroLobby,
  OTHER: heroLobby,
};

const LABELS: Record<FacilityType, string> = {
  EVENT_SPACE: "Event space",
  CONFERENCE_ROOM: "Conference room",
  POOL: "Pool",
  GYM: "Gym",
  SPA: "Spa",
  RESTAURANT_TABLE: "Dining",
  OTHER: "Facility",
};

// A dedicated deep-dive page exists for Dining; every other type
// (including Spa, deliberately — it's a section here, not its own page)
// links honestly to /contact instead of a page that doesn't exist.
const DEEP_PAGE: Partial<Record<FacilityType, string>> = {
  RESTAURANT_TABLE: "/guest/dining",
};

// Display order for grouping the grid into labeled sections — same order
// already used by the Ops Dashboard's own facility-type breakdown
// (dashboard.facilities.tsx), kept consistent rather than inventing a
// second ordering.
const FACILITY_TYPE_ORDER: FacilityType[] = [
  "EVENT_SPACE",
  "CONFERENCE_ROOM",
  "POOL",
  "GYM",
  "SPA",
  "RESTAURANT_TABLE",
  "OTHER",
];

// A plain function call (vs. an inline template literal) keeps this typed
// as plain `string`, which TanStack Router's <Link to> accepts — an inline
// template literal gets inferred as a specific pattern type instead and
// fails to match the known-route union.
function facilityDeepLink(tenantSlug: string, type: FacilityType): string {
  return `/${tenantSlug}${DEEP_PAGE[type] ?? "/guest/contact"}`;
}

function FacilitiesPage() {
  const { tenantSlug } = Route.useParams();
  const properties = useQuery({
    queryKey: ["public", "properties"],
    queryFn: listPublicProperties,
  });
  const [propertyId, setPropertyId] = useState<string | undefined>(undefined);
  const facilities = useQuery({
    queryKey: ["public", "facilities", propertyId],
    queryFn: () => listPublicFacilities(propertyId),
  });
  const items = facilities.data ?? [];
  const showPropertyFilter = (properties.data ?? []).length > 1;
  const propertyName = (id: string) => properties.data?.find((p) => p.id === id)?.name;

  return (
    <SiteShell>
      <PageHero eyebrow="Facilities" title="Space to gather, space to breathe." image={pool} />

      {showPropertyFilter && (
        <div className="container-page -mt-8 mb-8 flex flex-wrap gap-2">
          <button
            onClick={() => setPropertyId(undefined)}
            className={propertyId === undefined ? "btn-primary text-xs" : "btn-ghost text-xs"}
          >
            All properties
          </button>
          {(properties.data ?? []).map((p) => (
            <button
              key={p.id}
              onClick={() => setPropertyId(p.id)}
              className={propertyId === p.id ? "btn-primary text-xs" : "btn-ghost text-xs"}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}

      <section className="container-page py-32">
        {facilities.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : items.length === 0 ? (
          <p className="text-subtle">Nothing published here yet — check back soon.</p>
        ) : (
          <div className="grid gap-20">
            {FACILITY_TYPE_ORDER.map((type) => {
              const group = items.filter((f) => f.type === type);
              if (group.length === 0) return null;
              return (
                <FacilityTypeSection
                  key={type}
                  label={LABELS[type]}
                  items={group}
                  tenantSlug={tenantSlug}
                  showPropertyFilter={showPropertyFilter}
                  propertyName={propertyName}
                />
              );
            })}
          </div>
        )}
      </section>
    </SiteShell>
  );
}

// Its own component so the scroll-reveal hook gets one stable ref per
// type's grid — a .map() callback in the parent can't call a hook itself.
function FacilityTypeSection({
  label,
  items,
  tenantSlug,
  showPropertyFilter,
  propertyName,
}: {
  label: string;
  items: Facility[];
  tenantSlug: string;
  showPropertyFilter: boolean;
  propertyName: (id: string) => string | undefined;
}) {
  const gridRef = useScrollReveal<HTMLDivElement>([items.length]);

  return (
    <div>
      <h2 className="font-display text-3xl">{label}</h2>
      <div ref={gridRef} className="mt-8 grid gap-8 md:grid-cols-2">
        {items.map((f) => (
          <Link key={f.id} to={facilityDeepLink(tenantSlug, f.type)} className="group">
            <div className="relative aspect-[4/3] overflow-hidden">
              <img
                src={IMAGES[f.type]}
                alt={f.name}
                loading="lazy"
                className="h-full w-full object-cover transition-transform duration-[1200ms] group-hover:scale-105"
              />
            </div>
            <div className="mt-6 flex items-baseline justify-between gap-4">
              <div>
                {showPropertyFilter && propertyName(f.propertyId) && (
                  <div className="eyebrow">{propertyName(f.propertyId)}</div>
                )}
                <h3 className="font-display text-3xl mt-1">{f.name}</h3>
              </div>
              <div className="text-subtle text-sm shrink-0">
                <span className="text-[11px] tracking-[0.2em] uppercase mr-1">From</span>
                <span className="text-foreground font-medium">{currency(f.basePrice)}</span>
              </div>
            </div>
            {f.description && <p className="mt-3 text-subtle text-lg">{f.description}</p>}
          </Link>
        ))}
      </div>
    </div>
  );
}
