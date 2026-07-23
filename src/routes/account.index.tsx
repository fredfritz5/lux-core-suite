import { useMemo } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarDays, Car, CreditCard, Loader2, LogOut, User, Utensils } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import roomSuite from "@/assets/room-suite.jpg";
import { useGuestLogout, useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { cancelMyReservation, listMyFacilityBookings, listMyReservations } from "@/lib/api/guest-portal";
import { ApiError, getPreviewTenantSlug } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";

export const Route = createFileRoute("/account/")({
  head: () => ({
    meta: [
      { title: "Guest Portal — Hospitality Core" },
      { name: "description", content: "Your stay, at a glance." },
      { property: "og:title", content: "Guest Portal — Hospitality Core" },
      { property: "og:description", content: "Manage your reservation." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: GuestPage,
});

function nights(checkIn: string, checkOut: string) {
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function GuestPage() {
  const { guest, isLoading, isReady } = useRequireGuestAuth();
  const logout = useGuestLogout();
  const queryClient = useQueryClient();
  // The tenant slug carried over from the guest's own booking site visit
  // (set by $tenantSlug.guest.tsx's beforeLoad) — /account itself isn't
  // path-scoped by tenant, so this is the one place that context survives.
  const bookAgainHref = `/${getPreviewTenantSlug() ?? ""}/guest/book`;

  const reservations = useQuery({
    queryKey: ["guest", "reservations"],
    queryFn: listMyReservations,
    enabled: isReady,
  });
  const facilityBookings = useQuery({
    queryKey: ["guest", "facility-bookings"],
    queryFn: listMyFacilityBookings,
    enabled: isReady,
  });

  const cancel = useMutation({
    mutationFn: (id: string) => cancelMyReservation(id),
    onSuccess: () => {
      toast.success("Reservation cancelled");
      queryClient.invalidateQueries({ queryKey: ["guest", "reservations"] });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not cancel this reservation."),
  });

  const all = reservations.data ?? [];
  const upcoming = useMemo(
    () => all.filter((r) => ["CONFIRMED", "CHECKING_IN", "CHECKED_IN"].includes(r.status)),
    [all],
  );
  const nextStay = upcoming[0];
  const pastCount = all.filter((r) => r.status === "CHECKED_OUT").length;

  const bookings = facilityBookings.data ?? [];
  const upcomingBookings = bookings.filter((b) => b.status === "CONFIRMED" && new Date(b.startsAt) >= new Date());
  const restaurantCount = upcomingBookings.filter((b) => b.facility?.type === "RESTAURANT_TABLE").length;
  const transferCount = upcomingBookings.filter((b) => b.facility?.type === "OTHER").length;

  if (isLoading || !isReady) {
    return (
      <SiteShell>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-baseline justify-between flex-wrap gap-6">
          <div>
            <div className="eyebrow">Welcome back</div>
            <h1 className="display-lg mt-3">Good day, {guest!.name.split(" ")[0]}.</h1>
          </div>
          <button onClick={() => logout.mutate()} disabled={logout.isPending} className="btn-ghost">
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>

        <div className="mt-12 grid gap-8 lg:grid-cols-[1.5fr_1fr]">
          {/* Upcoming stay card */}
          <div className="relative overflow-hidden bg-card border border-hairline">
            {reservations.isLoading ? (
              <div className="grid h-64 place-items-center">
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              </div>
            ) : nextStay ? (
              <div className="grid md:grid-cols-2">
                <div className="relative aspect-[4/3] md:aspect-auto">
                  <img src={roomSuite} alt="" className="absolute inset-0 h-full w-full object-cover" />
                </div>
                <div className="p-10">
                  <div className="eyebrow">Upcoming stay</div>
                  <h2 className="display-md mt-3">{nextStay.room?.roomType?.name}</h2>
                  <p className="mt-2 text-subtle">Reservation #{nextStay.id.slice(-8).toUpperCase()}</p>
                  <div className="mt-8 grid grid-cols-2 gap-6 border-y border-hairline py-6">
                    <div>
                      <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">Arrival</div>
                      <div className="font-display text-xl mt-1">{formatDate(nextStay.checkIn)}</div>
                    </div>
                    <div>
                      <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">Departure</div>
                      <div className="font-display text-xl mt-1">{formatDate(nextStay.checkOut)}</div>
                    </div>
                    <div>
                      <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">Status</div>
                      <div className="font-display text-xl mt-1">{nextStay.status.replace(/_/g, " ")}</div>
                    </div>
                    <div>
                      <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">Est. Total</div>
                      <div className="font-display text-xl mt-1">
                        {currency(
                          Number(nextStay.room?.roomType?.basePrice ?? 0) *
                            nights(nextStay.checkIn, nextStay.checkOut),
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="mt-6 flex flex-wrap gap-3">
                    <Link to={bookAgainHref} className="btn-primary">Book Another Stay</Link>
                    {nextStay.status === "CONFIRMED" && (
                      <button
                        onClick={() => cancel.mutate(nextStay.id)}
                        disabled={cancel.isPending}
                        className="btn-ghost disabled:opacity-50"
                      >
                        {cancel.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-10 text-center">
                <div className="eyebrow">No upcoming stay</div>
                <h2 className="display-md mt-3">Ready for your next visit?</h2>
                <Link to={bookAgainHref} className="btn-primary mt-6 inline-flex">Book a Stay</Link>
              </div>
            )}
          </div>

          <div className="grid gap-4">
            <Tile
              icon={<Utensils className="h-4 w-4" />}
              label="Restaurant reservations"
              value={restaurantCount > 0 ? `${restaurantCount} upcoming` : "None booked"}
            />
            <Tile
              icon={<Car className="h-4 w-4" />}
              label="Airport transfer"
              value={transferCount > 0 ? `${transferCount} booked` : "None booked"}
            />
            <Tile icon={<CreditCard className="h-4 w-4" />} label="Invoices" value={`${pastCount} available`} />
            <Tile icon={<CalendarDays className="h-4 w-4" />} label="Past stays" value={`${pastCount} stays`} />
            <Tile icon={<User className="h-4 w-4" />} label="Profile" value={guest!.name} />
          </div>
        </div>
      </div>
    </SiteShell>
  );
}

function Tile({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="text-left bg-card border border-hairline p-6 hover:shadow-[var(--shadow-soft)] transition">
      <div className="flex items-center gap-3 text-primary">
        {icon}
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">{label}</span>
      </div>
      <div className="mt-3 font-display text-2xl text-foreground">{value}</div>
    </div>
  );
}
