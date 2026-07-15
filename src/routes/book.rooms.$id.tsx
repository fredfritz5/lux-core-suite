import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Check, ChevronLeft, MapPin } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { roomTypes } from "@/lib/mock-data";

export const Route = createFileRoute("/book/rooms/$id")({
  loader: ({ params }) => {
    const room = roomTypes.find((r) => r.id === params.id);
    if (!room) throw notFound();
    return { room };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [
          { title: `${loaderData.room.name} — Lumière Collection` },
          { name: "description", content: loaderData.room.description },
          { property: "og:title", content: `${loaderData.room.name} — Lumière Collection` },
          { property: "og:description", content: loaderData.room.description },
        ]
      : [{ title: "Room not found" }, { name: "robots", content: "noindex" }],
  }),
  notFoundComponent: () => (
    <div className="mx-auto max-w-3xl px-6 py-32 text-center">
      <h1 className="font-display text-3xl">Room not found</h1>
      <Link to="/book" className="mt-6 inline-block text-gold">Back to stays →</Link>
    </div>
  ),
  component: RoomDetail,
});

function RoomDetail() {
  const { room } = Route.useLoaderData();
  return (
    <div className="mx-auto max-w-[1400px] px-6 py-12 md:px-10">
      <Link
        to="/book"
        className="inline-flex items-center gap-1 text-xs uppercase tracking-widest text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="h-3 w-3" /> All rooms
      </Link>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="overflow-hidden rounded-xl border border-white/5">
            <img
              src={room.image}
              alt={room.name}
              width={1600}
              height={1067}
              className="aspect-[3/2] w-full object-cover"
            />
          </div>
          <div className="mt-4 grid grid-cols-4 gap-3">
            {roomTypes.slice(0, 4).map((r) => (
              <div key={r.id} className="overflow-hidden rounded-md border border-white/5">
                <img
                  src={r.image}
                  alt={r.name}
                  width={400}
                  height={300}
                  loading="lazy"
                  className="aspect-[4/3] w-full object-cover opacity-60 transition-opacity hover:opacity-100"
                />
              </div>
            ))}
          </div>

          <div className="mt-10">
            <div className="text-eyebrow text-gold/80">Lumière Grand Paris · {room.subtitle}</div>
            <h1 className="mt-3 font-display text-4xl font-medium tracking-tight md:text-5xl">{room.name}</h1>
            <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground">{room.description}</p>

            <div className="mt-10 grid grid-cols-3 border-y border-white/5 py-6 text-center">
              <Stat label="Size" value={room.size} />
              <Stat label="Bed" value={room.beds} />
              <Stat label="Guests" value={`Up to ${room.capacity}`} />
            </div>

            <div className="mt-10">
              <div className="text-eyebrow">In the room</div>
              <ul className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">
                {room.amenities.map((a: string) => (
                  <li key={a} className="flex items-center gap-2 text-sm text-foreground/90">
                    <Check className="h-3.5 w-3.5 text-emerald" /> {a}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>

        {/* Sticky booking card */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <GlassPanel strong className="p-6">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">From</div>
                <div className="mt-1 font-display text-3xl font-medium tracking-tight text-foreground">
                  ${room.price}
                  <span className="text-sm text-muted-foreground"> / night</span>
                </div>
              </div>
              <span className="rounded-full bg-emerald-soft px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald ring-1 ring-emerald/30">
                Available
              </span>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-md bg-white/5">
              <FieldSmall label="Arrival" value="Fri, 12 Nov" />
              <FieldSmall label="Departure" value="Mon, 15 Nov" />
              <FieldSmall label="Guests" value="2 adults" />
              <FieldSmall label="Nights" value="3" />
            </div>

            <div className="mt-6 space-y-2 text-sm">
              <Row label={`$${room.price} × 3 nights`} value={`$${room.price * 3}`} />
              <Row label="Taxes & fees" value={`$${Math.round(room.price * 3 * 0.14)}`} />
              <div className="my-3 h-px bg-white/5" />
              <Row
                label={<span className="font-medium">Total</span>}
                value={
                  <span className="font-display text-lg text-foreground">
                    ${Math.round(room.price * 3 * 1.14)}
                  </span>
                }
              />
            </div>

            <Link to="/book/checkout" className="mt-6 block">
              <PrimaryButton variant="gold" className="w-full">
                Reserve now
              </PrimaryButton>
            </Link>
            <p className="mt-4 flex items-center justify-center gap-1 text-[10px] uppercase tracking-widest text-muted-foreground">
              <MapPin className="h-3 w-3" /> Best rate guaranteed · Free cancellation
            </p>
          </GlassPanel>
        </aside>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-eyebrow">{label}</div>
      <div className="mt-1 font-display text-lg text-foreground">{value}</div>
    </div>
  );
}
function FieldSmall({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-background/40 p-3">
      <div className="text-[9px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm text-foreground">{value}</div>
    </div>
  );
}
function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}
