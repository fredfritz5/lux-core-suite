import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, IdCard, Loader2 } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePropertyName } from "@/hooks/use-property-name";
import { completePublicRegistration, getPublicReservation, payPublicReservationWithMpesa } from "@/lib/api/public";
import { ApiError } from "@/lib/api/client";
import { currency, formatDate } from "@/lib/format";
import type { IdType } from "@/lib/api/types";

const ID_TYPE_LABELS: Record<IdType, string> = {
  NATIONAL_ID: "National ID",
  PASSPORT: "Passport",
  DRIVING_LICENSE: "Driving license",
  OTHER: "Other",
};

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

// The actual "digital pre-arrival check-in" — filling this in here, right
// after booking, means front desk's real check-in later is a genuine
// one-click "express" action instead of re-asking the same questions at
// the desk. Deliberately just a type + number, no ID photo upload/storage.
function RegistrationPanel({ reservationId, completed }: { reservationId: string; completed: boolean }) {
  const queryClient = useQueryClient();
  const [idType, setIdType] = useState<IdType>("NATIONAL_ID");
  const [idNumber, setIdNumber] = useState("");

  const submit = useMutation({
    mutationFn: () => completePublicRegistration(reservationId, { idType, idNumber }),
    onSuccess: () => {
      toast.success("Registration complete — check-in will be quick when you arrive");
      queryClient.invalidateQueries({ queryKey: ["public", "reservation", reservationId] });
    },
    onError: () => toast.error("Could not save your registration. Please try again."),
  });

  if (completed) {
    return (
      <div className="mx-auto mt-6 max-w-xl bg-card border border-border p-6 text-left">
        <div className="flex items-center gap-2 text-sm text-primary">
          <CheckCircle2 className="h-4 w-4" /> Registration complete — check-in will be quick when you arrive.
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-6 max-w-xl bg-card border border-border p-6 text-left">
      <div className="mb-1 flex items-center gap-2 font-display text-base">
        <IdCard className="h-4 w-4 text-muted-foreground" /> Complete your registration
      </div>
      <p className="mb-4 text-xs text-muted-foreground">
        Fill this in now so check-in takes seconds when you arrive.
      </p>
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
          <Label htmlFor="id-number">ID number</Label>
          <Input id="id-number" value={idNumber} onChange={(e) => setIdNumber(e.target.value)} />
        </div>
      </div>
      <button
        className="btn-luxe mt-4 w-full disabled:opacity-50"
        disabled={submit.isPending || !idNumber.trim()}
        onClick={() => submit.mutate()}
      >
        {submit.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        Save registration
      </button>
    </div>
  );
}

function Confirmation() {
  const propertyName = usePropertyName();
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
      <div className="min-h-screen bg-background">
        <SiteHeader propertyName={propertyName} />
        <div className="container-luxe py-32 text-center">
          <h1 className="display-2">No reservation to show</h1>
          <Link to="/" className="mt-6 inline-block text-primary link-underline">
            Back to stays →
          </Link>
        </div>
        <SiteFooter propertyName={propertyName} />
      </div>
    );
  }

  if (reservation.isLoading) {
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

  if (!reservation.data) {
    return (
      <div className="min-h-screen bg-background">
        <SiteHeader propertyName={propertyName} />
        <div className="container-luxe py-32 text-center">
          <h1 className="display-2">Reservation not found</h1>
        </div>
        <SiteFooter propertyName={propertyName} />
      </div>
    );
  }

  const r = reservation.data;
  const n = nights(r.checkIn, r.checkOut);
  const total = Number(r.room?.roomType?.basePrice ?? 0) * n;

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <div className="container-luxe pt-32 pb-24 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary/10 ring-1 ring-primary/30">
          <CheckCircle2 className="h-6 w-6 text-primary" />
        </div>
        <div className="mt-6 eyebrow">Confirmation · {r.id.slice(-8).toUpperCase()}</div>
        <h1 className="display-1 mt-3">Your room is reserved.</h1>
        <p className="mx-auto mt-6 max-w-lg text-lg leading-relaxed text-muted-foreground">
          Pay now via M-Pesa to secure it, or pay at check-in.
        </p>

        <div className="glass-card shadow-luxe mx-auto mt-12 max-w-xl p-6 text-left">
          <div className="grid grid-cols-2 gap-6 text-sm">
            <Field label="Guest" value={r.guest?.name ?? ""} />
            <Field label="Room" value={`${r.room?.roomType?.name ?? ""} · ${r.room?.label ?? ""}`} />
            <Field label="Check-in" value={formatDate(r.checkIn)} />
            <Field label="Check-out" value={formatDate(r.checkOut)} />
            <Field label="Status" value={r.status.replace("_", " ")} />
            <Field label="Total due" value={currency(total)} />
          </div>
        </div>

        {!pushSent ? (
          <div className="mx-auto mt-6 max-w-xl bg-card border border-border p-6 text-left">
            <div className="mb-4 font-display text-base">Pay with M-Pesa</div>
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
            <button
              className="btn-luxe mt-4 w-full disabled:opacity-50"
              disabled={pay.isPending || !/^254\d{9}$/.test(phone)}
              onClick={() => pay.mutate({ phoneNumber: phone, amount: total })}
            >
              {pay.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Pay {currency(total)}
            </button>
          </div>
        ) : (
          <div className="mx-auto mt-6 max-w-xl bg-card border border-border p-6 text-left">
            <p className="text-sm text-foreground/90">
              An M-Pesa prompt was sent to {phone}. Enter your PIN on your phone to complete payment.
            </p>
          </div>
        )}

        <RegistrationPanel reservationId={r.id} completed={Boolean(r.registrationCompletedAt)} />

        <div className="mx-auto mt-6 max-w-xl bg-card border border-border p-6 text-left">
          <div className="mb-1 font-display text-base">Manage this stay online</div>
          <p className="mb-4 text-xs text-muted-foreground">
            Create an account to view this booking, your invoice, and any future stays in one place.
          </p>
          <Link to="/account/register" search={{ phone: r.guest?.phone ?? "", email: r.guest?.email ?? "" }}>
            <button className="w-full border border-border py-3 text-sm tracking-[0.18em] uppercase font-medium hover:border-primary hover:text-primary transition">
              Create your account
            </button>
          </Link>
        </div>

        <div className="mt-10 flex justify-center gap-3">
          <Link to="/">
            <span className="text-sm tracking-[0.18em] uppercase font-medium link-underline cursor-pointer">
              Back to stays
            </span>
          </Link>
        </div>
      </div>
      <SiteFooter propertyName={propertyName} />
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
