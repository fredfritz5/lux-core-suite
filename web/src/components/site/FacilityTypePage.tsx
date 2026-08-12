import { Link, useParams } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import { listPublicFacilities, listPublicMedia, mediaUrl } from "@/lib/api/public";
import { currency } from "@/lib/format";
import type { Facility, FacilityType } from "@/lib/api/types";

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
  intro,
  image,
  fallbackDescription,
}: {
  facilityType: FacilityType;
  eyebrow: string;
  title: string;
  intro: string;
  image: string;
  fallbackDescription: string;
}) {
  const { tenantSlug } = useParams({ strict: false }) as { tenantSlug?: string };
  const bookHref: string = `/${tenantSlug}/guest/book`;
  const contactHref: string = `/${tenantSlug}/guest/contact`;
  const facilities = useQuery({
    queryKey: ["public", "facilities"],
    queryFn: () => listPublicFacilities(),
  });
  const facility = (facilities.data ?? []).find((f) => f.type === facilityType);
  const photos = useQuery({
    queryKey: ["public-media", "FACILITY", facility?.id],
    queryFn: () => listPublicMedia({ category: "FACILITY", linkedToId: facility!.id }),
    enabled: Boolean(facility),
  });

  return (
    <SiteShell>
      <PageHero eyebrow={eyebrow} title={title} intro={intro} image={image} />
      <section className="container-page py-32">
        {facilities.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : facility ? (
          <div className="grid gap-16 lg:grid-cols-[1fr_1.4fr] items-start">
            <div>
              <div className="eyebrow">Reservation</div>
              <h2 className="display-lg mt-4">{facility.name}</h2>
              {facility.capacity && (
                <p className="mt-4 text-subtle">Up to {facility.capacity} guests</p>
              )}
              <dl className="mt-8 grid gap-4 border-t border-hairline pt-6 max-w-sm">
                {readHours(facility) && (
                  <div className="flex justify-between">
                    <dt className="text-subtle">Hours</dt>
                    <dd>{readHours(facility)}</dd>
                  </div>
                )}
                <div className="flex justify-between">
                  <dt className="text-subtle">From</dt>
                  <dd className="font-display text-xl text-primary">
                    {currency(facility.basePrice)}
                    {facility.pricingMode === "HOURLY" ? " / hr" : ""}
                  </dd>
                </div>
              </dl>
              <Link to={bookHref} className="btn-primary mt-10">
                Reserve
              </Link>
            </div>
            <div>
              <p className="text-subtle text-lg leading-relaxed">
                {facility.description || fallbackDescription}
              </p>
              {(photos.data ?? []).length > 0 && (
                <div className="mt-8 grid grid-cols-2 gap-3">
                  {(photos.data ?? []).map((asset) => (
                    <div key={asset.id} className="aspect-[4/3] overflow-hidden">
                      <img
                        src={mediaUrl(asset)}
                        alt={asset.altText ?? facility.name}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="max-w-xl">
            <div className="eyebrow">Not currently offered</div>
            <h2 className="display-md mt-4">This property doesn't offer this yet.</h2>
            <p className="mt-4 text-subtle text-lg leading-relaxed">
              Reach out directly and the team can let you know if that changes.
            </p>
            <Link to={contactHref} className="btn-primary mt-8">
              Contact the property
            </Link>
          </div>
        )}
      </section>
    </SiteShell>
  );
}
