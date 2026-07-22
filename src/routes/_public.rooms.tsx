import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { useReveal } from "@/hooks/use-reveal";
import { usePropertyName } from "@/hooks/use-property-name";
import { listPublicRoomTypes } from "@/lib/api/public";
import { currency } from "@/lib/format";

interface RoomsSearch {
  checkIn: string;
  checkOut: string;
}

function defaultDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

export const Route = createFileRoute("/_public/rooms")({
  head: () => ({ meta: [{ title: "Rooms & Suites" }] }),
  validateSearch: (search: Record<string, unknown>): RoomsSearch => ({
    checkIn: typeof search.checkIn === "string" ? search.checkIn : "",
    checkOut: typeof search.checkOut === "string" ? search.checkOut : "",
  }),
  component: Rooms,
});

function Rooms() {
  const ref = useReveal<HTMLDivElement>();
  const propertyName = usePropertyName();
  const initialSearch = Route.useSearch();
  const roomTypes = useQuery({ queryKey: ["public", "room-types"], queryFn: listPublicRoomTypes });

  const [checkIn, setCheckIn] = useState(initialSearch.checkIn || defaultDate(1));
  const [checkOut, setCheckOut] = useState(initialSearch.checkOut || defaultDate(3));
  const search = useMemo(() => ({ checkIn, checkOut }), [checkIn, checkOut]);

  return (
    <div ref={ref} className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} transparent />
      <section className="container-luxe pt-40 pb-16">
        <div className="eyebrow">Accommodation</div>
        <h1 className="display-1 mt-4 max-w-2xl">Rooms & Suites</h1>
        <p className="mt-6 max-w-xl text-lg text-muted-foreground">
          Each room considered, each detail intentional. Rates reflect your selected dates.
        </p>

        <div className="mt-10 grid grid-cols-2 gap-px bg-border max-w-xl overflow-hidden">
          <label className="bg-card p-4">
            <span className="eyebrow !text-[10px]">Arrival</span>
            <input
              type="date"
              value={checkIn}
              onChange={(e) => setCheckIn(e.target.value)}
              className="mt-1 block w-full bg-transparent font-medium text-foreground focus:outline-none"
            />
          </label>
          <label className="bg-card p-4">
            <span className="eyebrow !text-[10px]">Departure</span>
            <input
              type="date"
              value={checkOut}
              onChange={(e) => setCheckOut(e.target.value)}
              className="mt-1 block w-full bg-transparent font-medium text-foreground focus:outline-none"
            />
          </label>
        </div>
      </section>

      <section className="container-luxe pb-28">
        {roomTypes.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (roomTypes.data ?? []).length === 0 ? (
          <p className="text-muted-foreground">No room types published yet.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            {(roomTypes.data ?? []).map((r, i) => (
              <Link
                key={r.id}
                to="/rooms/$id"
                params={{ id: r.id }}
                search={search}
                data-reveal
                style={{ transitionDelay: `${i * 70}ms` }}
                className="reveal group bg-card border border-border p-8 flex flex-col justify-between hover:border-primary/40 transition"
              >
                <div>
                  <div className="eyebrow text-primary/70">Suite</div>
                  <div className="mt-3 font-display text-2xl">{r.name}</div>
                </div>
                <div className="mt-10 flex items-end justify-between border-t border-border pt-6">
                  <div>
                    <div className="text-[10px] uppercase tracking-[0.2em] text-muted-foreground">From</div>
                    <div className="mt-1 font-display text-2xl">
                      {currency(r.basePrice)}
                      <span className="ml-1 text-sm font-normal text-muted-foreground">/ night</span>
                    </div>
                  </div>
                  <span className="text-sm tracking-[0.18em] uppercase font-medium link-underline">Reserve</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
