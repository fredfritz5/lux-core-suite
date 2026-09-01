import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Waves, X } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { getPoolCatalog, createPoolBooking, listMyPoolBookings, type GuestPoolBooking } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";

type CartLine = { kind: "ACTIVITY" | "CABANA" | "EQUIPMENT"; id: string; name: string; unitPrice: number; scheduledTime?: string };

const STATUS_LABEL: Record<GuestPoolBooking["status"], string> = {
  OPEN: "Requested",
  COMPLETED: "Awaiting payment",
  PAID: "Paid",
  CANCELLED: "Cancelled",
};

export const Route = createFileRoute("/account/pool")({
  head: () => ({ meta: [{ title: "Pool & Recreation | Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: PoolPage,
});

function PoolPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [scheduledTime, setScheduledTime] = useState("");

  const catalog = useQuery({ queryKey: ["guest", "pool", "catalog"], queryFn: getPoolCatalog, enabled: isReady });
  const bookings = useQuery({ queryKey: ["guest", "pool", "bookings"], queryFn: listMyPoolBookings, enabled: isReady });

  const submit = useMutation({
    mutationFn: () =>
      createPoolBooking({
        items: cart.map((c) => ({
          kind: c.kind,
          activityId: c.kind === "ACTIVITY" ? c.id : undefined,
          cabanaId: c.kind === "CABANA" ? c.id : undefined,
          equipmentItemId: c.kind === "EQUIPMENT" ? c.id : undefined,
          quantity: 1,
          scheduledTime: c.scheduledTime,
        })),
      }),
    onSuccess: () => {
      toast.success("Booking requested");
      setCart([]);
      queryClient.invalidateQueries({ queryKey: ["guest", "pool", "bookings"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not create that booking."),
  });

  if (isLoading || !isReady) {
    return (
      <SiteShell>
        <div className="grid h-screen place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      </SiteShell>
    );
  }

  const data = catalog.data;
  const bookingRows = bookings.data ?? [];
  const cartTotal = cart.reduce((sum, l) => sum + l.unitPrice, 0);

  const addActivity = (id: string, name: string, price: string) => {
    setCart((prev) => [...prev, { kind: "ACTIVITY", id, name, unitPrice: Number(price), scheduledTime: scheduledTime ? new Date(scheduledTime).toISOString() : undefined }]);
  };
  const addOther = (kind: "CABANA" | "EQUIPMENT", id: string, name: string, price: string) => {
    setCart((prev) => [...prev, { kind, id, name, unitPrice: Number(price) }]);
  };
  const removeFromCart = (index: number) => setCart((prev) => prev.filter((_, i) => i !== index));

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <Waves className="h-5 w-5 text-primary" />
          <div className="eyebrow">Pool &amp; Recreation</div>
        </div>
        <h1 className="display-lg mt-3">Reserve your spot by the water.</h1>

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <div>
            {catalog.isLoading || !data ? (
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            ) : (
              <div className="grid gap-8">
                {data.activities.length > 0 && (
                  <div>
                    <h2 className="font-display text-lg">Activities &amp; day passes</h2>
                    <div className="mt-3 grid gap-2">
                      <label className="text-xs text-subtle">
                        Session time (optional)
                        <input
                          type="datetime-local"
                          value={scheduledTime}
                          onChange={(e) => setScheduledTime(e.target.value)}
                          className="mt-1 block w-full border border-hairline bg-background px-2 py-1 text-sm"
                        />
                      </label>
                      {data.activities.map((a) => (
                        <div key={a.id} className="flex items-center justify-between border border-hairline bg-card p-3 text-sm">
                          <span>
                            {a.name} · {currency(Number(a.price))}
                          </span>
                          <button onClick={() => addActivity(a.id, a.name, a.price)} className="btn-ghost text-xs">
                            Add
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {data.cabanas.length > 0 && (
                  <div>
                    <h2 className="font-display text-lg">Cabanas</h2>
                    <div className="mt-3 grid gap-2">
                      {data.cabanas.map((c) => (
                        <div key={c.id} className="flex items-center justify-between border border-hairline bg-card p-3 text-sm">
                          <span>
                            {c.name} · {currency(Number(c.price))}
                          </span>
                          <button onClick={() => addOther("CABANA", c.id, c.name, c.price)} className="btn-ghost text-xs">
                            Add
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {data.equipment.length > 0 && (
                  <div>
                    <h2 className="font-display text-lg">Equipment rental</h2>
                    <div className="mt-3 grid gap-2">
                      {data.equipment.map((e) => (
                        <div key={e.id} className="flex items-center justify-between border border-hairline bg-card p-3 text-sm">
                          <span>
                            {e.name} · {currency(Number(e.rentalPrice))}
                          </span>
                          <button onClick={() => addOther("EQUIPMENT", e.id, e.name, e.rentalPrice)} className="btn-ghost text-xs">
                            Add
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {cart.length > 0 && (
              <div className="mt-8 bg-card border border-hairline p-6">
                <h3 className="font-display text-base">Your selection</h3>
                <div className="mt-3 grid gap-1.5">
                  {cart.map((line, i) => (
                    <div key={i} className="flex items-center justify-between text-sm">
                      <span>
                        {line.name}
                        {line.scheduledTime && ` @ ${new Date(line.scheduledTime).toLocaleString()}`}
                      </span>
                      <div className="flex items-center gap-2">
                        <span>{currency(line.unitPrice)}</span>
                        <button onClick={() => removeFromCart(i)} className="text-subtle hover:text-destructive">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                  <div className="mt-1 flex items-center justify-between border-t border-hairline pt-1.5 text-sm font-semibold">
                    <span>Total</span>
                    <span>{currency(cartTotal)}</span>
                  </div>
                </div>
                <button onClick={() => submit.mutate()} disabled={submit.isPending} className="btn-primary mt-4 justify-center">
                  {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request booking"}
                </button>
              </div>
            )}
          </div>

          <div>
            <h2 className="font-display text-xl">Your bookings</h2>
            <div className="mt-6">
              {bookings.isLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              ) : bookingRows.length === 0 ? (
                <p className="text-sm text-subtle">No bookings yet.</p>
              ) : (
                <ul className="divide-y divide-hairline border border-hairline">
                  {bookingRows.map((b) => (
                    <li key={b.id} className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-sm">
                          {b.items.map((i) => `${i.quantity}× ${i.activity?.name ?? i.cabana?.name ?? i.equipmentItem?.name ?? "Item"}`).join(", ")}
                        </div>
                        <span className="shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium bg-stone text-subtle">
                          {STATUS_LABEL[b.status]}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      </div>
    </SiteShell>
  );
}
