import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Shirt, X } from "lucide-react";
import { SiteShell } from "@/components/site/SiteShell";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useRequireGuestAuth } from "@/hooks/use-guest-auth";
import { getLaundryServicesCatalog, createLaundryServicesOrder, listMyLaundryServicesOrders, type GuestLaundryOrder } from "@/lib/api/guest-portal";
import { ApiError } from "@/lib/api/client";
import { currency } from "@/lib/format";

type CartLine = { serviceId: string; name: string; unitPrice: number; quantity: number };

const STATUS_LABEL: Record<GuestLaundryOrder["status"], string> = {
  REQUESTED: "Requested",
  RECEIVED: "Collected by staff",
  INSPECTION: "In progress",
  SORTING: "In progress",
  WASHING: "In progress",
  DRYING: "In progress",
  IRONING: "In progress",
  FOLDING: "In progress",
  QUALITY_CHECK: "In progress",
  READY: "Ready",
  COLLECTED: "Collected",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export const Route = createFileRoute("/account/laundry-services")({
  head: () => ({ meta: [{ title: "Laundry — Guest Portal" }, { name: "robots", content: "noindex" }] }),
  component: LaundryServicesPage,
});

function LaundryServicesPage() {
  const { isLoading, isReady } = useRequireGuestAuth();
  const queryClient = useQueryClient();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [serviceToAdd, setServiceToAdd] = useState("");
  const [notes, setNotes] = useState("");

  const catalog = useQuery({ queryKey: ["guest", "laundry-services", "catalog"], queryFn: getLaundryServicesCatalog, enabled: isReady });
  const orders = useQuery({ queryKey: ["guest", "laundry-services", "orders"], queryFn: listMyLaundryServicesOrders, enabled: isReady });

  const submit = useMutation({
    mutationFn: () => createLaundryServicesOrder({ notes: notes || undefined, items: cart.map((c) => ({ serviceId: c.serviceId, quantity: c.quantity })) }),
    onSuccess: () => {
      toast.success("Pickup requested — billed to your room");
      setCart([]);
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["guest", "laundry-services", "orders"] });
    },
    onError: (error: unknown) => toast.error(error instanceof ApiError ? error.message : "Could not send that request."),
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

  const serviceRows = catalog.data ?? [];
  const orderRows = orders.data ?? [];
  const cartTotal = cart.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);

  const addToCart = () => {
    if (!serviceToAdd) return;
    const svc = serviceRows.find((s) => s.id === serviceToAdd);
    if (!svc) return;
    setCart((prev) => [...prev, { serviceId: svc.id, name: svc.name, unitPrice: Number(svc.price), quantity: 1 }]);
    setServiceToAdd("");
  };
  const removeFromCart = (index: number) => setCart((prev) => prev.filter((_, i) => i !== index));

  return (
    <SiteShell>
      <div className="pt-32 pb-24 container-page">
        <div className="flex items-center gap-3">
          <Shirt className="h-5 w-5 text-primary" />
          <div className="eyebrow">Laundry</div>
        </div>
        <h1 className="display-lg mt-3">Send it down, get it back pressed.</h1>

        <div className="mt-12 grid gap-10 lg:grid-cols-2">
          <div className="bg-card border border-hairline p-8">
            <h2 className="font-display text-xl">New pickup</h2>
            <div className="mt-6 grid gap-4">
              <div>
                <Label>Items</Label>
                <div className="mt-1.5 flex items-center gap-2">
                  <select value={serviceToAdd} onChange={(e) => setServiceToAdd(e.target.value)} className="flex-1 border border-hairline bg-background px-3 py-2 text-sm">
                    <option value="">Select a service…</option>
                    {serviceRows.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} — {currency(Number(s.price))}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={addToCart} disabled={!serviceToAdd} className="btn-ghost text-xs disabled:opacity-40">
                    Add
                  </button>
                </div>
                {cart.length > 0 && (
                  <div className="mt-3 grid gap-1.5">
                    {cart.map((line, i) => (
                      <div key={i} className="flex items-center justify-between text-sm">
                        <span>{line.name}</span>
                        <div className="flex items-center gap-2">
                          <span>{currency(line.unitPrice * line.quantity)}</span>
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
                )}
              </div>
              <div>
                <Label>Notes (optional)</Label>
                <Textarea className="mt-1.5" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Please use fragrance-free detergent" />
              </div>
              <button
                onClick={() => {
                  if (cart.length === 0) {
                    toast.error("Add at least one item.");
                    return;
                  }
                  submit.mutate();
                }}
                disabled={submit.isPending}
                className="btn-primary mt-2 justify-center"
              >
                {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request pickup"}
              </button>
            </div>
          </div>

          <div>
            <h2 className="font-display text-xl">Your orders</h2>
            <div className="mt-6">
              {orders.isLoading ? (
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              ) : orderRows.length === 0 ? (
                <p className="text-sm text-subtle">No orders yet.</p>
              ) : (
                <ul className="divide-y divide-hairline border border-hairline">
                  {orderRows.map((o) => (
                    <li key={o.id} className="p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="font-medium text-sm">{o.items.map((i) => `${i.quantity}× ${i.service?.name ?? "Item"}`).join(", ")}</div>
                          <div className="mt-1 text-[11px] text-subtle">{new Date(o.createdAt).toLocaleString()}</div>
                        </div>
                        <span className="shrink-0 px-2 py-1 text-[10px] uppercase tracking-wide font-medium bg-stone text-subtle">
                          {STATUS_LABEL[o.status]}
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
