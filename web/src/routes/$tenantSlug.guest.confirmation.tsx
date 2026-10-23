import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CheckCircle2, IdCard, Loader2 } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { completePublicRegistration, getPublicReservation, payPublicReservationWithCard } from "@/lib/api/public";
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

export const Route = createFileRoute("/$tenantSlug/guest/confirmation")({
  head: () => ({ meta: [{ title: "Reservation Confirmed" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): ConfirmationSearch => ({
    reservationId: typeof search.reservationId === "string" ? search.reservationId : "",
  }),
  component: Confirmation,
});

function RegistrationPanel({ reservationId, completed }: { reservationId: string; completed: boolean }) {
  const queryClient = useQueryClient();
  const [idType, setIdType] = useState<IdType>("NATIONAL_ID");
  const [idNumber, setIdNumber] = useState("");

  const submit = useMutation({
    mutationFn: () =>
      completePublicRegistration(reservationId, idNumber.trim() ? { idType, idNumber } : {}),
    onSuccess: () => {
      toast.success("Registration complete. Check-in will be quick when you arrive");
      queryClient.invalidateQueries({ queryKey: ["public", "reservation", reservationId] });
    },
    onError: () => toast.error("Could not save your registration. Please try again."),
  });

  if (completed) {
    return (
      <div className="mx-auto mt-6 max-w-xl bg-card border border-hairline p-6 text-left">
        <div className="flex items-center gap-2 text-sm text-primary">
          <CheckCircle2 className="h-4 w-4" /> Registration complete. Check-in will be quick when you arrive.
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto mt-6 max-w-xl bg-card border border-hairline p-6 text-left">
      <div className="mb-1 flex items-center gap-2 font-display text-lg">
        <IdCard className="h-4 w-4 text-subtle" /> Complete your registration
      </div>
      <p className="mb-4 text-xs text-subtle">Fill this in now so check-in takes seconds when you arrive. An ID number is optional.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block border-b border-foreground/60 pb-2">
          <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">ID type</span>
          <select
            value={idType}
            onChange={(e) => setIdType(e.target.value as IdType)}
            className="mt-2 w-full bg-transparent outline-none font-display text-base"
          >
            {Object.entries(ID_TYPE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block border-b border-foreground/60 pb-2">
          <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">ID number (optional)</span>
          <input
            value={idNumber}
            onChange={(e) => setIdNumber(e.target.value)}
            className="mt-2 w-full bg-transparent outline-none font-display text-base"
          />
        </label>
      </div>
      <button
        onClick={() => submit.mutate()}
        disabled={submit.isPending}
        className="btn-primary mt-4 w-full disabled:opacity-50"
      >
        {submit.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        Save registration
      </button>
    </div>
  );
}

function Confirmation() {
  const { reservationId } = Route.useSearch();

  const reservation = useQuery({
    queryKey: ["public", "reservation", reservationId],
    queryFn: () => getPublicReservation(reservationId),
    enabled: Boolean(reservationId),
  });

  // Card/mobile money via Razzo Pay's checkout link — the one gateway rail
  // that actually settles today (M-Pesa's own STK push here used to call
  // payPublicReservationWithMpesa, but Razzo Pay's M-Pesa integration is
  // currently a debug stub on their side and never sends a real prompt).
  // A guest paying their own booking, on their own device, should just be
  // taken straight to the payment page rather than shown a link to click
  // — so this navigates the browser directly instead of opening a dialog,
  // unlike the staff-facing POS flows where a dialog is the correct
  // pattern (a staff member hands off the link/QR to someone else).
  const pay = useMutation({
    mutationFn: (amount: number) => payPublicReservationWithCard(reservationId, { amount }),
    onSuccess: (data) => {
      if (data.checkoutUrl) {
        window.location.href = data.checkoutUrl;
      } else {
        toast.error("Could not start the payment.");
      }
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : "Could not start the payment.");
    },
  });

  if (!reservationId || reservation.isLoading || !reservation.data) {
    return (
      <SiteShell>
        <div className="grid h-screen place-items-center">
          {reservationId && reservation.isLoading ? (
            <Loader2 className="h-6 w-6 animate-spin text-subtle" />
          ) : (
            <h1 className="display-md">Nothing to show</h1>
          )}
        </div>
      </SiteShell>
    );
  }

  const r = reservation.data;
  const total = r.folio.totalCharges;
  const outstanding = r.folio.outstanding;

  return (
    <SiteShell>
      <div className="container-page pt-32 pb-24 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary/10 ring-1 ring-primary/30">
          <CheckCircle2 className="h-6 w-6 text-primary" />
        </div>
        <div className="mt-6 eyebrow">Confirmation · {r.id.slice(-8).toUpperCase()}</div>
        <h1 className="display-lg mt-3">Your room is reserved.</h1>
        <p className="mx-auto mt-6 max-w-lg text-lg leading-relaxed text-subtle">
          Pay now to secure it, or pay at check-in.
        </p>

        <div className="mx-auto mt-12 max-w-xl bg-card border border-hairline p-6 text-left">
          <div className="grid grid-cols-2 gap-6 text-sm">
            <Field label="Guest" value={r.guest?.name ?? ""} />
            <Field label="Room" value={`${r.room?.roomType?.name ?? ""} · ${r.room?.label ?? ""}`} />
            <Field label="Check-in" value={formatDate(r.checkIn)} />
            <Field label="Check-out" value={formatDate(r.checkOut)} />
            <Field label="Status" value={r.status.replace(/_/g, " ")} />
            <Field label="Stay charges" value={currency(total)} />
            <Field label="Already paid" value={currency(r.folio.totalPaid)} />
            <Field label="Outstanding" value={currency(outstanding)} />
          </div>
        </div>

        <div className="mx-auto mt-6 max-w-xl bg-card border border-hairline p-6 text-left">
          <div className="mb-4 font-display text-lg">Pay now</div>
          <p className="mb-4 text-sm text-subtle">
            You'll be taken to a secure checkout page to pay by card or mobile money.
          </p>
          <button
            onClick={() => pay.mutate(outstanding)}
            disabled={pay.isPending || outstanding <= 0}
            className="btn-primary w-full disabled:opacity-50"
          >
            {pay.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {outstanding > 0 ? `Pay ${currency(outstanding)}` : "No balance due"}
          </button>
        </div>

        <RegistrationPanel reservationId={r.id} completed={Boolean(r.registrationCompletedAt)} />

        <div className="mx-auto mt-6 max-w-xl bg-card border border-hairline p-6 text-left">
          <div className="mb-1 font-display text-lg">Manage this stay online</div>
          <p className="mb-4 text-xs text-subtle">
            Create an account to view this booking, your invoice, and any future stays in one place.
          </p>
          <Link
            to="/account/register"
            search={{ phone: r.guest?.phone ?? "", email: r.guest?.email ?? "" }}
            className="btn-ghost w-full"
          >
            Create your account
          </Link>
        </div>

        <div className="mt-10">
          <Link to="/" className="text-primary text-sm tracking-[0.14em] uppercase link-underline">
            Back to home
          </Link>
        </div>
      </div>
    </SiteShell>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">{label}</div>
      <div className="mt-1 font-medium text-foreground">{value}</div>
    </div>
  );
}
