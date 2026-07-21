import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, IdCard, Key, Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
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
  listReservations,
} from "@/lib/api/reservations";
import { usePropertyContext } from "@/hooks/use-property-context";
import type { IdType, Reservation } from "@/lib/api/types";

const ID_TYPE_LABELS: Record<IdType, string> = {
  NATIONAL_ID: "National ID",
  PASSPORT: "Passport",
  DRIVING_LICENSE: "Driving license",
  OTHER: "Other",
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

export function FrontDeskConsole() {
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();
  const reservations = useQuery({
    queryKey: ["reservations", selectedPropertyId],
    queryFn: () => listReservations(selectedPropertyId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["reservations"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const checkOut = useMutation({ mutationFn: checkOutReservation, onSuccess: invalidate, onError });
  const startCheckIn = useMutation({ mutationFn: beginCheckIn, onSuccess: invalidate, onError });

  const today = new Date().toDateString();
  const all = reservations.data ?? [];
  const arrivals = all.filter(
    (r) => (r.status === "CONFIRMED" || r.status === "CHECKING_IN") && new Date(r.checkIn).toDateString() === today,
  );
  const departures = all.filter((r) => r.status === "CHECKED_IN" && new Date(r.checkOut).toDateString() === today);
  const inHouse = all.filter((r) => r.status === "CHECKED_IN");

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Today"
        title="Front desk"
        description="Check guests in, check them out, and take walk-ins — everything the desk needs for today."
        actions={<NewReservationDialog />}
      />

      {reservations.isLoading ? (
        <div className="grid h-64 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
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
                    <PrimaryButton
                      variant="ghost"
                      size="sm"
                      disabled={checkOut.isPending}
                      onClick={() => checkOut.mutate(r.id)}
                    >
                      <Key className="h-3.5 w-3.5" /> Check out
                    </PrimaryButton>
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
                    <div className="truncate text-sm font-medium">{r.guest?.name}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {r.room?.roomType?.name} · Room {r.room?.label}
                      {r.keyLabel ? ` · ${r.keyLabel}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </GlassPanel>
        </div>
      )}
    </div>
  );
}
