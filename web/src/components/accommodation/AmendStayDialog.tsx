import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiError } from "@/lib/api/client";
import { amendReservation } from "@/lib/api/reservations";
import { currency } from "@/lib/format";
import type { Reservation } from "@/lib/api/types";

const day = (iso: string) => iso.slice(0, 10);

// P3-03 - change dates / extend a stay. Every rule (clashes, agreed-price protection, locked arrival date) is enforced by the
// server; this dialog only asks and reports the answer honestly. A stay already under way can only change its departure date.
export function AmendStayDialog({ reservation, onDone }: { reservation: Reservation; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const arrived = reservation.status === "CHECKED_IN";
  const [checkIn, setCheckIn] = useState(day(reservation.checkIn));
  const [checkOut, setCheckOut] = useState(day(reservation.checkOut));
  const [problem, setProblem] = useState<string | null>(null);

  const amend = useMutation({
    mutationFn: () =>
      amendReservation(reservation.id, {
        ...(arrived ? {} : { checkIn }),
        checkOut,
      }),
    onSuccess: (r) => {
      toast.success("Stay dates updated");
      if (r.folio.overpaid > 0) toast.warning(`The guest has now paid ${currency(r.folio.overpaid)} more than the bill. Settling that is a refund decision.`);
      setProblem(null);
      setOpen(false);
      onDone();
    },
    onError: (e: unknown) => {
      if (e instanceof ApiError && e.code === "UNIT_NOT_AVAILABLE") {
        const c = (e.details as { conflicts?: { label?: string }[] } | undefined)?.conflicts;
        setProblem(`${e.message}${c?.length ? ` (${c.length} clash${c.length > 1 ? "es" : ""})` : ""} Nothing was changed.`);
      } else if (e instanceof ApiError && e.code === "REPRICE_REQUIRED") {
        setProblem(`${e.message} Nothing was changed.`);
      } else {
        setProblem(e instanceof Error ? e.message : "Could not change the dates.");
      }
    },
  });

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setProblem(null); }}>
      <DialogTrigger className="btn-ghost text-xs" data-testid="amend-stay">Change dates</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{arrived ? "Extend or shorten stay" : "Change booking dates"}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          {arrived && <p className="text-xs text-subtle">The guest has already arrived, so only the departure date can change.</p>}
          <div>
            <Label htmlFor={`amend-in-${reservation.id}`}>Check-in</Label>
            <Input id={`amend-in-${reservation.id}`} type="date" value={checkIn} disabled={arrived} onChange={(e) => setCheckIn(e.target.value)} />
          </div>
          <div>
            <Label htmlFor={`amend-out-${reservation.id}`}>Check-out</Label>
            <Input id={`amend-out-${reservation.id}`} type="date" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} data-testid="amend-checkout" />
          </div>
          {problem && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" data-testid="amend-problem">{problem}</p>}
          <button type="button" className="btn-primary" disabled={amend.isPending} onClick={() => amend.mutate()} data-testid="amend-confirm">
            {amend.isPending ? "Saving…" : "Save new dates"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
