import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Bell,
  CalendarDays,
  CalendarRange,
  Car,
  Coffee,
  ConciergeBell,
  CreditCard,
  DoorOpen,
  Dumbbell,
  Loader2,
  LogOut,
  LifeBuoy,
  Martini,
  Shirt,
  Sparkles,
  Truck,
  Waves,
  User,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import roomSuite from "@/assets/room-suite.jpg";
import { useGuestLogout, useRequireGuestAuth } from "@/hooks/use-guest-auth";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  cancelMyReservation,
  checkOutMyReservation,
  getMyGuestBusinessUnits,
  getMyReservationFolio,
  listMyNotifications,
  listMyReservations,
  listMyTransferBookings,
  markNotificationRead,
  payMyReservationWithMpesa,
} from "@/lib/api/guest-portal";
import { flattenFolioCharges } from "@/lib/api/reservations";
import { ApiError, getPreviewTenantSlug } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";
import { guestJourneyStage, STAGE_COPY } from "@/lib/guestStage";
import type { Reservation, ReservationStatus } from "@/lib/api/types";

// Mirrors the backend's getGuestPortalAccessLevel (reservations/../guestAuth/
// guestPortalAccess.ts) — kept in sync by hand since this is a client-side
// display concern, not something worth a round trip just to show a badge.
type PortalAccessLevel = "LIMITED" | "FULL" | "READONLY";

function accessLevelFor(status: ReservationStatus): PortalAccessLevel {
  if (status === "CHECKED_IN") return "FULL";
  if (status === "CONFIRMED" || status === "CHECKING_IN") return "LIMITED";
  return "READONLY";
}

function overallAccessLevel(reservations: Reservation[]): PortalAccessLevel {
  if (reservations.length === 0) return "READONLY";
  const rank: Record<PortalAccessLevel, number> = { READONLY: 0, LIMITED: 1, FULL: 2 };
  return reservations
    .map((r) => accessLevelFor(r.status))
    .reduce((best, level) => (rank[level] > rank[best] ? level : best));
}

const ACCESS_LEVEL_LABEL: Record<PortalAccessLevel, string> = {
  FULL: "Full access — you're checked in",
  LIMITED: "Limited access — before check-in",
  READONLY: "Read-only — no active stay",
};

const PORTAL_ACCESS_RANK: Record<PortalAccessLevel, number> = { READONLY: 0, LIMITED: 1, FULL: 2 };

// Maps a Business Unit's customerPortal section icon (a plain string on
// the wire) to the real lucide-react component — same pattern as
// role-nav.tsx's ICON_MAP for the staff sidebar. Add an entry here whenever
// a Business Unit definition's customerPortal contribution references a new
// icon name (see e.g. restaurant.ts's "Dining" contribution).
const PORTAL_ICON_MAP: Record<string, React.ReactNode> = {
  DoorOpen: <DoorOpen className="h-3.5 w-3.5" />,
  UtensilsCrossed: <UtensilsCrossed className="h-3.5 w-3.5" />,
  CalendarRange: <CalendarRange className="h-3.5 w-3.5" />,
  Dumbbell: <Dumbbell className="h-3.5 w-3.5" />,
  Truck: <Truck className="h-3.5 w-3.5" />,
  Waves: <Waves className="h-3.5 w-3.5" />,
  Shirt: <Shirt className="h-3.5 w-3.5" />,
  Martini: <Martini className="h-3.5 w-3.5" />,
  Coffee: <Coffee className="h-3.5 w-3.5" />,
  Sparkles: <Sparkles className="h-3.5 w-3.5" />,
};

export const Route = createFileRoute("/account/")({
  head: () => ({
    meta: [
      { title: "Guest Portal — Razzo Stay" },
      { name: "description", content: "Your stay, at a glance." },
      { property: "og:title", content: "Guest Portal — Razzo Stay" },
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
  const navigate = useNavigate();
  // The tenant slug carried over from the guest's own booking site visit
  // (set by $tenantSlug.guest.tsx's beforeLoad) — /account itself isn't
  // path-scoped by tenant, so this is the one place that context survives.
  const bookAgainHref = `/${getPreviewTenantSlug() ?? ""}/guest/book`;

  const reservations = useQuery({
    queryKey: ["guest", "reservations"],
    queryFn: listMyReservations,
    enabled: isReady,
  });
  // Facilities-migration Phase 3 — this used to read generic Facility
  // bookings (type RESTAURANT_TABLE / OTHER) as a stand-in for restaurant
  // reservations and airport transfers. That was already stale: real
  // restaurant table reservations and transfer bookings now live on their
  // own Business Units (RestaurantTableReservation, TransferBooking), not
  // as Facility rows nobody actually creates through the real booking
  // flows anymore. Transfers have a real guest-facing list
  // (listMyTransferBookings); restaurant table reservations don't have a
  // guest self-service view yet (dining is read-only-menu only this
  // phase), so that tile is removed below rather than showing a count
  // that can never be anything but zero.
  const transferBookings = useQuery({
    queryKey: ["guest", "transfer-bookings"],
    queryFn: listMyTransferBookings,
    enabled: isReady,
  });
  const businessUnits = useQuery({
    queryKey: ["guest", "business-units"],
    queryFn: getMyGuestBusinessUnits,
    enabled: isReady,
  });
  const notifications = useQuery({
    queryKey: ["guest", "notifications"],
    queryFn: listMyNotifications,
    enabled: isReady,
  });

  const markRead = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["guest", "notifications"] }),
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
  const accessLevel = overallAccessLevel(all);
  const stage = guestJourneyStage(nextStay);
  const [billsOpen, setBillsOpen] = useState(false);

  const checkOutNow = useMutation({
    mutationFn: (id: string) => checkOutMyReservation(id),
    onSuccess: () => {
      toast.success("You're checked out — thank you for staying with us.");
      queryClient.invalidateQueries({ queryKey: ["guest", "reservations"] });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not check you out."),
  });

  // Business-Unit-contributed portal sections (e.g. Accommodation's "Your
  // Room") filtered by the same access-level bar staff dashboard nav uses
  // for granted resources — see role-nav.tsx's getNavForRole for the
  // staff-side equivalent of this same registry-driven-visibility idea.
  const unitPortalSections = (businessUnits.data ?? [])
    .flatMap((unit) => unit.customerPortal)
    .filter((section) => PORTAL_ACCESS_RANK[accessLevel] >= PORTAL_ACCESS_RANK[section.requiredAccessLevel]);

  const transferCount = (transferBookings.data ?? []).filter(
    (b) => b.status !== "CANCELLED" && b.status !== "COMPLETED" && b.status !== "PAID" && new Date(b.scheduledTime) >= new Date(),
  ).length;

  const notificationRows = notifications.data ?? [];
  const unreadCount = notificationRows.filter((n) => !n.readAt).length;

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
            <div className="eyebrow">{STAGE_COPY[stage].eyebrow}</div>
            <h1 className="display-lg mt-3">Good day, {guest!.name.split(" ")[0]}.</h1>
            <p className="mt-3 max-w-md text-subtle">{STAGE_COPY[stage].message}</p>
            <div className="mt-3 inline-flex items-center gap-1.5 border border-hairline bg-stone/40 px-2.5 py-1 text-[11px] uppercase tracking-widest text-subtle">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  accessLevel === "FULL" ? "bg-primary" : accessLevel === "LIMITED" ? "bg-amber-500" : "bg-subtle/50"
                }`}
              />
              {ACCESS_LEVEL_LABEL[accessLevel]}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="btn-ghost relative" aria-label="Notifications">
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-primary text-[9px] font-semibold text-white">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80">
                <DropdownMenuLabel>Notifications</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {notificationRows.length === 0 ? (
                  <p className="px-2 py-3 text-xs text-subtle">Nothing yet.</p>
                ) : (
                  notificationRows.slice(0, 10).map((n) => (
                    <DropdownMenuItem
                      key={n.id}
                      onSelect={() => {
                        if (!n.readAt) markRead.mutate(n.id);
                      }}
                      className={`flex-col items-start gap-0.5 whitespace-normal ${n.readAt ? "" : "bg-primary/5"}`}
                    >
                      <span className="text-sm font-medium">{n.title}</span>
                      <span className="text-xs text-subtle">{n.body}</span>
                      <span className="text-[10px] text-subtle">{formatDate(n.createdAt)}</span>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <button onClick={() => logout.mutate()} disabled={logout.isPending} className="btn-ghost">
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>

        {guest!.passwordIsTemporary && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border border-primary/30 bg-primary/5 px-5 py-3">
            <p className="text-sm">You're still using the temporary password we emailed you — worth changing it.</p>
            <Link to="/account/profile" className="btn-ghost text-xs shrink-0">Change password</Link>
          </div>
        )}

        <div className="mt-10 flex flex-wrap gap-3">
          {unitPortalSections.map((section) => (
            <Link key={section.to} to={section.to} className="btn-ghost text-xs">
              {PORTAL_ICON_MAP[section.icon] ?? null} {section.label}
            </Link>
          ))}
          {/* Phase D3 — Room Service is Kitchen/Restaurant data specifically,
              and Restaurant is a real, separately-installable Business Unit
              (it can be suspended/disabled independent of Accommodation), so
              this link now checks businessUnits.data the same way
              unitPortalSections above does — not just accessLevel — so a
              guest at a property where Restaurant isn't active never sees a
              link that would 400 when clicked. Housekeeping/Concierge stay
              gated on accessLevel alone: they're Accommodation-native
              guest-service categories (GuestServiceRequest), not separately
              installable Business Units with their own active/inactive
              state to check against.
              EPIC 1 gap-closure — the old static Laundry link (pointing at
              the now-retired ungated LaundryRequest system) is gone; Laundry
              is now a real Business Unit and appears via the dynamic
              unitPortalSections list above like Spa/Bar/Coffee Shop/etc.
              Facilities-migration Phase 3 — the static Facilities link
              (generic cross-Business-Unit Facility booking) is gone too:
              every Business Unit it used to cover booking for (Spa/Gym/
              Pool/Conference/Dining) now has its own real dedicated guest
              page, reached the same dynamic way as any other unit. */}
          {accessLevel === "FULL" && businessUnits.data?.some((u) => u.id === "restaurant") && (
            <Link to="/account/room-service" className="btn-ghost text-xs"><UtensilsCrossed className="h-3.5 w-3.5" /> Room Service</Link>
          )}
          {accessLevel === "FULL" && (
            <>
              <Link to="/account/housekeeping" className="btn-ghost text-xs"><Sparkles className="h-3.5 w-3.5" /> Housekeeping</Link>
              <Link to="/account/concierge" className="btn-ghost text-xs"><ConciergeBell className="h-3.5 w-3.5" /> Concierge</Link>
            </>
          )}
          <Link to="/account/support" className="btn-ghost text-xs"><LifeBuoy className="h-3.5 w-3.5" /> Support</Link>
        </div>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.5fr_1fr]">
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
                    {nextStay.status === "CHECKED_IN" ? (
                      <>
                        <button
                          onClick={() => checkOutNow.mutate(nextStay.id)}
                          disabled={checkOutNow.isPending}
                          className="btn-primary disabled:opacity-50"
                        >
                          {checkOutNow.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
                          Check out now
                        </button>
                        <button onClick={() => setBillsOpen(true)} className="btn-ghost">
                          View bill
                        </button>
                      </>
                    ) : (
                      <>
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
                      </>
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
              icon={<Car className="h-4 w-4" />}
              label="Airport transfer"
              value={transferCount > 0 ? `${transferCount} booked` : "None booked"}
            />
            <Tile
              icon={<CreditCard className="h-4 w-4" />}
              label="Bills"
              value={nextStay ? "View folio" : "No active stay"}
              onClick={nextStay ? () => setBillsOpen(true) : undefined}
            />
            <Tile icon={<CalendarDays className="h-4 w-4" />} label="Past stays" value={`${pastCount} stays`} />
            <Tile icon={<User className="h-4 w-4" />} label="Profile" value={guest!.name} onClick={() => navigate({ to: "/account/profile" })} />
          </div>
        </div>
      </div>

      {billsOpen && nextStay && <BillsDialog reservationId={nextStay.id} onClose={() => setBillsOpen(false)} />}
    </SiteShell>
  );
}

function Tile({
  icon,
  label,
  value,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      className={`text-left bg-card border border-hairline p-6 hover:shadow-[var(--shadow-soft)] transition ${onClick ? "cursor-pointer w-full" : ""}`}
    >
      <div className="flex items-center gap-3 text-primary">
        {icon}
        <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">{label}</span>
      </div>
      <div className="mt-3 font-display text-2xl text-foreground">{value}</div>
    </Tag>
  );
}

function BillsDialog({ reservationId, onClose }: { reservationId: string; onClose: () => void }) {
  const folio = useQuery({ queryKey: ["guest", "folio", reservationId], queryFn: () => getMyReservationFolio(reservationId) });

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={onClose}>
      <div
        className="w-full max-w-lg max-h-[85vh] overflow-y-auto bg-background border border-hairline"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-hairline p-6">
          <h2 className="font-display text-xl">Your bill</h2>
          <button onClick={onClose} className="text-subtle hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>
        {folio.isLoading ? (
          <div className="grid h-40 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          </div>
        ) : folio.data ? (
          <div className="p-6">
            <dl className="grid gap-3 text-sm">
              {flattenFolioCharges(folio.data.charges).map((c) => (
                <Row key={c.id} label={c.label} value={currency(c.amount)} />
              ))}
            </dl>
            {folio.data.unpricedLaundryCount > 0 && (
              <p className="mt-3 text-xs text-subtle">
                {folio.data.unpricedLaundryCount} laundry item{folio.data.unpricedLaundryCount === 1 ? "" : "s"} not yet priced by the property — not included above.
              </p>
            )}
            <div className="mt-6 border-t border-hairline pt-4 grid gap-2">
              <Row label="Total charges" value={currency(folio.data.totalCharges)} />
              <Row label="Paid" value={currency(folio.data.totalPaid)} />
              <Row label="Outstanding balance" value={currency(folio.data.outstanding)} bold />
            </div>
            {folio.data.outstanding > 0 && <PayNowForm reservationId={reservationId} outstanding={folio.data.outstanding} />}
          </div>
        ) : (
          <p className="p-6 text-sm text-subtle">Could not load your bill.</p>
        )}
      </div>
    </div>
  );
}

function PayNowForm({ reservationId, outstanding }: { reservationId: string; outstanding: number }) {
  const [phoneNumber, setPhoneNumber] = useState("");
  const [sent, setSent] = useState(false);

  const pay = useMutation({
    mutationFn: () => payMyReservationWithMpesa(reservationId, { phoneNumber, amount: outstanding }),
    onSuccess: () => setSent(true),
    onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not start the payment."),
  });

  if (sent) {
    return (
      <div className="mt-6 border-t border-hairline pt-4">
        <p className="text-sm">Check your phone — enter your M-Pesa PIN to complete the payment.</p>
      </div>
    );
  }

  return (
    <div className="mt-6 border-t border-hairline pt-4">
      <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">Pay now</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <input
          type="tel"
          value={phoneNumber}
          onChange={(e) => setPhoneNumber(e.target.value)}
          placeholder="2547XXXXXXXX"
          className="flex-1 min-w-[10rem] border border-hairline bg-background px-3 py-2 text-sm"
        />
        <button
          onClick={() => {
            if (!/^254\d{9}$/.test(phoneNumber)) {
              toast.error("Enter your number as 2547XXXXXXXX.");
              return;
            }
            pay.mutate();
          }}
          disabled={pay.isPending}
          className="btn-primary disabled:opacity-50"
        >
          {pay.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Pay {currency(outstanding)} with M-Pesa
        </button>
      </div>
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex items-center justify-between ${bold ? "font-semibold text-base" : "text-subtle"}`}>
      <span>{label}</span>
      <span className={bold ? "text-foreground" : ""}>{value}</span>
    </div>
  );
}
