import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { SiteHeader } from "@/components/guest/site-header";
import { SiteFooter } from "@/components/guest/site-footer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePropertyName } from "@/hooks/use-property-name";
import { listPublicProperties, listPublicRoomTypes, createPublicReservation } from "@/lib/api/public";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";

interface CheckoutSearch {
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
}

export const Route = createFileRoute("/_public/checkout")({
  head: () => ({ meta: [{ title: "Complete your reservation" }, { name: "robots", content: "noindex" }] }),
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
  email: z.union([z.literal(""), z.string().email()]).optional(),
});
type FormValues = z.infer<typeof schema>;

function nights(checkIn: string, checkOut: string) {
  const ms = new Date(checkOut).getTime() - new Date(checkIn).getTime();
  return Math.max(1, Math.round(ms / (1000 * 60 * 60 * 24)));
}

function Checkout() {
  const propertyName = usePropertyName();
  const { roomTypeId, checkIn, checkOut } = Route.useSearch();
  const navigate = useNavigate();

  const properties = useQuery({ queryKey: ["public", "properties"], queryFn: listPublicProperties });
  const roomTypes = useQuery({ queryKey: ["public", "room-types"], queryFn: listPublicRoomTypes });
  const room = roomTypes.data?.find((r) => r.id === roomTypeId);
  const property = properties.data?.[0];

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
        guest: { name: values.name, phone: values.phone, email: values.email || undefined },
        checkIn,
        checkOut,
      }),
    onSuccess: (reservation) => {
      navigate({ to: "/confirmation", search: { reservationId: reservation.id } });
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError && error.status === 409
          ? error.message
          : "Could not complete the reservation. Please try again.",
      );
    },
  });

  if (roomTypes.isLoading || properties.isLoading) {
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

  if (!room || !property || !checkIn || !checkOut) {
    return (
      <div className="min-h-screen bg-background">
        <SiteHeader propertyName={propertyName} />
        <div className="container-luxe py-32 text-center">
          <h1 className="display-2">Nothing to check out</h1>
          <p className="mt-2 text-sm text-muted-foreground">Pick a room and dates first.</p>
        </div>
        <SiteFooter propertyName={propertyName} />
      </div>
    );
  }

  const n = nights(checkIn, checkOut);
  const basePrice = Number(room.basePrice);
  const total = basePrice * n;

  return (
    <div className="min-h-screen bg-background">
      <SiteHeader propertyName={propertyName} />
      <div className="container-luxe pt-32 pb-24">
        <div className="eyebrow">Step 2 of 2</div>
        <h1 className="display-2 mt-2">Complete your reservation</h1>

        <div className="mt-10 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
          <form onSubmit={handleSubmit((v) => reserve.mutate(v))} className="space-y-6">
            <div className="bg-card border border-border p-6">
              <div className="mb-4 font-display text-lg">Guest details</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="name">Full name</Label>
                  <Input id="name" {...register("name")} />
                  {errors.name && <p className="text-xs text-destructive">{errors.name.message}</p>}
                </div>
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="phone">Phone (for M-Pesa payment)</Label>
                  <Input id="phone" placeholder="2547XXXXXXXX" {...register("phone")} />
                  {errors.phone && <p className="text-xs text-destructive">{errors.phone.message}</p>}
                </div>
                <div className="col-span-2 space-y-1.5">
                  <Label htmlFor="email">Email (optional)</Label>
                  <Input id="email" type="email" {...register("email")} />
                  {errors.email && <p className="text-xs text-destructive">{errors.email.message}</p>}
                </div>
              </div>
            </div>

            <button type="submit" className="btn-luxe w-full" disabled={reserve.isPending}>
              {reserve.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirm reservation
            </button>
            <p className="flex items-center justify-center gap-1.5 text-[10px] uppercase tracking-widest text-muted-foreground">
              <ShieldCheck className="h-3 w-3" /> You'll pay via M-Pesa on the next screen
            </p>
          </form>

          <aside className="lg:sticky lg:top-28 lg:self-start">
            <div className="glass-card shadow-luxe overflow-hidden">
              <div className="border-b border-border p-5">
                <div className="eyebrow !text-[10px]">{property.name}</div>
                <div className="font-display text-lg">{room.name}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  {checkIn} → {checkOut} · {n} night{n > 1 ? "s" : ""}
                </div>
              </div>
              <div className="space-y-2 p-5 text-sm">
                <Row label={`${currency(basePrice)} × ${n} nights`} value={currency(total)} />
                <div className="my-3 h-px bg-border" />
                <Row
                  label={<span className="font-medium">Total</span>}
                  value={<span className="font-display text-xl text-foreground">{currency(total)}</span>}
                />
              </div>
            </div>
          </aside>
        </div>
      </div>
      <SiteFooter propertyName={propertyName} />
    </div>
  );
}

function Row({ label, value }: { label: React.ReactNode; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}
