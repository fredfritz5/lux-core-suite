import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, IdCard, Key, Loader2, Receipt, Search } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
import { KpiCard } from "@/components/hospitality/kpi-card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NewReservationDialog } from "@/components/hospitality/new-reservation-dialog";
import {
  beginCheckIn,
  checkInReservation,
  checkOutReservation,
  completeRegistration,
  getReservationFolio,
  listReservations,
  searchReservations,
} from "@/lib/api/reservations";
import { listRooms } from "@/lib/api/tenants";
import { usePropertyContext } from "@/hooks/use-property-context";
import { currency } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { IdType, Reservation, Room, RoomStatus } from "@/lib/api/types";

const ID_TYPE_LABELS: Record<IdType, string> = {
  NATIONAL_ID: "National ID",
  PASSPORT: "Passport",
  DRIVING_LICENSE: "Driving license",
  OTHER: "Other",
};

const ROOM_TILE_TONE: Record<RoomStatus, "emerald" | "amber" | "gold" | "muted" | "danger"> = {
  OCCUPIED: "emerald",
  READY: "muted",
  DIRTY: "amber",
  CLEANING: "amber",
  INSPECTION: "gold",
  OUT_OF_SERVICE: "danger",
  OUT_OF_ORDER: "danger",
};

// The staff-side half of digital check-in: if the guest already completed
// registration themselves (from their own confirmation page), this is
// genuinely one extra field (key label) — "express" check-in. If not,
// staff fills in ID type/number here instead, same underlying action either
// way (completeRegistration is shared with the guest-facing path).
function CheckInDialog({ reservation }: { reservation: Reservation }) {
  const [open, setOpen] = useState(false);
  const [idType, setIdType] = useState<IdType>("NATIONAL_ID");
  const [idNumber, setIdNumber] = useState("");
  const [keyLabel, setKeyLabel] = useState("");
  const queryClient = useQueryClient();

  const isRegistered = Boolean(reservation.registrationCompletedAt);

  const confirm = useMutation({
    mutationFn: async () => {
      if (!isRegistered) {
        await completeRegistration(reservation.id, { idType, idNumber });
      }
      return checkInReservation(reservation.id, keyLabel || undefined);
    },
    onSuccess: () => {
      toast.success("Checked in");
      queryClient.invalidateQueries({ queryKey: ["reservations"] });
      setOpen(false);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not check the guest in."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          Check in
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Check in {reservation.guest?.name}</DialogTitle>
          <DialogDescription>
            {isRegistered
              ? "Already registered online — just hand over a key."
              : "Not registered yet — quick ID details, then hand over a key."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {isRegistered ? (
            <div className="flex items-center gap-2 rounded-md bg-emerald-soft px-3 py-2 text-xs text-emerald ring-1 ring-emerald/30">
              <CheckCircle2 className="h-3.5 w-3.5" /> Registration already completed
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>ID type</Label>
                <Select value={idType} onValueChange={(v) => setIdType(v as IdType)}>
                  <SelectTrigger>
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
              <div className="space-y-1.5">
                <Label htmlFor="ci-id-number">ID number</Label>
                <Input id="ci-id-number" value={idNumber} onChange={(e) => setIdNumber(e.target.value)} />
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="ci-key">Key / card label (optional)</Label>
            <Input
              id="ci-key"
              placeholder="Key #12"
              value={keyLabel}
              onChange={(e) => setKeyLabel(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <PrimaryButton
            variant="emerald"
            disabled={confirm.isPending || (!isRegistered && !idNumber.trim())}
            onClick={() => confirm.mutate()}
          >
            {confirm.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirm check-in
          </PrimaryButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// The real outstanding bill, not a guess — room charge plus every real
// department charge actually linked to this stay, minus what's already
// been paid. Checkout itself is never blocked on a balance (that's a
// business policy decision no one's made, not something to invent) — this
// just makes sure the front desk actually sees the number before the
// guest walks out.
function CheckoutDialog({ reservation }: { reservation: Reservation }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const folio = useQuery({
    queryKey: ["reservation-folio", reservation.id],
    queryFn: () => getReservationFolio(reservation.id),
    enabled: open,
  });

  const checkOut = useMutation({
    mutationFn: () => checkOutReservation(reservation.id),
    onSuccess: () => {
      toast.success("Checked out");
      queryClient.invalidateQueries({ queryKey: ["reservations"] });
      setOpen(false);
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Could not check the guest out."),
  });

  const allCharges = folio.data
    ? [folio.data.charges.room, ...folio.data.charges.kitchen, ...folio.data.charges.laundry, ...folio.data.charges.facilities]
    : [];

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="ghost" size="sm" disabled={checkOut.isPending}>
          <Key className="h-3.5 w-3.5" /> Check out
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Check out {reservation.guest?.name}</DialogTitle>
          <DialogDescription>Room {reservation.room?.label} — full bill for this stay.</DialogDescription>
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
              <div className="mt-1 flex items-center justify-between font-display text-lg font-medium">
                <span>Outstanding</span>
                <span className={cn("tabular-nums", folio.data.outstanding > 0 && "text-danger")}>
                  {currency(folio.data.outstanding)}
                </span>
              </div>
            </div>
            {folio.data.unpricedLaundryCount > 0 && (
              <p className="text-[11px] text-amber">
                {folio.data.unpricedLaundryCount} laundry request(s) not yet priced — not included above.
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">Could not load the bill.</p>
        )}
        <DialogFooter>
          <PrimaryButton variant="emerald" disabled={checkOut.isPending} onClick={() => checkOut.mutate()}>
            {checkOut.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirm check-out
          </PrimaryButton>
        </DialogFooter>
      </DialogContent>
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
    <div className="relative">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setSubmittedQuery(query.trim());
        }}
        className="flex items-center gap-2"
      >
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, phone, reservation ID, or passport/ID number"
            className="pl-9"
          />
        </div>
        <PrimaryButton type="submit" variant="ghost" size="sm">
          Search
        </PrimaryButton>
      </form>
      {submittedQuery && (
        <GlassPanel className="mt-3 overflow-hidden">
          {results.isLoading ? (
            <div className="grid h-20 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (results.data ?? []).length === 0 ? (
            <p className="p-4 text-sm text-muted-foreground">No matches for "{submittedQuery}".</p>
          ) : (
            <ul className="divide-y divide-white/5">
              {(results.data ?? []).map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {r.room?.roomType?.name} · Room {r.room?.label} · {r.guest?.phone}
                    </div>
                  </div>
                  <StatusPill tone={r.status === "CHECKED_IN" ? "emerald" : "muted"}>
                    {r.status.replace("_", " ")}
                  </StatusPill>
                </li>
              ))}
            </ul>
          )}
        </GlassPanel>
      )}
    </div>
  );
}

export function FrontDeskConsole() {
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();
  const reservations = useQuery({
    queryKey: ["reservations", selectedPropertyId],
    queryFn: () => listReservations(selectedPropertyId),
  });
  const rooms = useQuery({
    queryKey: ["rooms", selectedPropertyId],
    queryFn: () => listRooms(selectedPropertyId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["reservations"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const startCheckIn = useMutation({ mutationFn: beginCheckIn, onSuccess: invalidate, onError });

  const today = new Date().toDateString();
  const now = new Date();
  const all = reservations.data ?? [];
  const allRooms = rooms.data ?? [];
  const arrivals = all.filter(
    (r) => (r.status === "CONFIRMED" || r.status === "CHECKING_IN") && new Date(r.checkIn).toDateString() === today,
  );
  const departures = all.filter((r) => r.status === "CHECKED_IN" && new Date(r.checkOut).toDateString() === today);
  const inHouse = all.filter((r) => r.status === "CHECKED_IN");
  const lateCheckouts = all.filter((r) => r.status === "CHECKED_IN" && new Date(r.checkOut) < now);

  const roomsReady = allRooms.filter((r) => r.status === "READY").length;
  const roomsCleaning = allRooms.filter((r) => r.status === "CLEANING").length;
  const roomsInspection = allRooms.filter((r) => r.status === "INSPECTION").length;

  const isLoading = reservations.isLoading || rooms.isLoading;

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Today"
        title="Front desk"
        description="Check guests in, check them out, and take walk-ins — everything the desk needs for today."
        actions={<NewReservationDialog />}
      />

      <div className="mb-6">
        <GuestSearch />
      </div>

      {isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard label="Arrivals" value={String(arrivals.length)} />
            <KpiCard label="Departures" value={String(departures.length)} />
            <KpiCard label="In-house" value={String(inHouse.length)} />
            <KpiCard label="Rooms ready" value={String(roomsReady)} />
            <KpiCard label="Cleaning / inspection" value={String(roomsCleaning + roomsInspection)} />
            <KpiCard label="Late check-outs" value={String(lateCheckouts.length)} accent={lateCheckouts.length > 0 ? "gold" : undefined} />
          </div>

          <div className="grid gap-6 xl:grid-cols-3">
            <GlassPanel className="flex flex-col p-0">
              <div className="border-b border-border p-5">
                <div className="text-eyebrow">Expected today</div>
                <h2 className="mt-1 font-display text-lg font-medium">Arrivals · {arrivals.length}</h2>
              </div>
              {arrivals.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">No arrivals expected today.</p>
              ) : (
                <ul className="divide-y divide-white/5">
                  {arrivals.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          {r.room?.roomType?.name} · Room {r.room?.label}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          {r.status === "CHECKING_IN" && <StatusPill tone="amber">Checking in…</StatusPill>}
                          {r.registrationCompletedAt ? (
                            <StatusPill tone="emerald">
                              <IdCard className="mr-1 h-3 w-3" /> Registered
                            </StatusPill>
                          ) : (
                            <StatusPill tone="amber">Not registered</StatusPill>
                          )}
                          {(() => {
                            const room = allRooms.find((rm) => rm.id === r.roomId);
                            if (!room) return null;
                            return room.status === "READY" ? (
                              <StatusPill tone="emerald">Room ready</StatusPill>
                            ) : (
                              <StatusPill tone="amber">Room {room.status.toLowerCase().replace("_", " ")}</StatusPill>
                            );
                          })()}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {r.status === "CONFIRMED" && (
                          <PrimaryButton
                            variant="outline"
                            size="sm"
                            onClick={() => startCheckIn.mutate(r.id)}
                            disabled={startCheckIn.isPending}
                          >
                            Start check-in
                          </PrimaryButton>
                        )}
                        <CheckInDialog reservation={r} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </GlassPanel>

            <GlassPanel className="flex flex-col p-0">
              <div className="border-b border-border p-5">
                <div className="text-eyebrow">Expected today</div>
                <h2 className="mt-1 font-display text-lg font-medium">Departures · {departures.length}</h2>
              </div>
              {departures.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">No departures expected today.</p>
              ) : (
                <ul className="divide-y divide-white/5">
                  {departures.map((r) => (
                    <li key={r.id} className="flex items-center justify-between gap-3 p-4">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          {r.room?.roomType?.name} · Room {r.room?.label}
                          {r.keyLabel ? ` · ${r.keyLabel}` : ""}
                        </div>
                      </div>
                      <CheckoutDialog reservation={r} />
                    </li>
                  ))}
                </ul>
              )}
            </GlassPanel>

            <GlassPanel className="flex flex-col p-0">
              <div className="border-b border-border p-5">
                <div className="text-eyebrow">Right now</div>
                <h2 className="mt-1 font-display text-lg font-medium">In-house · {inHouse.length}</h2>
              </div>
              {inHouse.length === 0 ? (
                <p className="p-5 text-sm text-muted-foreground">No guests currently in-house.</p>
              ) : (
                <ul className="max-h-[420px] divide-y divide-white/5 overflow-y-auto">
                  {inHouse.map((r) => (
                    <li key={r.id} className="p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            {r.room?.roomType?.name} · Room {r.room?.label}
                            {r.keyLabel ? ` · ${r.keyLabel}` : ""}
                          </div>
                        </div>
                        {new Date(r.checkOut) < now && (
                          <StatusPill tone="danger">
                            <Receipt className="mr-1 h-3 w-3" /> Overdue
                          </StatusPill>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </GlassPanel>
          </div>

          <GlassPanel className="mt-6 overflow-hidden">
            <div className="border-b border-border p-5">
              <div className="text-eyebrow">Live</div>
              <h2 className="mt-1 font-display text-lg font-medium">Room board</h2>
            </div>
            {allRooms.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">No rooms set up yet.</p>
            ) : (
              <div className="grid grid-cols-6 gap-2.5 p-5 md:grid-cols-10">
                {allRooms.map((r: Room) => {
                  const occupant = inHouse.find((res) => res.roomId === r.id);
                  return (
                    <div
                      key={r.id}
                      title={`${r.label} · ${r.status}${occupant ? ` · ${occupant.guest?.name}` : ""}`}
                      className="rounded-md p-2 text-center ring-1 ring-border"
                    >
                      <div className="font-mono text-[11px] font-semibold">{r.label}</div>
                      <StatusPill tone={ROOM_TILE_TONE[r.status]} className="mt-1 justify-center">
                        {r.status === "READY" ? "Ready" : r.status.replace(/_/g, " ").toLowerCase()}
                      </StatusPill>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassPanel>
        </>
      )}
    </div>
  );
}
