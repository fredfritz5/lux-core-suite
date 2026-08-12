import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { BookingWidget } from "@/components/site/BookingWidget";
import { listPublicRoomTypes } from "@/lib/api/public";
import { currency } from "@/lib/format";

interface BookSearch {
  checkIn?: string;
  checkOut?: string;
}

export const Route = createFileRoute("/$tenantSlug/guest/book")({
  head: () => ({
    meta: [
      { title: "Reserve — Hospitality Core" },
      { name: "description", content: "Check availability and book your stay." },
      { property: "og:title", content: "Reserve — Hospitality Core" },
      { property: "og:description", content: "Reserve a room in a few quiet steps." },
    ],
  }),
  validateSearch: (search: Record<string, unknown>): BookSearch => ({
    checkIn: typeof search.checkIn === "string" ? search.checkIn : "",
    checkOut: typeof search.checkOut === "string" ? search.checkOut : "",
  }),
  component: BookPage,
});

const steps = ["Dates", "Room", "Guest details", "Payment", "Confirmation"];

function BookPage() {
  const { tenantSlug } = Route.useParams();
  const checkoutHref: string = `/${tenantSlug}/guest/checkout`;
  const roomsHref: string = `/${tenantSlug}/guest/rooms`;
  const search = Route.useSearch();
  const [checkIn] = useState(search.checkIn);
  const [checkOut] = useState(search.checkOut);
  const roomTypes = useQuery({
    queryKey: ["public", "room-types"],
    queryFn: () => listPublicRoomTypes(),
  });
  const dateSearch = useMemo(() => ({ checkIn, checkOut }), [checkIn, checkOut]);

  return (
    <SiteShell>
      <div className="pt-32 container-page pb-20">
        <div className="eyebrow">Reservation</div>
        <h1 className="display-lg mt-3">A few quiet steps.</h1>

        <ol className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-[13px] tracking-[0.14em] uppercase">
          {steps.map((s, i) => (
            <li
              key={s}
              className={`flex items-center gap-2 ${i === 1 ? "text-primary" : "text-subtle"}`}
            >
              {i <= 1 ? <CheckCircle2 className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
              {s}
            </li>
          ))}
        </ol>

        <div className="mt-10">
          <BookingWidget />
        </div>

        {roomTypes.isLoading ? (
          <div className="mt-16 grid h-40 place-items-center">
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          </div>
        ) : (roomTypes.data ?? []).length === 0 ? (
          <p className="mt-16 text-center text-subtle">No room types published yet.</p>
        ) : !checkIn || !checkOut ? (
          <p className="mt-16 text-center text-subtle">
            Pick your dates above to see availability.
          </p>
        ) : (
          <div className="mt-16 grid gap-6 lg:grid-cols-3">
            {(roomTypes.data ?? []).map((rt) => (
              <div key={rt.id} className="bg-card border border-hairline overflow-hidden group">
                <div className="p-8">
                  <h3 className="font-display text-2xl">{rt.name}</h3>
                  <div className="mt-6 flex items-end justify-between border-t border-hairline pt-6">
                    <div>
                      <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">From</div>
                      <div className="font-display text-2xl">
                        {currency(rt.basePrice)}
                        <span className="text-base text-subtle"> / night</span>
                      </div>
                    </div>
                    <Link
                      to={checkoutHref}
                      search={{ roomTypeId: rt.id, checkIn, checkOut }}
                      className="btn-primary"
                    >
                      Select
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-16 text-center">
          <Link
            to={roomsHref}
            search={dateSearch}
            className="text-primary text-sm tracking-[0.14em] uppercase link-underline"
          >
            View all rooms
          </Link>
        </div>
      </div>
    </SiteShell>
  );
}
