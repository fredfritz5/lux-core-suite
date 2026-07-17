import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, ShieldCheck } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
      <div className="grid h-96 place-items-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!room || !property || !checkIn || !checkOut) {
    return (
      <div className="mx-auto max-w-3xl px-6 py-32 text-center">
        <h1 className="font-display text-3xl">Nothing to check out</h1>
        <p className="mt-2 text-sm text-muted-foreground">Pick a room and dates first.</p>
      </div>
    );
  }

  const n = nights(checkIn, checkOut);
  const basePrice = Number(room.basePrice);
  const total = basePrice * n;

  return (
    <div className="mx-auto max-w-[1200px] px-6 py-12 md:px-10">
      <div className="text-eyebrow">Step 2 of 2</div>
      <h1 className="mt-2 font-display text-3xl font-medium tracking-tight md:text-4xl">
        Complete your reservation
      </h1>

      <div className="mt-10 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
        <form onSubmit={handleSubmit((v) => reserve.mutate(v))} className="space-y-6">
          <GlassPanel className="p-6">
            <div className="mb-4 font-display text-base font-medium">Guest details</div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1.5">
                <Label htmlFor="name">Full name</Label>
                <Input id="name" {...register("name")} />
                {errors.name && <p className="text-xs text-danger">{errors.name.message}</p>}
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label htmlFor="phone">Phone (for M-Pesa payment)</Label>
                <Input id="phone" placeholder="2547XXXXXXXX" {...register("phone")} />
                {errors.phone && <p className="text-xs text-danger">{errors.phone.message}</p>}
              </div>
              <div className="col-span-2 space-y-1.5">
                <Label htmlFor="email">Email (optional)</Label>
                <Input id="email" type="email" {...register("email")} />
                {errors.email && <p className="text-xs text-danger">{errors.email.message}</p>}
              </div>
            </div>
          </GlassPanel>

          <PrimaryButton type="submit" variant="gold" className="w-full" disabled={reserve.isPending}>
            {reserve.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirm reservation
          </PrimaryButton>
          <p className="flex items-center justify-center gap-1.5 text-[10px] uppercase tracking-widest text-muted-foreground">
            <ShieldCheck className="h-3 w-3" /> You'll pay via M-Pesa on the next screen
          </p>
        </form>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <GlassPanel strong className="overflow-hidden">
            <div className="border-b border-white/5 p-5">
              <div className="text-[10px] uppercase tracking-widest text-gold/80">{property.name}</div>
              <div className="font-display text-lg font-medium">{room.name}</div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {checkIn} → {checkOut} · {n} night{n > 1 ? "s" : ""}
              </div>
            </div>
            <div className="space-y-2 p-5 text-sm">
              <Row label={`${currency(basePrice)} × ${n} nights`} value={currency(total)} />
              <div className="my-3 h-px bg-white/5" />
              <Row
                label={<span className="font-medium">Total</span>}
                value={<span className="font-display text-xl text-foreground">{currency(total)}</span>}
              />
            </div>
          </GlassPanel>
        </aside>
      </div>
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
