import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Loader2 } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { usePropertyName } from "@/hooks/use-property-name";
import { checkAvailability, listPublicRoomTypes } from "@/lib/api/public";
import { currency } from "@/lib/format";

interface RoomSearch {
  checkIn: string;
  checkOut: string;
}

export const Route = createFileRoute("/_public/rooms/$id")({
  validateSearch: (search: Record<string, unknown>): RoomSearch => ({
    checkIn: typeof search.checkIn === "string" ? search.checkIn : "",
    checkOut: typeof search.checkOut === "string" ? search.checkOut : "",
  }),
  component: RoomDetail,
});

function nights(checkIn: string, checkOut: string) {
  if (!checkIn || !checkOut) return 0;
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(0, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function RoomDetail() {
  const propertyName = usePropertyName();
  const { id } = Route.useParams();
  const { checkIn, checkOut } = Route.useSearch();

  const roomTypes = useQuery({ queryKey: ["public", "room-types"], queryFn: listPublicRoomTypes });
  const room = roomTypes.data?.find((r) => r.id === id);
  const n = nights(checkIn, checkOut);

  const availability = useQuery({
    queryKey: ["public", "availability", id, checkIn, checkOut],
    queryFn: () => checkAvailability({ roomTypeId: id, checkIn, checkOut }),
    enabled: Boolean(room && checkIn && checkOut && n > 0),
  });

  if (roomTypes.isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <SiteHeader propertyName={propertyName} />
        <div className="grid h-96 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
        <SiteFooter propertyName={propertyName} />
      </div>
    );
  }

  if (!room) {
    return (
      <div className="min-h-screen bg-background">
        <SiteHeader propertyName={propertyName} />
        <div className="container-luxe py-32 text-center">
          <h1 className="display-2">Room not found</h1>
          <Link to="/rooms" search={{ checkIn: "", checkOut: "" }} className="mt-6 inline-block text-primary link-underline">
            Back to rooms →
          </Link>
        </div>
        <SiteFooter propertyName={propertyName} />
      </div>
    );
  }

  const basePrice = Number(room.basePrice);
  const total = basePrice * n;
  const isAvailable = availability.data?.available ?? false;

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <div className="container-luxe pt-32 pb-24">
        <Link
          to="/rooms"
          search={{ checkIn, checkOut }}
          className="inline-flex items-center gap-1 text-xs uppercase tracking-widest text-muted-foreground hover:text-foreground"
        >
          <ChevronLeft className="h-3 w-3" /> All rooms
        </Link>

        <div className="mt-8 grid gap-10 lg:grid-cols-[1.4fr_1fr]">
          <div>
            <div className="eyebrow text-primary/70">Room type</div>
            <h1 className="display-1 mt-3">{room.name}</h1>
            <p className="mt-6 max-w-2xl text-lg leading-relaxed text-muted-foreground">
              {currency(basePrice)} per night. Select your dates to see live availability.
            </p>
          </div>

          {/* Sticky booking card */}
          <aside className="lg:sticky lg:top-28 lg:self-start">
            <div className="glass-card shadow-luxe p-6">
              <div className="flex items-baseline justify-between">
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-muted-foreground">From</div>
                  <div className="mt-1 font-display text-3xl text-foreground">
                    {currency(basePrice)}
                    <span className="text-sm text-muted-foreground"> / night</span>
                  </div>
                </div>
                {checkIn && checkOut && n > 0 && (
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 " +
                      (availability.isLoading
                        ? "bg-muted text-muted-foreground ring-border"
                        : isAvailable
                          ? "bg-primary/10 text-primary ring-primary/30"
                          : "bg-destructive/15 text-destructive ring-destructive/30")
                    }
                  >
                    {availability.isLoading ? "Checking…" : isAvailable ? "Available" : "Fully booked"}
                  </span>
                )}
              </div>

              <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden bg-border">
                <FieldSmall label="Check-in" value={checkIn || "—"} />
                <FieldSmall label="Check-out" value={checkOut || "—"} />
                <FieldSmall label="Nights" value={n > 0 ? String(n) : "—"} />
                <FieldSmall label="Total" value={n > 0 ? currency(total) : "—"} />
              </div>

              {n > 0 && (
                <div className="mt-6 space-y-2 text-sm">
                  <Row label={`${currency(basePrice)} × ${n} nights`} value={currency(total)} />
                  <div className="my-3 h-px bg-border" />
                  <Row
                    label={<span className="font-medium">Total</span>}
                    value={<span className="font-display text-lg text-foreground">{currency(total)}</span>}
                  />
                </div>
              )}

              {!checkIn || !checkOut || n <= 0 ? (
                <p className="mt-6 text-center text-xs text-muted-foreground">
                  Pick check-in and check-out dates on the previous page to reserve.
                </p>
              ) : isAvailable ? (
                <Link to="/checkout" search={{ roomTypeId: room.id, checkIn, checkOut }} className="mt-6 block">
                  <button className="btn-luxe w-full">Reserve now</button>
                </Link>
              ) : (
                <button className="btn-luxe mt-6 w-full opacity-50 cursor-not-allowed" disabled>
                  Fully booked for these dates
                </button>
              )}
            </div>
          </aside>
        </div>
      </div>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}

function FieldSmall({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-card p-3">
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
