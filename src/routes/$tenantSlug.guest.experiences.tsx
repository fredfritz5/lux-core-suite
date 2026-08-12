import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import { listPublicFacilities } from "@/lib/api/public";
import { currency } from "@/lib/format";
import wedding from "@/assets/experience-wedding.jpg";
import heroAerial from "@/assets/hero-aerial.jpg";
import dining from "@/assets/dining.jpg";
import spa from "@/assets/spa.jpg";
import pool from "@/assets/facility-pool.jpg";
import heroLobby from "@/assets/hero-lobby.jpg";
import type { FacilityType } from "@/lib/api/types";

export const Route = createFileRoute("/$tenantSlug/guest/experiences")({
  head: () => ({
    meta: [
      { title: "Experiences — Hospitality Core" },
      { name: "description", content: "Everything currently on offer at the property." },
      { property: "og:title", content: "Experiences — Hospitality Core" },
    ],
  }),
  component: ExperiencesPage,
});

const IMAGES: Record<FacilityType, string> = {
  EVENT_SPACE: wedding,
  POOL: pool,
  RESTAURANT_TABLE: dining,
  SPA: spa,
  CONFERENCE_ROOM: heroLobby,
  GYM: heroAerial,
  OTHER: heroLobby,
};

const LABELS: Record<FacilityType, string> = {
  EVENT_SPACE: "Weddings & Events",
  CONFERENCE_ROOM: "Conference",
  POOL: "Pool",
  GYM: "Fitness",
  SPA: "Spa",
  RESTAURANT_TABLE: "Dining",
  OTHER: "Facility",
};

const DEEP_PAGE: Partial<Record<FacilityType, string>> = {
  SPA: "/guest/facilities",
  RESTAURANT_TABLE: "/guest/dining",
};

// A plain function call (vs. an inline template literal) keeps this typed
// as plain `string`, which TanStack Router's <Link to> accepts — an inline
// template literal gets inferred as a specific pattern type instead and
// fails to match the known-route union.
function facilityDeepLink(tenantSlug: string, type: FacilityType): string {
  return `/${tenantSlug}${DEEP_PAGE[type] ?? "/guest/contact"}`;
}

function ExperiencesPage() {
  const { tenantSlug } = Route.useParams();
  const facilities = useQuery({
    queryKey: ["public", "facilities"],
    queryFn: () => listPublicFacilities(),
  });
  const items = facilities.data ?? [];

  return (
    <SiteShell>
      <PageHero eyebrow="Experiences" title="Occasions, curated." image={wedding} />
      <section className="container-page py-32">
        {facilities.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : items.length === 0 ? (
          <p className="text-subtle">Nothing published here yet — check back soon.</p>
        ) : (
          <div className="grid gap-12 md:grid-cols-2">
            {items.map((f) => (
              <div key={f.id} className="group">
                <div className="relative aspect-[4/3] overflow-hidden">
                  <img
                    src={IMAGES[f.type]}
                    alt={f.name}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-[1400ms] group-hover:scale-105"
                  />
                </div>
                <div className="mt-6">
                  <div className="eyebrow">{LABELS[f.type]}</div>
                  <h3 className="font-display text-3xl mt-2">{f.name}</h3>
                  <p className="mt-3 text-subtle text-lg leading-relaxed max-w-lg">
                    {f.description ||
                      `From ${currency(f.basePrice)}${f.pricingMode === "HOURLY" ? " / hour" : ""}`}
                  </p>
                  <Link
                    to={facilityDeepLink(tenantSlug, f.type)}
                    className="mt-6 inline-flex items-center gap-2 text-primary text-sm tracking-[0.14em] uppercase link-underline"
                  >
                    Enquire
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </SiteShell>
  );
}
