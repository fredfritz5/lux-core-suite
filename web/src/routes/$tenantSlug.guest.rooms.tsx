import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { PageHero } from "@/components/site/PageHero";
import { BookingWidget } from "@/components/site/BookingWidget";
import {
  listPublicMedia,
  mediaUrl,
  listPublicProperties,
  listPublicRoomTypes,
} from "@/lib/api/public";
import { currency } from "@/lib/format";
import type { RoomType } from "@/lib/api/types";

import roomSuite from "@/assets/room-suite.jpg";
import roomDeluxe from "@/assets/room-deluxe.jpg";
import roomPresidential from "@/assets/room-presidential.jpg";

interface RoomsSearch {
  checkIn?: string;
  checkOut?: string;
}

export const Route = createFileRoute("/$tenantSlug/guest/rooms")({
  head: () => ({
    meta: [
      { title: "Rooms & Suites — Hospitality Core" },
      {
        name: "description",
        content: "Real-time availability, booked directly with the property.",
      },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): RoomsSearch => ({
    checkIn: typeof search.checkIn === "string" ? search.checkIn : "",
    checkOut: typeof search.checkOut === "string" ? search.checkOut : "",
  }),
  component: RoomsPage,
});

// A rotating set of real photography for whichever room types the property
// actually has — this system doesn't have a real per-room-type photo
// gallery yet (see MediaAsset/CMS work), so these are placeholder imagery,
// not claims about a specific room's actual appearance.
const PLACEHOLDER_IMAGES = [roomDeluxe, roomSuite, roomPresidential];

function RoomsPage() {
  const { checkIn, checkOut } = Route.useSearch();
  const properties = useQuery({
    queryKey: ["public", "properties"],
    queryFn: listPublicProperties,
  });
  const [propertyId, setPropertyId] = useState<string | undefined>(undefined);
  const roomTypes = useQuery({
    queryKey: ["public", "room-types", propertyId],
    queryFn: () => listPublicRoomTypes(propertyId),
  });
  const showPropertyFilter = (properties.data ?? []).length > 1;
  const propertyName = (id: string) => properties.data?.find((p) => p.id === id)?.name;

  return (
    <SiteShell>
      <PageHero
        eyebrow="Accommodations"
        title="Rooms & Suites"
        intro="Real-time availability, booked directly with the property."
        image={roomSuite}
      />

      <div className="container-page -mt-16 relative z-10">
        <BookingWidget floating />
      </div>

      {showPropertyFilter && (
        <div className="container-page mt-16 flex flex-wrap gap-2">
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

      <section className="container-page py-32 space-y-24">
        {roomTypes.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : (roomTypes.data ?? []).length === 0 ? (
          <p className="text-center text-subtle">No room types published yet.</p>
        ) : (
          (roomTypes.data ?? []).map((r, i) => (
            <RoomTypeArticle
              key={r.id}
              roomType={r}
              propertyName={showPropertyFilter ? propertyName(r.propertyId) : undefined}
              flip={i % 2 === 1}
              fallbackImage={PLACEHOLDER_IMAGES[i % PLACEHOLDER_IMAGES.length]}
              checkIn={checkIn}
              checkOut={checkOut}
            />
          ))
        )}
      </section>
    </SiteShell>
  );
}

function RoomTypeArticle({
  roomType: r,
  propertyName,
  flip,
  fallbackImage,
  checkIn,
  checkOut,
}: {
  roomType: RoomType;
  propertyName?: string;
  flip: boolean;
  fallbackImage: string;
  checkIn?: string;
  checkOut?: string;
}) {
  const { tenantSlug } = Route.useParams();
  const reserveHref: string =
    checkIn && checkOut ? `/${tenantSlug}/guest/checkout` : `/${tenantSlug}/guest/book`;
  const photos = useQuery({
    queryKey: ["public-media", "ROOM", r.id],
    queryFn: () => listPublicMedia({ category: "ROOM", linkedToId: r.id }),
  });
  const image = photos.data?.[0] ? mediaUrl(photos.data[0]) : fallbackImage;

  return (
    <article
      className={`grid gap-12 lg:grid-cols-2 items-center ${flip ? "lg:[&>*:first-child]:order-2" : ""}`}
    >
      <div className="relative overflow-hidden aspect-[5/4]">
        <img src={image} alt={r.name} loading="lazy" className="h-full w-full object-cover" />
      </div>
      <div>
        {propertyName && <div className="eyebrow">{propertyName}</div>}
        <h2 className="display-md mt-4">{r.name}</h2>
        <div className="mt-8 flex flex-wrap items-center gap-6 border-y border-hairline py-6">
          <div>
            <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">
              From, per night
            </div>
            <div className="font-display text-3xl mt-1">{currency(r.basePrice)}</div>
          </div>
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-6">
          <Link
            to={reserveHref}
            search={
              checkIn && checkOut
                ? { roomTypeId: r.id, checkIn, checkOut }
                : { checkIn: "", checkOut: "" }
            }
            className="btn-primary"
          >
            Reserve
          </Link>
          <span className="text-subtle text-sm">
            {checkIn && checkOut ? "" : "Pick your dates above to reserve"}
          </span>
        </div>
      </div>
    </article>
  );
}
