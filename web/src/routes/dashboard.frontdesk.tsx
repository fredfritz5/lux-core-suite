import { useEffect, useMemo, useState } from "react";
import { AgreedPriceFields, buildAgreedPrice, emptyAgreedPrice, type AgreedPriceDraft } from "@/components/accommodation/AgreedPriceFields";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarX2, CheckCircle2, DoorOpen as DoorOpenIcon, IdCard, Key, Loader2, Mail, Plus, Receipt, Search, Users as UsersIcon } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { AmendStayDialog } from "@/components/accommodation/AmendStayDialog";
import { GuestCredentialsDialog } from "@/components/ops/GuestCredentialsDialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCapabilities } from "@/hooks/use-capabilities";
import { canPerform } from "@/lib/capabilities/actions";
import { usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  activateGuestPortal,
  addReservationCharge,
  beginCheckIn,
  checkInReservation,
  checkOutReservation,
  completeRegistration,
  createReservation,
  deactivateGuestPortal,
  getReservationFolio,
  flattenFolioCharges,
  listReservations,
  searchReservations,
  type ActivateGuestPortalResult,
} from "@/lib/api/reservations";
import { payWithCash, payWithCard } from "@/lib/api/payments";
import { listProperties, listRooms } from "@/lib/api/tenants";
import { searchGuests } from "@/lib/api/guests";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { currency } from "@/lib/format";
import { useNavForRole } from "@/lib/role-nav";
import type { Guest, IdType, Reservation, Room, RoomStatus } from "@/lib/api/types";
import { DashboardSkeleton } from "@/components/shared/LoadingState";
import { ErrorState } from "@/components/shared/ErrorState";

export const Route = createFileRoute("/dashboard/frontdesk")({
  head: () => ({ meta: [
    { title: "Front Desk | Razzo Stay" },
    { name: "description", content: "Manage arrivals, departures, check-ins, guests, and room readiness." },
    { property: "og:title", content: "Front Desk | Razzo Stay" },
    { property: "og:description", content: "Manage arrivals, departures, check-ins, guests, and room readiness." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
    { name: "robots", content: "noindex" },
  ] }),
  component: () => <FrontDeskPage />,
});

const ID_TYPE_LABELS: Record<IdType, string> = {
  NATIONAL_ID: "National ID",
  PASSPORT: "Passport",
  DRIVING_LICENSE: "Driving license",
  OTHER: "Other",
};

const ROOM_TILE: Record<RoomStatus, string> = {
  OCCUPIED: "bg-primary text-primary-foreground",
  READY: "bg-success-bg text-success",
  DIRTY: "bg-warning-bg text-warning",
  CLEANING: "bg-warning-bg text-warning",
  INSPECTION: "bg-info-bg text-info",
  OUT_OF_SERVICE: "bg-error-bg text-error",
  OUT_OF_ORDER: "bg-error-bg text-error",
};

function FrontDeskPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const reservations = useQuery({
    queryKey: ["reservations", filterPropertyId],
    queryFn: () => listReservations(filterPropertyId),
    enabled: isReady,
  });
  const rooms = useQuery({
    queryKey: ["rooms", filterPropertyId],
    queryFn: () => listRooms(filterPropertyId),
    enabled: isReady,
  });

  // Check-in/check-out both change a room's status too, now synchronously
  // on the backend — invalidating rooms alongside reservations means the
  // room board actually reflects that on the very next render, not just
  // whenever something else happens to refetch it.
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["reservations"] });
    queryClient.invalidateQueries({ queryKey: ["rooms"] });
  };
  const onError = (error: unknown) => toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");
  const startCheckIn = useMutation({ mutationFn: beginCheckIn, onSuccess: invalidate, onError });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const today = new Date().toDateString();
  const now = new Date();
  const all = reservations.data ?? [];
  const allRooms = rooms.data ?? [];
  const arrivals = all.filter((r) => (r.status === "CONFIRMED" || r.status === "CHECKING_IN") && new Date(r.checkIn).toDateString() === today);
  // Due today OR still checked in past their checkout time — an overdue
  // departure is exactly the kind of thing front desk needs to see here,
  // not just as a separate stat-card count they could miss.
  const departures = all.filter(
    (r) => r.status === "CHECKED_IN" && (new Date(r.checkOut).toDateString() === today || new Date(r.checkOut) < now),
  );
  const inHouse = all.filter((r) => r.status === "CHECKED_IN");
  const lateCheckouts = all.filter((r) => r.status === "CHECKED_IN" && new Date(r.checkOut) < now);
  const roomsReady = allRooms.filter((r) => r.status === "READY").length;
  const roomsCleaning = allRooms.filter((r) => r.status === "CLEANING" || r.status === "INSPECTION").length;
  const busy = reservations.isLoading || rooms.isLoading;

  if (!user) return null;

  return (
    <OpsShell brand="Hospitality" role={`Front Desk · ${user.email}`} items={navItems} propertySwitcher breadcrumbs={[{ label: "Accommodation" }, { label: "Front desk" }]}>
      <PageHeader
        title="Front desk"
        subtitle="Check guests in, check them out, and take walk-ins. Everything the desk needs for today."
        actions={<NewReservationDialog onCreated={invalidate} />}
      />

      <div className="mt-6">
        <GuestSearch />
      </div>

      {busy ? (
        <div className="mt-6"><DashboardSkeleton /></div>
      ) : reservations.isError || rooms.isError ? (
        <div className="mt-6 rounded-lg border border-hairline bg-card"><ErrorState title="Unable to load front desk operations" onRetry={invalidate} /></div>
      ) : (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Arrivals" value={String(arrivals.length)} tone="primary" />
            <StatCard label="Departures" value={String(departures.length)} />
            <StatCard label="In-house" value={String(inHouse.length)} />
            <StatCard label="Rooms ready" value={String(roomsReady)} />
            <StatCard label="Cleaning / inspection" value={String(roomsCleaning)} />
            <StatCard label="Late check-outs" value={String(lateCheckouts.length)} tone={lateCheckouts.length > 0 ? "dark" : "default"} />
          </div>

          <div className="mt-5 grid gap-5 xl:grid-cols-3">
            <Panel title={`Arrivals · ${arrivals.length}`}>
              {arrivals.length === 0 ? (
                <EmptyState icon={IdCard} title="No arrivals expected today" />
              ) : (
                <ul className="divide-y divide-hairline">
                  {arrivals.map((r) => {
                    const room = allRooms.find((rm) => rm.id === r.roomId);
                    return (
                      <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                          <div className="mt-0.5 text-[11px] text-subtle">
                            {r.room?.roomType?.name} · Room {r.room?.label}
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {r.status === "CHECKING_IN" && <Badge tone="amber">Checking in…</Badge>}
                            {r.registrationCompletedAt ? (
                              <Badge tone="primary"><IdCard className="mr-1 h-3 w-3 inline" />Registered</Badge>
                            ) : (
                              <Badge tone="amber">Not registered</Badge>
                            )}
                            {room && (room.status === "READY" ? <Badge tone="primary">Room ready</Badge> : <Badge tone="amber">Room {room.status.toLowerCase().replace(/_/g, " ")}</Badge>)}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          {r.status === "CONFIRMED" && (
                            <button onClick={() => startCheckIn.mutate(r.id)} disabled={startCheckIn.isPending} className="btn-ghost text-xs">
                              Start check-in
                            </button>
                          )}
                          <AmendStayDialog reservation={r} onDone={invalidate} />
                          <CheckInDialog reservation={r} onDone={invalidate} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel title={`Departures · ${departures.length}`}>
              {departures.length === 0 ? (
                <EmptyState icon={CalendarX2} title="No departures expected today" />
              ) : (
                <ul className="divide-y divide-hairline">
                  {departures.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                          {new Date(r.checkOut) < now && (
                            <span className="shrink-0 rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-destructive">
                              Overdue
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-subtle">
                          {r.room?.roomType?.name} · Room {r.room?.label}
                          {r.keyLabel ? ` · ${r.keyLabel}` : ""}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-2"><AmendStayDialog reservation={r} onDone={invalidate} /><CheckoutDialog reservation={r} onDone={invalidate} /></div>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title={`In-house · ${inHouse.length}`}>
              {inHouse.length === 0 ? (
                <EmptyState icon={UsersIcon} title="No guests currently in-house" />
              ) : (
                <ul className="max-h-[420px] divide-y divide-hairline overflow-y-auto">
                  {inHouse.map((r) => (
                    <li key={r.id} className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                          <div className="mt-0.5 text-[11px] text-subtle">
                            {r.room?.roomType?.name} · Room {r.room?.label}
                            {r.keyLabel ? ` · ${r.keyLabel}` : ""}
                          </div>
                        </div>
                        {new Date(r.checkOut) < now && <Badge tone="danger"><Receipt className="mr-1 h-3 w-3 inline" />Overdue</Badge>}
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <ActivatePortalButton reservation={r} onDone={invalidate} />
                        <AmendStayDialog reservation={r} onDone={invalidate} />
                        {/* A guest can leave on any day, not only on the booked departure date; the Departures list is just "due today". */}
                        <CheckoutDialog reservation={r} onDone={invalidate} />
                      </div>
                      {new Date(r.checkOut).toDateString() !== today && new Date(r.checkOut) > now && (
                        <p className="mt-1.5 text-[11px] text-subtle" data-testid="early-note">
                          Booked until {new Date(r.checkOut).toLocaleDateString()}. Checking out now bills the booked nights; to bill fewer nights, use Change dates first.
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="mt-6">
            <Panel title="Room board">
              {allRooms.length === 0 ? (
                <EmptyState icon={DoorOpenIcon} title="No rooms set up yet" description="Add rooms under Branch → Facilities to see the room board here." />
              ) : (
                <div className="grid grid-cols-4 gap-2 p-5 sm:grid-cols-6 md:grid-cols-8 xl:grid-cols-10">
                  {[...allRooms].sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: "base" })).map((r: Room) => {
                    const occupant = inHouse.find((res) => res.roomId === r.id);
                    return (
                      <div
                        key={r.id}
                        title={`${r.label} · ${r.status}${occupant ? ` · ${occupant.guest?.name}` : ""}`}
                        className={`aspect-square grid min-h-12 place-items-center overflow-hidden rounded-md px-1 text-xs font-semibold ring-1 ring-inset ring-current/10 ${ROOM_TILE[r.status]}`}
                      >
                        <span className="truncate">{r.label}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </OpsShell>
  );
}

function Badge({ tone, children }: { tone: "primary" | "amber" | "danger"; children: React.ReactNode }) {
  const cls =
    tone === "primary" ? "bg-success-bg text-success" : tone === "danger" ? "bg-error-bg text-error" : "bg-warning-bg text-warning";
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wide font-medium ${cls}`}>
      {children}
    </span>
  );
}

// Front desk's one action to actually turn a booking into portal access —
// never creates a second account for a returning guest (see
// guestPortalActivationService.ts on the backend); safe to click again
// later for the same guest (whether that's a genuine first activation or
// a reactivation after Deactivate below), it just issues a fresh
// temporary password and emails it either way.
function ActivatePortalButton({ reservation, onDone }: { reservation: Reservation; onDone: () => void }) {
  const [credentials, setCredentials] = useState<ActivateGuestPortalResult | null>(null);
  const activate = useMutation({
    mutationFn: () => activateGuestPortal(reservation.id),
    onSuccess: (result) => {
      onDone();
      setCredentials(result);
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not activate the guest portal."),
  });
  const deactivate = useMutation({
    mutationFn: () => deactivateGuestPortal(reservation.id),
    onSuccess: () => {
      onDone();
      toast.success("Guest portal access deactivated");
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not deactivate the guest portal."),
  });

  if (reservation.guest?.portalActive) {
    return (
      <button onClick={() => deactivate.mutate()} disabled={deactivate.isPending} className="btn-ghost text-xs" title="Revoke this guest's portal access">
        {deactivate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
        Deactivate guest portal
      </button>
    );
  }

  return (
    <>
      <button
        onClick={() => activate.mutate()}
        disabled={activate.isPending}
        className="btn-ghost text-xs"
        title="Email this guest a temporary password for their self-service portal"
      >
        {activate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
        {reservation.guest?.portalActivatedAt ? "Reactivate guest portal" : "Activate guest portal"}
      </button>
      {credentials && <GuestCredentialsDialog result={credentials} onClose={() => setCredentials(null)} />}
    </>
  );
}

function CheckInDialog({ reservation, onDone }: { reservation: Reservation; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [idType, setIdType] = useState<IdType>("NATIONAL_ID");
  const [idNumber, setIdNumber] = useState("");
  const [keyLabel, setKeyLabel] = useState("");
  const isRegistered = Boolean(reservation.registrationCompletedAt);

  const confirm = useMutation({
    mutationFn: async () => {
      // ID is optional — only send registration details if the guest
      // actually has one; check-in itself must never be blocked on it.
      if (!isRegistered && idNumber.trim()) {
        await completeRegistration(reservation.id, { idType, idNumber });
      }
      return checkInReservation(reservation.id, keyLabel || undefined);
    },
    onSuccess: () => {
      toast.success("Checked in");
      onDone();
      setOpen(false);
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not check the guest in."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-xs">Check in</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Check in {reservation.guest?.name}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          {isRegistered ? "Already registered online. Just hand over a key." : "Not registered yet. Quick ID details, then hand over a key."}
        </p>
        <div className="grid gap-4">
          {isRegistered ? (
            <div className="flex items-center gap-2 bg-primary/10 px-3 py-2 text-xs text-primary">
              <CheckCircle2 className="h-3.5 w-3.5" /> Registration already completed
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>ID type</Label>
                <Select value={idType} onValueChange={(v) => setIdType(v as IdType)}>
                  <SelectTrigger className="mt-1.5">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(ID_TYPE_LABELS).map(([value, label]) => (
                      <SelectItem key={value} value={value}>
                        {label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>ID number (optional)</Label>
                <Input className="mt-1.5" value={idNumber} onChange={(e) => setIdNumber(e.target.value)} placeholder="Leave blank if the guest has none" />
              </div>
            </div>
          )}
          <div>
            <Label>Key / card label (optional)</Label>
            <Input className="mt-1.5" placeholder="Key #12" value={keyLabel} onChange={(e) => setKeyLabel(e.target.value)} />
          </div>
          <button
            onClick={() => confirm.mutate()}
            disabled={confirm.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {confirm.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm check-in"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function CheckoutDialog({ reservation, onDone }: { reservation: Reservation; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const [chargeDescription, setChargeDescription] = useState("");
  const [chargeAmount, setChargeAmount] = useState("");
  const [cashAmount, setCashAmount] = useState("");
  const [cardCheckoutUrl, setCardCheckoutUrl] = useState<string | null>(null);
  // WP-8A2 — collecting payments and posting incidental charges are
  // `payments` operations server-side (POST /reservations/:id/pay/*,
  // POST /reservations/:id/charges); check-out itself is `reservations`.
  // A role without `payments` is not shown controls the server refuses.
  const canTakePayments = canPerform(useCapabilities(), "reservation.collectPayment");

  const folio = useQuery({
    queryKey: ["reservation-folio", reservation.id],
    queryFn: () => getReservationFolio(reservation.id),
    enabled: open,
  });
  const invalidateFolio = () => queryClient.invalidateQueries({ queryKey: ["reservation-folio", reservation.id] });

  const checkOut = useMutation({
    mutationFn: () => checkOutReservation(reservation.id),
    onSuccess: () => {
      toast.success("Checked out");
      onDone();
      setOpen(false);
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not check the guest out."),
  });

  const addCharge = useMutation({
    mutationFn: () => addReservationCharge(reservation.id, { description: chargeDescription.trim(), amount: Number(chargeAmount) }),
    onSuccess: () => {
      toast.success("Charge added to the bill");
      setChargeDescription("");
      setChargeAmount("");
      invalidateFolio();
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not add the charge."),
  });

  const payCash = useMutation({
    mutationFn: () => payWithCash(reservation.id, { amount: Number(cashAmount) }),
    onSuccess: () => {
      toast.success("Cash payment recorded");
      setCashAmount("");
      invalidateFolio();
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not record the payment."),
  });

  const payCard = useMutation({
    mutationFn: () => payWithCard(reservation.id, { amount: folio.data?.outstanding ?? 0 }),
    onSuccess: (data) => {
      if (data.checkoutUrl) {
        setCardCheckoutUrl(data.checkoutUrl);
      } else {
        toast.error("Could not start the payment.");
      }
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not start the payment."),
  });

  const allCharges = folio.data ? flattenFolioCharges(folio.data.charges) : [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-xs">
        <Key className="h-3.5 w-3.5" /> Check out
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Check out {reservation.guest?.name}</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Room {reservation.room?.label}: full bill for this stay.</p>
        {folio.isLoading ? (
          <div className="grid h-24 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-subtle" />
          </div>
        ) : folio.data ? (
          <div className="grid gap-3">
            <div className="grid gap-1.5">
              {allCharges.map((c) => (
                <div key={c.label} className="flex items-center justify-between text-sm">
                  <span className="text-subtle">{c.label}</span>
                  <span className="tabular-nums">{currency(c.amount)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-hairline pt-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-subtle">Total charges</span>
                <span className="tabular-nums">{currency(folio.data.totalCharges)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-subtle">Paid</span>
                <span className="tabular-nums">{currency(folio.data.totalPaid)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between font-semibold text-lg">
                <span>Outstanding</span>
                <span className={`tabular-nums ${folio.data.outstanding > 0 ? "text-destructive" : ""}`}>
                  {currency(folio.data.outstanding)}
                </span>
              </div>
            </div>
            {folio.data.unpricedLaundryCount > 0 && (
              <p className="text-[11px] text-primary">
                {folio.data.unpricedLaundryCount} laundry request(s) not yet priced, not included above.
              </p>
            )}

            {canTakePayments && folio.data.outstanding > 0 && (
              <div className="border-t border-hairline pt-3">
                <Label className="text-[11px] uppercase tracking-wide text-subtle">Collect payment</Label>
                <div className="mt-1.5 flex gap-2">
                  <Input
                    type="number"
                    min={0}
                    placeholder={`Amount (up to ${currency(folio.data.outstanding)})`}
                    value={cashAmount}
                    onChange={(e) => setCashAmount(e.target.value)}
                    className="flex-1"
                  />
                  <button
                    onClick={() => payCash.mutate()}
                    disabled={payCash.isPending || !(Number(cashAmount) > 0)}
                    className="btn-ghost text-xs whitespace-nowrap"
                  >
                    {payCash.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Record cash
                  </button>
                </div>
                <button
                  onClick={() => payCard.mutate()}
                  disabled={payCard.isPending}
                  className="btn-ghost mt-2 w-full text-xs justify-center"
                >
                  {payCard.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Charge card / mobile money for {currency(folio.data.outstanding)}
                </button>
              </div>
            )}

            {!canTakePayments && folio.data.outstanding > 0 && (
              <p className="border-t border-hairline pt-3 text-[11px] text-subtle">
                Payments and extra charges are recorded by a cashier or manager: your role does not include taking payments.
              </p>
            )}

            {canTakePayments && (
            <div className="border-t border-hairline pt-3">
              <Label className="text-[11px] uppercase tracking-wide text-subtle">Add a charge</Label>
              <div className="mt-1.5 flex gap-2">
                <Input
                  placeholder="Description (e.g. mini bar, damage)"
                  value={chargeDescription}
                  onChange={(e) => setChargeDescription(e.target.value)}
                  className="flex-1"
                />
                <Input
                  type="number"
                  min={0}
                  placeholder="Amount"
                  value={chargeAmount}
                  onChange={(e) => setChargeAmount(e.target.value)}
                  className="w-28"
                />
                <button
                  onClick={() => addCharge.mutate()}
                  disabled={addCharge.isPending || !chargeDescription.trim() || !(Number(chargeAmount) > 0)}
                  className="btn-ghost text-xs whitespace-nowrap"
                >
                  {addCharge.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Add
                </button>
              </div>
            </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-subtle">Could not load the bill.</p>
        )}
        <button onClick={() => checkOut.mutate()} disabled={checkOut.isPending} className="btn-primary mt-2 justify-center">
          {checkOut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm check-out"}
        </button>
      </DialogContent>
      {cardCheckoutUrl && (
        <CardCheckoutDialog
          checkoutUrl={cardCheckoutUrl}
          settled={(folio.data?.outstanding ?? 0) <= 0}
          onPoll={invalidateFolio}
          onClose={() => setCardCheckoutUrl(null)}
        />
      )}
    </Dialog>
  );
}

function GuestSearch() {
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const results = useQuery({
    queryKey: ["reservation-search", submittedQuery],
    queryFn: () => searchReservations(submittedQuery),
    enabled: submittedQuery.length > 0,
  });

  return (
    <div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSubmittedQuery(query.trim());
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, phone, reservation ID, or passport/ID number"
            className="pl-9"
          />
        </div>
        <button type="submit" className="btn-ghost text-sm">
          Search
        </button>
      </form>
      {submittedQuery && (
        <div className="mt-3 border border-hairline bg-card">
          {results.isLoading ? (
            <div className="grid h-20 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (results.data ?? []).length === 0 ? (
            <p className="p-4 text-sm text-subtle">No matches for "{submittedQuery}".</p>
          ) : (
            <ul className="divide-y divide-hairline">
              {(results.data ?? []).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                    <div className="mt-0.5 text-[11px] text-subtle">
                      {r.room?.roomType?.name} · Room {r.room?.label} · {r.guest?.phone}
                    </div>
                  </div>
                  <Badge tone={r.status === "CHECKED_IN" ? "primary" : "amber"}>{r.status.replace(/_/g, " ")}</Badge>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function NewReservationDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [propertyId, setPropertyId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [agreed, setAgreed] = useState<AgreedPriceDraft>(emptyAgreedPrice);
  const canAgreePrice = canPerform(useCapabilities(), "accommodation.manageRates");
  const [pickedGuestId, setPickedGuestId] = useState<string | null>(null);
  // EPIC1 Phase 10 gap-closure — the returning-guest dropdown below had no
  // way to dismiss it: it stayed open (overlapping the Phone/Email fields
  // right underneath) until a suggestion was clicked or the name no longer
  // matched anyone, even though picking a suggestion is optional. A common
  // name with several matches could trap a user in front of the required
  // Email field. The 150ms delay lets a suggestion's onClick register
  // before blur hides the list (the classic blur-fires-before-click race).
  const [nameFieldFocused, setNameFieldFocused] = useState(false);

  // Returning-guest lookup — search as staff types the name, so an
  // existing guest can be picked instead of re-typing details that would
  // otherwise create a near-duplicate record (findOrCreateGuest's own
  // dedup on the backend only catches an exact phone/email match, not a
  // guest staff simply didn't recognize by name). Debounced by hand
  // (no extra dependency) since this fires on every keystroke otherwise.
  const [guestQuery, setGuestQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setGuestQuery(name.trim()), 300);
    return () => clearTimeout(t);
  }, [name]);
  const guestMatches = useQuery({
    queryKey: ["guests", "search", guestQuery],
    queryFn: () => searchGuests(guestQuery),
    enabled: open && guestQuery.length >= 2 && !pickedGuestId,
  });
  const pickGuest = (g: Guest) => {
    setPickedGuestId(g.id);
    setName(g.name);
    setPhone(g.phone ?? "");
    setEmail(g.email ?? "");
    setGuestQuery("");
  };

  // Deliberately its own property picker, not the page-level filter —
  // that filter defaults to "All properties" (and, for a single-property
  // tenant, never even shows a switcher to change it), so borrowing it
  // here meant a reservation could never actually be created: propertyId
  // would always be empty and there'd be no way to tell why.
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: open });
  useEffect(() => {
    if (open && !propertyId && properties.data?.length === 1) {
      setPropertyId(properties.data[0].id);
    }
  }, [open, propertyId, properties.data]);

  const rooms = useQuery({
    queryKey: ["rooms", propertyId],
    queryFn: () => listRooms(propertyId || undefined),
    enabled: open && Boolean(propertyId),
  });
  const availableRooms = useMemo(() => (rooms.data ?? []).filter((r) => r.status === "READY" || r.status === "OCCUPIED"), [rooms.data]);

  const create = useMutation({
    mutationFn: createReservation,
    onSuccess: () => {
      toast.success("Reservation created");
      onCreated();
      setOpen(false);
      setPropertyId("");
      setRoomId("");
      setName("");
      setPhone("");
      setEmail("");
      setCheckIn("");
      setCheckOut("");
      setAgreed(emptyAgreedPrice);
      setPickedGuestId(null);
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not create reservation."),
  });

  const submit = () => {
    if (!propertyId || !roomId || !name || !email || !checkIn || !checkOut) {
      toast.error("Fill in property, room, guest name, email, and both dates.");
      return;
    }
    const agreedPrice = canAgreePrice ? buildAgreedPrice(agreed) : {};
    if (agreedPrice.problem) {
      toast.error(agreedPrice.problem);
      return;
    }
    create.mutate({
      propertyId,
      roomId,
      guest: { name, phone: phone || undefined, email },
      checkIn,
      checkOut,
      source: "WALK_IN",
      ...(agreedPrice.price ? { agreedPrice: agreedPrice.price } : {}),
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New reservation
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New reservation</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4">
          {(properties.data?.length ?? 0) > 1 && (
            <div>
              <Label>Branch</Label>
              <Select value={propertyId} onValueChange={(v) => { setPropertyId(v); setRoomId(""); }}>
                <SelectTrigger className="mt-1.5">
                  <SelectValue placeholder="Select property" />
                </SelectTrigger>
                <SelectContent>
                  {(properties.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div>
            <Label>Room</Label>
            <Select value={roomId} onValueChange={setRoomId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder={!propertyId ? "Select a property first" : rooms.isLoading ? "Loading rooms…" : "Select a room"} />
              </SelectTrigger>
              <SelectContent>
                {availableRooms.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.label} · {r.roomType?.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Check-in</Label>
              <Input type="date" className="mt-1.5" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} />
            </div>
            <div>
              <Label>Check-out</Label>
              <Input type="date" className="mt-1.5" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} />
            </div>
          </div>
          <div className="relative">
            <Label>Guest name</Label>
            <Input
              className="mt-1.5"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setPickedGuestId(null);
              }}
              onFocus={() => setNameFieldFocused(true)}
              onBlur={() => setTimeout(() => setNameFieldFocused(false), 150)}
              placeholder="Jane Doe"
              autoComplete="off"
            />
            {pickedGuestId ? (
              <p className="mt-1.5 text-[11px] text-primary">Returning guest: details filled in from their record.</p>
            ) : (
              nameFieldFocused && guestMatches.data && guestMatches.data.length > 0 && (
                <div className="absolute z-10 mt-1 w-full border border-hairline bg-card shadow-[var(--shadow-md)]">
                  <div className="px-3 py-1.5 text-[10px] uppercase tracking-wide text-subtle">Existing guests</div>
                  <ul className="max-h-48 overflow-y-auto divide-y divide-hairline">
                    {guestMatches.data.map((g) => (
                      <li key={g.id}>
                        <button
                          type="button"
                          onClick={() => pickGuest(g)}
                          className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm hover:bg-stone/60"
                        >
                          <span className="font-medium">{g.name}</span>
                          <span className="text-[11px] text-subtle">{[g.phone, g.email].filter(Boolean).join(" · ") || "No contact on file"}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            )}
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Phone (optional)</Label>
              <Input className="mt-1.5" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div>
              <Label>Email</Label>
              <Input required type="email" className="mt-1.5" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Needed for guest portal access" />
            </div>
          </div>
          {canAgreePrice && <AgreedPriceFields draft={agreed} onChange={setAgreed} />}
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create reservation"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
