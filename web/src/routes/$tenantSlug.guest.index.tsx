import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowRight, Loader2 } from "lucide-react";

import heroLobby from "@/assets/hero-lobby.jpg";
import roomSuite from "@/assets/room-suite.jpg";
import roomDeluxe from "@/assets/room-deluxe.jpg";
import roomPresidential from "@/assets/room-presidential.jpg";
import dining from "@/assets/dining.jpg";
import spa from "@/assets/spa.jpg";
import pool from "@/assets/facility-pool.jpg";
import wedding from "@/assets/experience-wedding.jpg";

import { SiteShell } from "@/components/site/SiteShell";
import { BookingWidget } from "@/components/site/BookingWidget";
import { SectionHeading } from "@/components/site/SectionHeading";
import {
  getPublicHero,
  listPublicFacilities,
  listPublicMedia,
  listPublicProperties,
  listPublicRoomTypes,
  mediaUrl,
  sendContactMessage,
} from "@/lib/api/public";
import { currency } from "@/lib/format";
import type { Facility, FacilityType, RoomType } from "@/lib/api/types";

export const Route = createFileRoute("/$tenantSlug/guest/")({
  head: () => ({
    meta: [
      { title: "Razzo Stay | Book Direct" },
      { name: "description", content: "Real-time availability, direct booking, and considered service." },
      { property: "og:title", content: "Razzo Stay | Book Direct" },
      { property: "og:description", content: "One platform for reservations, dining, spa, and experiences." },
    ],
  }),
  component: HomePage,
});

function HomePage() {
  return (
    <SiteShell transparentHeader>
      <Hero />
      <BookingBar />
      <Intro />
      <FeaturedRooms />
      <Facilities />
      <Newsletter />
    </SiteShell>
  );
}

/* ---------------------------------- HERO ---------------------------------- */

function Hero() {
  const { tenantSlug } = Route.useParams();
  const bookHref: string = `/${tenantSlug}/guest/book`;
  const roomsHref: string = `/${tenantSlug}/guest/rooms`;
  const properties = useQuery({ queryKey: ["public", "properties"], queryFn: listPublicProperties });
  const propertyName = properties.data?.[0]?.name ?? "Razzo Stay";
  const hero = useQuery({ queryKey: ["public-cms", "hero"], queryFn: getPublicHero });
  const heroPhotos = useQuery({ queryKey: ["public-media", "HERO"], queryFn: () => listPublicMedia({ category: "HERO" }) });
  const heroImage = heroPhotos.data?.[0] ? mediaUrl(heroPhotos.data[0]) : heroLobby;

  return (
    <section className="relative h-[100svh] min-h-[720px] w-full overflow-hidden">
      {hero.data?.videoUrl ? (
        <video
          src={hero.data.videoUrl}
          autoPlay
          muted
          loop
          playsInline
          className="absolute inset-0 h-full w-full object-cover"
        />
      ) : (
        <img src={heroImage} alt="" className="absolute inset-0 h-full w-full object-cover ken-burns" fetchPriority="high" />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-[#0E2A22]/55 via-[#0E2A22]/30 to-[#0E2A22]/85" />
      <div className="relative z-10 h-full container-page flex flex-col justify-end pb-40">
        <div className="max-w-3xl reveal">
          <div className="eyebrow !text-[#E2C182]">{propertyName}</div>
          <div className="mt-4 rule-brass w-20" />
          <h1 className="mt-6 display-xl text-white">
            {hero.data?.headline ?? (
              <>Where every stay <em className="italic font-light">unfolds</em> like a private ritual.</>
            )}
          </h1>
          <p className="mt-8 max-w-xl text-white/85 text-lg leading-relaxed">
            {hero.data?.subheadline ??
              "Reserve directly with the property: real-time availability, instant confirmation, and settlement via M-Pesa, with no third-party booking fees."}
          </p>
          <div className="mt-10 flex flex-wrap gap-4">
            <Link to={bookHref} className="btn-primary">Reserve a stay</Link>
            <Link to={roomsHref} className="btn-inverse">Explore rooms <ArrowRight className="h-4 w-4" /></Link>
          </div>
        </div>
      </div>
      <div className="absolute bottom-8 right-8 z-10 hidden md:flex items-center gap-3 text-white/80 text-xs tracking-[0.2em] uppercase">
        <span className="h-px w-12 bg-white/50" /> Scroll
      </div>
    </section>
  );
}

/* ------------------------------ BOOKING BAR ------------------------------- */

function BookingBar() {
  return (
    <div className="relative z-20 -mt-24 container-page">
      <BookingWidget floating />
    </div>
  );
}

/* --------------------------------- INTRO ---------------------------------- */

function Intro() {
  const { tenantSlug } = Route.useParams();
  const experiencesHref: string = `/${tenantSlug}/guest/experiences`;
  return (
    <section className="container-page py-32">
      <div className="grid gap-16 lg:grid-cols-[1fr_1.4fr] items-end">
        <div>
          <div className="eyebrow">The House</div>
          <h2 className="display-lg mt-4">
            A quiet address for those who notice the details.
          </h2>
        </div>
        <div className="text-subtle text-lg leading-relaxed">
          <p>
            Razzo Stay is a direct-booking platform: real-time availability, no third-party
            commission, and a team that actually runs the property, not a marketplace listing.
          </p>
          <Link to={experiencesHref} className="mt-8 inline-flex items-center gap-3 text-primary text-sm tracking-[0.14em] uppercase link-underline">
            What's on the property <ArrowUpRight />
          </Link>
        </div>
      </div>
    </section>
  );
}
function ArrowUpRight() {
  return <ArrowRight className="h-4 w-4" />;
}

/* ----------------------------- FEATURED ROOMS ----------------------------- */

// A rotating set of real photography for whichever room types the property
// actually has — no per-room-type photo gallery exists yet (see the CMS/
// media work), so this is placeholder imagery, not a claim about a
// specific room's real appearance.
const ROOM_IMAGES = [roomDeluxe, roomSuite, roomPresidential];

function FeaturedRooms() {
  const { tenantSlug } = Route.useParams();
  const roomsHref: string = `/${tenantSlug}/guest/rooms`;
  const roomTypes = useQuery({ queryKey: ["public", "room-types"], queryFn: () => listPublicRoomTypes() });
  const rooms = (roomTypes.data ?? []).slice(0, 3);

  return (
    <section className="bg-stone">
      <div className="container-page py-32">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <SectionHeading eyebrow="Rooms & Suites" title="Rest, unhurried." />
          <Link to={roomsHref} className="text-primary text-sm tracking-[0.14em] uppercase link-underline inline-flex items-center gap-2">
            All accommodations <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        {roomTypes.isLoading ? (
          <div className="mt-16 grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : rooms.length === 0 ? (
          <p className="mt-16 text-subtle">No room types published yet.</p>
        ) : (
          <div className="mt-16 grid gap-10 md:grid-cols-3">
            {rooms.map((r, i) => (
              <FeaturedRoomCard
                key={r.id}
                room={r}
                roomsHref={roomsHref}
                eager={i === 0}
                fallbackImage={ROOM_IMAGES[i % ROOM_IMAGES.length]}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// Real per-room-type photo when one's been uploaded (same source
// guest.rooms.tsx reads from — a room type's own photos, managed from
// the dashboard's Rooms page), falling back to the rotating placeholder
// only when nothing's actually been uploaded yet for this room type.
function FeaturedRoomCard({
  room,
  roomsHref,
  eager,
  fallbackImage,
}: {
  room: RoomType;
  roomsHref: string;
  eager: boolean;
  fallbackImage: string;
}) {
  const photos = useQuery({
    queryKey: ["public-media", "ROOM", room.id],
    queryFn: () => listPublicMedia({ category: "ROOM", linkedToId: room.id }),
  });
  const image = photos.data?.[0] ? mediaUrl(photos.data[0]) : fallbackImage;

  return (
    <article className="group">
      <div className="relative overflow-hidden aspect-[4/5] bg-card">
        <img
          src={image}
          alt={room.name}
          loading={eager ? "eager" : "lazy"}
          width={1400}
          height={1000}
          className="h-full w-full object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-105"
        />
      </div>
      <div className="mt-6 flex items-baseline justify-between gap-4">
        <h3 className="font-display text-2xl">{room.name}</h3>
        <div className="text-subtle text-sm">
          <span className="text-[11px] tracking-[0.2em] uppercase mr-1">From</span>
          <span className="text-foreground font-medium">{currency(room.basePrice)}</span>
        </div>
      </div>
      <Link to={roomsHref} className="mt-5 inline-flex items-center gap-2 text-sm tracking-[0.14em] uppercase text-foreground link-underline">
        View room <ArrowRight className="h-4 w-4" />
      </Link>
    </article>
  );
}

/* -------------------------------- FACILITIES ------------------------------ */

const FACILITY_IMAGES: Record<FacilityType, string> = {
  POOL: pool,
  SPA: spa,
  RESTAURANT_TABLE: dining,
  EVENT_SPACE: wedding,
  CONFERENCE_ROOM: heroLobby,
  GYM: heroLobby,
  OTHER: heroLobby,
};

const FACILITY_LABELS: Record<FacilityType, string> = {
  EVENT_SPACE: "Event space",
  CONFERENCE_ROOM: "Conference room",
  POOL: "Pool",
  GYM: "Gym",
  SPA: "Spa",
  RESTAURANT_TABLE: "Dining",
  OTHER: "Facility",
};

function Facilities() {
  const { tenantSlug } = Route.useParams();
  const facilitiesHref: string = `/${tenantSlug}/guest/facilities`;
  const facilities = useQuery({ queryKey: ["public", "facilities"], queryFn: () => listPublicFacilities() });
  const items = facilities.data ?? [];

  if (!facilities.isLoading && items.length === 0) return null;

  return (
    <section className="container-page py-32">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <SectionHeading eyebrow="Facilities" title="Every amenity, quietly considered." />
        <Link to={facilitiesHref} className="text-primary text-sm tracking-[0.14em] uppercase link-underline inline-flex items-center gap-2">
          All facilities <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
      {facilities.isLoading ? (
        <div className="mt-16 grid h-40 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-16 grid gap-8 md:grid-cols-3">
          {items.slice(0, 3).map((f: Facility) => (
            <div key={f.id} className="bg-card border border-hairline hover:shadow-[var(--shadow-lift)] transition-shadow duration-500">
              <div className="relative aspect-[4/3] overflow-hidden">
                <img src={FACILITY_IMAGES[f.type]} alt={f.name} loading="lazy" className="h-full w-full object-cover" />
              </div>
              <div className="p-8">
                <div className="eyebrow">{FACILITY_LABELS[f.type]}</div>
                <h3 className="font-display text-2xl mt-2">{f.name}</h3>
                {f.description && <p className="mt-3 text-subtle">{f.description}</p>}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/* ------------------------------- NEWSLETTER ------------------------------- */

function Newsletter() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);

  const subscribe = useMutation({
    mutationFn: () => sendContactMessage({ name: "Newsletter signup", email, message: "Newsletter signup request." }),
    onSuccess: () => {
      setSent(true);
      toast.success("You're on the list.");
    },
    onError: () => toast.error("Could not sign you up. Please try again."),
  });

  return (
    <section className="container-page py-32">
      <div className="grid gap-12 lg:grid-cols-2 items-center">
        <div>
          <div className="eyebrow">The Journal</div>
          <h2 className="display-lg mt-4">Letters from the house.</h2>
          <p className="mt-5 text-subtle text-lg max-w-lg">Occasional dispatches on new seasons and offers, sent directly by the property.</p>
        </div>
        {sent ? (
          <p className="text-primary font-display text-xl">Thank you. You're subscribed.</p>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              subscribe.mutate();
            }}
            className="flex flex-col sm:flex-row gap-4 border-b border-foreground pb-4"
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="your@address.com"
              className="flex-1 bg-transparent outline-none font-display text-2xl placeholder:text-subtle py-2"
            />
            <button type="submit" disabled={subscribe.isPending} className="btn-primary disabled:opacity-50">
              {subscribe.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Subscribe
            </button>
          </form>
        )}
      </div>
    </section>
  );
}
