import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, Loader2 } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getPublicReservation, payPublicReservationWithMpesa } from "@/lib/api/public";
import { ApiError } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";

interface ConfirmationSearch {
  reservationId: string;
}

export const Route = createFileRoute("/_public/confirmation")({
  head: () => ({ meta: [{ title: "Reservation confirmed" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): ConfirmationSearch => ({
    reservationId: typeof search.reservationId === "string" ? search.reservationId : "",
  }),
  component: Confirmation,
});

function nights(checkIn: string, checkOut: string) {
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function Confirmation() {
  const { reservationId } = Route.useSearch();
  const [phone, setPhone] = useState("");
  const [pushSent, setPushSent] = useState(false);

  const reservation = useQuery({
    queryKey: ["public", "reservation", reservationId],
    queryFn: () => getPublicReservation(reservationId),
    enabled: Boolean(reservationId),
  });

  const pay = useMutation({
    mutationFn: (input: { phoneNumber: string; amount: number }) =>
      payPublicReservationWithMpesa(reservationId, input),
    onSuccess: () => {
      setPushSent(true);
      toast.success("Check your phone for the M-Pesa prompt");
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : "Could not start the M-Pesa payment.");
    },
  });

  if (!reservationId) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-3xl">No reservation to show</h1>
        <Link to="/" className="mt-6 inline-block text-gold">
          Back to stays →
        </Link>
      </div>
    );
  }

  if (reservation.isLoading) {
    return (
      <div className="grid h-96 place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!reservation.data) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-3xl">Reservation not found</h1>
      </div>
    );
  }

  const r = reservation.data;
  const n = nights(r.checkIn, r.checkOut);
  const total = Number(r.room?.roomType?.basePrice ?? 0) * n;

  return (
    <div className="mx-auto max-w-3xl px-6 py-24 text-center md:px-10">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-soft ring-1 ring-emerald/40">
        <CheckCircle2 className="h-6 w-6 text-emerald" />
      </div>
      <div className="mt-6 text-eyebrow text-gold/80">Confirmation · {r.id.slice(-8).toUpperCase()}</div>
      <h1 className="mt-3 font-display text-4xl font-medium tracking-tight md:text-5xl text-balance">
        Your room is reserved.
      </h1>
      <p className="mx-auto mt-6 max-w-lg text-base leading-relaxed text-muted-foreground">
        Pay now via M-Pesa to secure it, or pay at check-in.
      </p>

      <GlassPanel strong className="mx-auto mt-12 max-w-xl p-6 text-left">
        <div className="grid grid-cols-2 gap-6 text-sm">
          <Field label="Guest" value={r.guest?.name ?? ""} />
          <Field label="Room" value={`${r.room?.roomType?.name ?? ""} · ${r.room?.label ?? ""}`} />
          <Field label="Check-in" value={formatDate(r.checkIn)} />
          <Field label="Check-out" value={formatDate(r.checkOut)} />
          <Field label="Status" value={r.status.replace("_", " ")} />
          <Field label="Total due" value={currency(total)} />
        </div>
      </GlassPanel>

      {!pushSent ? (
        <GlassPanel className="mx-auto mt-6 max-w-xl p-6 text-left">
          <div className="mb-4 font-display text-base font-medium">Pay with M-Pesa</div>
          <div className="flex gap-3">
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="pay-phone">Phone number</Label>
              <Input
                id="pay-phone"
                placeholder="2547XXXXXXXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
          </div>
          <PrimaryButton
            variant="gold"
            className="mt-4 w-full"
            disabled={pay.isPending || !/^254\d{9}$/.test(phone)}
            onClick={() => pay.mutate({ phoneNumber: phone, amount: total })}
          >
            {pay.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Pay {currency(total)}
          </PrimaryButton>
        </GlassPanel>
      ) : (
        <GlassPanel className="mx-auto mt-6 max-w-xl p-6 text-left">
          <p className="text-sm text-foreground/90">
            An M-Pesa prompt was sent to {phone}. Enter your PIN on your phone to complete payment.
          </p>
        </GlassPanel>
      )}

      <div className="mt-10 flex justify-center gap-3">
        <Link to="/">
          <PrimaryButton variant="ghost">Back to stays</PrimaryButton>
        </Link>
      </div>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="mt-1 font-medium text-foreground">{value}</div>
    </div>
  );
}
