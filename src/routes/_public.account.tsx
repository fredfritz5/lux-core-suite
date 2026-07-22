import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, LogOut, Receipt } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { useGuestLogout, useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { usePropertyName } from "@/hooks/use-property-name";
import { listMyReservations, getMyReservationFolio } from "@/lib/api/guest-portal";
import { currency, formatDate } from "@/lib/format";
import type { Reservation } from "@/lib/api/types";

export const Route = createFileRoute("/_public/account")({
  head: () => ({ meta: [{ title: "My Account" }, { name: "robots", content: "noindex" }] }),
  component: GuestDashboard,
});

function InvoiceDialog({ reservation, onClose }: { reservation: Reservation; onClose: () => void }) {
  const folio = useQuery({
    queryKey: ["guest", "folio", reservation.id],
    queryFn: () => getMyReservationFolio(reservation.id),
  });

  const allCharges = folio.data
    ? [folio.data.charges.room, ...folio.data.charges.kitchen, ...folio.data.charges.laundry, ...folio.data.charges.facilities]
    : [];

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Invoice — {reservation.room?.roomType?.name}</DialogTitle>
          <DialogDescription>
            {formatDate(reservation.checkIn)} → {formatDate(reservation.checkOut)}
          </DialogDescription>
        </DialogHeader>
        {folio.isLoading ? (
          <div className="grid h-24 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : folio.data ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              {allCharges.map((c) => (
                <div key={c.label} className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{c.label}</span>
                  <span className="tabular-nums">{currency(c.amount)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-border pt-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Total charges</span>
                <span className="tabular-nums">{currency(folio.data.totalCharges)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Paid</span>
                <span className="tabular-nums">{currency(folio.data.totalPaid)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between font-display text-lg">
                <span>Outstanding</span>
                <span className={folio.data.outstanding > 0 ? "text-destructive" : ""}>
                  {currency(folio.data.outstanding)}
                </span>
              </div>
            </div>
            {folio.data.unpricedLaundryCount > 0 && (
              <p className="text-[11px] text-muted-foreground">
                {folio.data.unpricedLaundryCount} laundry request(s) not yet priced — not included above.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Could not load this invoice.</p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function ReservationRow({ r, onViewInvoice }: { r: Reservation; onViewInvoice: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-border py-5 last:border-0">
      <div className="min-w-0">
        <div className="font-display text-lg">{r.room?.roomType?.name}</div>
        <div className="mt-1 text-sm text-muted-foreground">
          {formatDate(r.checkIn)} → {formatDate(r.checkOut)} · Room {r.room?.label}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-4">
        <span className="eyebrow !text-[10px]">{r.status.replace(/_/g, " ")}</span>
        <button
          onClick={onViewInvoice}
          className="flex items-center gap-1.5 text-sm tracking-[0.14em] uppercase font-medium link-underline"
        >
          <Receipt className="h-3.5 w-3.5" /> Invoice
        </button>
      </div>
    </div>
  );
}

function GuestDashboard() {
  const propertyName = usePropertyName();
  const { guest, isLoading, isReady } = useRequireGuestAuth();
  const logout = useGuestLogout();
  const [invoiceFor, setInvoiceFor] = useState<Reservation | null>(null);

  const reservations = useQuery({
    queryKey: ["guest", "reservations"],
    queryFn: listMyReservations,
    enabled: isReady,
  });

  if (isLoading || !isReady) {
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

  const all = reservations.data ?? [];
  const upcoming = all.filter((r) => ["CONFIRMED", "CHECKING_IN", "CHECKED_IN"].includes(r.status));
  const past = all.filter((r) => !["CONFIRMED", "CHECKING_IN", "CHECKED_IN"].includes(r.status));

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <div className="container-luxe pt-32 pb-24">
      <div className="flex items-end justify-between flex-wrap gap-6">
        <div>
          <div className="eyebrow">Welcome back</div>
          <h1 className="display-2 mt-3">Hello, {guest!.name.split(" ")[0]}.</h1>
        </div>
        <button
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
          className="flex items-center gap-2 border border-border px-5 py-3 text-sm tracking-[0.14em] uppercase font-medium hover:border-primary hover:text-primary transition"
        >
          <LogOut className="h-4 w-4" /> Log out
        </button>
      </div>

      {reservations.isLoading ? (
        <div className="grid h-40 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="mt-14 grid gap-8 lg:grid-cols-2">
          <div>
            <div className="eyebrow">Upcoming</div>
            <div className="mt-4 bg-card border border-border px-6">
              {upcoming.length === 0 ? (
                <p className="py-8 text-sm text-muted-foreground">No upcoming stays.</p>
              ) : (
                upcoming.map((r) => (
                  <ReservationRow key={r.id} r={r} onViewInvoice={() => setInvoiceFor(r)} />
                ))
              )}
            </div>
          </div>
          <div>
            <div className="eyebrow">Past Stays</div>
            <div className="mt-4 bg-card border border-border px-6">
              {past.length === 0 ? (
                <p className="py-8 text-sm text-muted-foreground">No past stays yet.</p>
              ) : (
                past.map((r) => <ReservationRow key={r.id} r={r} onViewInvoice={() => setInvoiceFor(r)} />)
              )}
            </div>
          </div>
        </div>
      )}

      {/* Honest about what's genuinely built vs. not — no fabricated loyalty
          tier or concierge chat here until those actually exist. */}
      <div className="mt-8 bg-card border border-border p-6 text-sm text-muted-foreground">
        Loyalty rewards and in-app messaging with the property aren't available yet — they're on the
        roadmap.
      </div>

      {invoiceFor && <InvoiceDialog reservation={invoiceFor} onClose={() => setInvoiceFor(null)} />}
      </div>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}
