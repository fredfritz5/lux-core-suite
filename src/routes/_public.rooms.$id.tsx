import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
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
      <div className="grid h-96 place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!room) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-3xl">Room not found</h1>
        <Link to="/" className="mt-6 inline-block text-gold">
          Back to stays →
        </Link>
      </div>
    );
  }

  const basePrice = Number(room.basePrice);
  const total = basePrice * n;
  const isAvailable = availability.data?.available ?? false;

  return (
    <div className="mx-auto max-w-[1400px] px-6 py-12 md:px-10">
      <Link
        to="/"
        className="inline-flex items-center gap-1 text-xs uppercase tracking-widest text-muted-foreground hover:text-foreground"
      >
        <ChevronLeft className="h-3 w-3" /> All rooms
      </Link>

      <div className="mt-8 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <div className="text-eyebrow text-gold/80">Room type</div>
          <h1 className="mt-3 font-display text-4xl font-medium tracking-tight md:text-5xl">{room.name}</h1>
          <p className="mt-6 max-w-2xl text-base leading-relaxed text-muted-foreground">
            {currency(basePrice)} per night. Select your dates to see live availability.
          </p>
        </div>

        {/* Sticky booking card */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <GlassPanel strong className="p-6">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="text-[10px] uppercase tracking-widest text-muted-foreground">From</div>
                <div className="mt-1 font-display text-3xl font-medium tracking-tight text-foreground">
                  {currency(basePrice)}
                  <span className="text-sm text-muted-foreground"> / night</span>
                </div>
              </div>
              {checkIn && checkOut && n > 0 && (
                <span
                  className={
                    "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ring-1 " +
                    (availability.isLoading
                      ? "bg-white/5 text-muted-foreground ring-white/10"
                      : isAvailable
                        ? "bg-emerald-soft text-emerald ring-emerald/30"
                        : "bg-danger/15 text-danger ring-danger/30")
                  }
                >
                  {availability.isLoading ? "Checking…" : isAvailable ? "Available" : "Fully booked"}
                </span>
              )}
            </div>

            <div className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-md bg-white/5">
              <FieldSmall label="Check-in" value={checkIn || "—"} />
              <FieldSmall label="Check-out" value={checkOut || "—"} />
              <FieldSmall label="Nights" value={n > 0 ? String(n) : "—"} />
              <FieldSmall label="Total" value={n > 0 ? currency(total) : "—"} />
            </div>

            {n > 0 && (
              <div className="mt-6 space-y-2 text-sm">
                <Row label={`${currency(basePrice)} × ${n} nights`} value={currency(total)} />
                <div className="my-3 h-px bg-white/5" />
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
              <Link
                to="/checkout"
                search={{ roomTypeId: room.id, checkIn, checkOut }}
                className="mt-6 block"
              >
                <PrimaryButton variant="gold" className="w-full">
                  Reserve now
                </PrimaryButton>
              </Link>
            ) : (
              <PrimaryButton variant="gold" className="mt-6 w-full" disabled>
                Fully booked for these dates
              </PrimaryButton>
            )}
          </GlassPanel>
        </aside>
      </div>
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
