import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { listPublicProperties, listPublicRoomTypes, createPublicReservation, confirmPublicAccommodationQuote, createPublicAccommodationQuote, listPublicAccommodationRatePlans } from "@/lib/api/public";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";

interface CheckoutSearch {
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
}

export const Route = createFileRoute("/$tenantSlug/guest/checkout")({
  head: () => ({ meta: [{ title: "Complete Your Reservation" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (search: Record<string, unknown>): CheckoutSearch => ({
    roomTypeId: typeof search.roomTypeId === "string" ? search.roomTypeId : "",
    checkIn: typeof search.checkIn === "string" ? search.checkIn : "",
    checkOut: typeof search.checkOut === "string" ? search.checkOut : "",
  }),
  component: Checkout,
});

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().min(1, "Phone is required for M-Pesa payment"),
  // Required, not optional — needed to activate guest portal access later,
  // the only login identifier the portal has.
  email: z.string().min(1, "Email is required").email("Enter a valid email"),
});
type FormValues = z.infer<typeof schema>;

function nights(checkIn: string, checkOut: string) {
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function Checkout() {
  const { tenantSlug } = Route.useParams();
  const { roomTypeId, checkIn, checkOut } = Route.useSearch();
  const navigate = useNavigate();
  const [selectedRatePlanId, setSelectedRatePlanId] = useState("");
  const [selectedFeeCodes, setSelectedFeeCodes] = useState<string[]>([]);

  const properties = useQuery({ queryKey: ["public", "properties"], queryFn: listPublicProperties });
  const roomTypes = useQuery({ queryKey: ["public", "room-types"], queryFn: () => listPublicRoomTypes() });
  const room = roomTypes.data?.find((r) => r.id === roomTypeId);
  // Derived from the room the guest actually picked, never just "whichever
  // property loaded first" — a tenant with more than one property would
  // otherwise book (and display) the wrong one entirely whenever a guest
  // chose a room that didn't belong to properties[0].
  const property = properties.data?.find((p) => p.id === room?.propertyId);
  const publicPlans = useQuery({ queryKey: ["public", "accommodation-rate-plans", property?.id, roomTypeId, checkIn, checkOut], queryFn: () => listPublicAccommodationRatePlans({ propertyId: property!.id, roomTypeId, checkIn, checkOut }), enabled: Boolean(property && roomTypeId && checkIn && checkOut) });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const reserve = useMutation({
    mutationFn: (values: FormValues) =>
      createPublicReservation({
        propertyId: property!.id,
        roomTypeId,
        guest: { name: values.name, phone: values.phone, email: values.email },
        checkIn,
        checkOut,
      }),
    onSuccess: (reservation) => {
      navigate({ to: `/${tenantSlug}/guest/confirmation`, search: { reservationId: reservation.id } });
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError && error.status === 409
          ? error.message
          : "Could not complete the reservation. Please try again.",
      );
    },
  });
  const quote = useMutation({ mutationFn: (ratePlanId: string) => createPublicAccommodationQuote({ propertyId: property!.id, roomTypeId, ratePlanId, checkIn, checkOut, feeCodes: selectedFeeCodes }), onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not calculate a live quote. Please try again.") });
  const confirmQuote = useMutation({ mutationFn: (values: FormValues) => confirmPublicAccommodationQuote({ quoteId: quote.data!.id, propertyId: property!.id, guest: { name: values.name, phone: values.phone, email: values.email } }), onSuccess: (reservation) => navigate({ to: `/${tenantSlug}/guest/confirmation`, search: { reservationId: reservation.id } }), onError: (error) => toast.error(error instanceof ApiError ? error.message : "Could not confirm the quoted reservation. Please request a fresh quote.") });
  const activePlans = publicPlans.data ?? [];
  const selectedPlan = activePlans.find((plan) => plan.id === selectedRatePlanId) ?? activePlans[0];

  if (roomTypes.isLoading || properties.isLoading) {
    return (
      <SiteShell>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  if (!room || !property || !checkIn || !checkOut) {
    return (
      <SiteShell>
        <div className="container-page pt-40 pb-32 text-center">
          <h1 className="display-md">Nothing to check out</h1>
          <p className="mt-2 text-subtle">Pick a room and dates first.</p>
        </div>
      </SiteShell>
    );
  }

  const n = nights(checkIn, checkOut);
  const basePrice = Number(room.basePrice);
  const total = basePrice * n;

  return (
    <SiteShell>
      <div className="container-page pt-32 pb-24">
        <div className="eyebrow">Step 3 of 5</div>
        <h1 className="display-md mt-2">Complete your reservation</h1>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
          <form onSubmit={handleSubmit((v) => { if (publicPlans.isPending || publicPlans.isError) return; if (activePlans.length) { if (!quote.data) { if (selectedPlan && !selectedPlan.depositRequired) { setSelectedRatePlanId(selectedPlan.id); quote.mutate(selectedPlan.id); } } else confirmQuote.mutate(v); } else reserve.mutate(v); })} className="space-y-6">
            {publicPlans.isError && <div role="alert" className="border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">We could not load current accommodation prices. Please reload this page before continuing.</div>}
            {activePlans.length > 0 && <div className="bg-card border border-hairline p-5"><label className="block text-sm font-medium">Accommodation model and rate plan<select value={selectedPlan?.id ?? selectedRatePlanId} onChange={(event) => { setSelectedRatePlanId(event.target.value); setSelectedFeeCodes([]); quote.reset(); }} className="mt-2 h-11 w-full rounded-md border border-input bg-background px-3"><option value="">Choose a rate plan</option>{activePlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {plan.model.replaceAll("_", " ")} · {plan.basis.toLowerCase()} · {plan.currency}</option>)}</select></label><p className="mt-2 text-xs text-subtle">Price and model eligibility are checked by the server for these dates.</p>
              {selectedPlan?.optionalFees.length ? <fieldset className="mt-4"><legend className="text-sm font-medium">Optional services</legend><div className="mt-2 space-y-2">{selectedPlan.optionalFees.map((fee) => <label key={fee.code} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedFeeCodes.includes(fee.code)} onChange={(event) => { setSelectedFeeCodes((current) => event.target.checked ? [...current, fee.code] : current.filter((code) => code !== fee.code)); quote.reset(); }} />{fee.name}</label>)}</div></fieldset> : null}
              {selectedPlan?.cancellationSummary && <p className="mt-3 text-xs text-subtle">Cancellation: {selectedPlan.cancellationSummary}</p>}
              {selectedPlan?.depositRequired && <p role="alert" className="mt-3 text-sm text-destructive">This booking requires a deposit that online checkout cannot collect yet. Please contact the property to book.</p>}
            </div>}
            <div className="bg-card border border-hairline p-8">
              <div className="mb-4 font-display text-xl">Guest details</div>
              <div className="grid gap-4">
                <label className="block border-b border-foreground/60 pb-2">
                  <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Full name</span>
                  <input {...register("name")} className="mt-2 w-full bg-transparent outline-none font-display text-xl" />
                </label>
                {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
                <label className="block border-b border-foreground/60 pb-2">
                  <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Phone (for M-Pesa)</span>
                  <input {...register("phone")} placeholder="2547XXXXXXXX" className="mt-2 w-full bg-transparent outline-none font-display text-xl" />
                </label>
                {errors.phone && <p className="text-xs text-destructive">{errors.phone.message}</p>}
                <label className="block border-b border-foreground/60 pb-2">
                  <span className="text-[11px] tracking-[0.2em] uppercase text-subtle">Email</span>
                  <input type="email" {...register("email")} className="mt-2 w-full bg-transparent outline-none font-display text-xl" />
                </label>
                {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
              </div>
            </div>

            <button type="submit" disabled={publicPlans.isPending || publicPlans.isError || reserve.isPending || quote.isPending || confirmQuote.isPending || (activePlans.length > 0 && (!selectedPlan || selectedPlan.depositRequired))} className="btn-primary w-full disabled:opacity-50">
              {(reserve.isPending || quote.isPending || confirmQuote.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}
              {activePlans.length ? quote.data ? `Confirm reservation · ${quote.data.currency} ${Number(quote.data.total).toFixed(2)}` : "Get server quote" : "Confirm reservation"}
            </button>
            <p className="flex items-center justify-center gap-1.5 text-[11px] tracking-[0.2em] uppercase text-subtle">
              <ShieldCheck className="h-3 w-3" /> You'll pay via M-Pesa on the next screen
            </p>
          </form>

          <aside>
            <div className="bg-card border border-hairline overflow-hidden">
              <div className="border-b border-hairline p-6">
                <div className="eyebrow">{property.name}</div>
                <div className="font-display text-lg mt-1">{room.name}</div>
                <div className="mt-1 text-sm text-subtle">
                  {checkIn} → {checkOut} · {n} night{n > 1 ? "s" : ""}
                </div>
              </div>
              <div className="space-y-2 p-6 text-sm">
                {quote.data ? <>
                  {quote.data.rateBreakdown.map((line, index) => <Row key={`${index}-${line.description}`} label={line.description} value={`${quote.data!.currency} ${Number(line.amount).toFixed(2)}`} />)}
                  <div className="my-3 h-px bg-hairline" />
                  <Row label={<span className="font-medium">Server total</span>} value={<span className="font-display text-xl text-foreground">{quote.data.currency} {Number(quote.data.total).toFixed(2)}</span>} />
                  <p className="mt-2 text-xs text-subtle">Quote expires {new Date(quote.data.expiresAt).toLocaleTimeString()}. Confirming consumes this quote once.</p>
                </> : activePlans.length > 0 ? <p className="text-subtle">Choose the rate plan and request a server quote to see the exact total.</p> : <>
                <Row label={`${currency(basePrice)} × ${n} nights`} value={currency(total)} />
                <div className="my-3 h-px bg-hairline" />
                <Row
                  label={<span className="font-medium">Total</span>}
                  value={<span className="font-display text-xl text-foreground">{currency(total)}</span>}
                />
                </>}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </SiteShell>
  );
}

function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-subtle">{label}</span>
      <span>{value}</span>
    </div>
  );
}
