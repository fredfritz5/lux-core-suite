import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, ShoppingBag } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { listRetailSales, sellRetailProduct } from "@/lib/api/spaAppointments";
import { listInventoryItems } from "@/lib/api/inventory";
import { listPayments } from "@/lib/api/payments";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

// EPIC 1 gap-closure — Spa's first Retail Sales page: oils, creams, gift
// sets sold at the spa counter, distinct from a treatment/appointment
// sale. Decrements the same Inventory ledger every other BU's stock
// movements use (see recordMovement in inventoryService.ts), scoped to
// items tagged businessUnitId="spa".

export const Route = createFileRoute("/dashboard/spa/retail-sales")({
  head: () => ({ meta: [{ title: "Retail Sales | Spa" }, { name: "robots", content: "noindex" }] }),
  component: RetailSalesPage,
});

function RetailSalesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();

  const items = useQuery({
    queryKey: ["inventory-items", "spa", filterPropertyId],
    queryFn: () => listInventoryItems({ businessUnitId: "spa", propertyId: filterPropertyId }),
    enabled: isReady,
  });
  const sales = useQuery({
    queryKey: ["spa", "retail-sales", filterPropertyId],
    queryFn: listRetailSales,
    enabled: isReady,
  });

  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const [inventoryItemId, setInventoryItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unitPrice, setUnitPrice] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [method, setMethod] = useState<"CASH" | "CARD">("CASH");
  // SpaRetailSale has no status field at all (see
  // spaAppointmentService.sellRetailProduct's own comment: the sale row
  // and inventory decrement both happen up front, the same for CASH and
  // CARD — only the payment itself is pending), so there's nothing on the
  // sale to poll for "paid" the way Bar/Kitchen/etc. poll their order's
  // own status. Poll the Payment ledger directly by the paymentId the
  // CARD branch returned instead.
  const [cardCheckout, setCardCheckout] = useState<{ url: string; paymentId: string } | null>(null);
  const cardPayment = useQuery({
    queryKey: ["payments", "spa", filterPropertyId],
    queryFn: () => listPayments(filterPropertyId, { businessUnitId: "spa" }),
    enabled: Boolean(cardCheckout),
  });
  const cardSettled = Boolean(
    cardCheckout && (cardPayment.data ?? []).some((p) => p.id === cardCheckout.paymentId && p.status === "COMPLETED"),
  );

  const invalidateSales = () => {
    queryClient.invalidateQueries({ queryKey: ["spa", "retail-sales"] });
    queryClient.invalidateQueries({ queryKey: ["inventory-items", "spa"] });
  };

  const sell = useMutation({
    mutationFn: () =>
      sellRetailProduct({
        inventoryItemId,
        quantity: Number(quantity) || 1,
        unitPrice: Number(unitPrice),
        guestName: guestName || undefined,
        guestPhone: guestPhone || undefined,
        method,
      }),
    onSuccess: (data) => {
      if (data.paymentPending && data.checkoutUrl && data.paymentId) {
        setCardCheckout({ url: data.checkoutUrl, paymentId: data.paymentId });
        setInventoryItemId("");
        setQuantity("1");
        setUnitPrice("");
        setGuestName("");
        setGuestPhone("");
        return;
      }
      toast.success("Sale recorded");
      setInventoryItemId("");
      setQuantity("1");
      setUnitPrice("");
      setGuestName("");
      setGuestPhone("");
      invalidateSales();
    },
    onError,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const itemRows = items.data ?? [];
  const saleRows = sales.data ?? [];
  const selectedItem = itemRows.find((i) => i.id === inventoryItemId);

  return (
    <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <ShoppingBag className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Retail Sales</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Oils, creams, and gift sets sold at the counter. Decrements the same stock ledger as every other sale. Add products under Inventory first.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New sale">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!inventoryItemId || !unitPrice) return;
              sell.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Product</span>
              <select
                value={inventoryItemId}
                onChange={(e) => {
                  setInventoryItemId(e.target.value);
                }}
                className="border border-hairline bg-background px-3 py-2"
              >
                <option value="">Select a product…</option>
                {itemRows.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} · {Number(i.currentQuantity)} {i.unit} in stock
                  </option>
                ))}
              </select>
              {itemRows.length === 0 && (
                <span className="text-[11px] text-subtle">No products tagged for Spa yet. Add one under Inventory with Business Unit set to Spa.</span>
              )}
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Quantity</span>
              <input
                type="number"
                min={1}
                max={selectedItem ? Number(selectedItem.currentQuantity) : undefined}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="border border-hairline bg-background px-3 py-2"
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Unit price</span>
              <input type="number" min={0} step="0.01" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest name (optional)</span>
              <input value={guestName} onChange={(e) => setGuestName(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest phone (optional, links to guest record)</span>
              <input value={guestPhone} onChange={(e) => setGuestPhone(e.target.value)} placeholder="254..." className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Payment method</span>
              <select value={method} onChange={(e) => setMethod(e.target.value as "CASH" | "CARD")} className="border border-hairline bg-background px-3 py-2">
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
              </select>
            </label>
            <button type="submit" disabled={sell.isPending || !inventoryItemId || !unitPrice} className="btn-primary justify-center disabled:opacity-50">
              {sell.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Record sale
            </button>
          </form>
        </Panel>

        <Panel title="Recent sales">
          {sales.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : saleRows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No retail sales yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {saleRows.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">
                      {Number(s.quantity)}× {s.inventoryItem?.name ?? "Product"} · {s.guestName ?? s.guest?.name ?? "Walk-in"}
                    </div>
                    <div className="text-[11px] text-subtle">{new Date(s.createdAt).toLocaleString()}</div>
                  </div>
                  <span className="font-medium tabular-nums">{currency(Number(s.unitPrice) * Number(s.quantity))}</span>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      {cardCheckout && (
        <CardCheckoutDialog
          checkoutUrl={cardCheckout.url}
          settled={cardSettled}
          onPoll={() => {
            cardPayment.refetch();
          }}
          onClose={() => {
            setCardCheckout(null);
            invalidateSales();
          }}
        />
      )}
    </OpsShell>
  );
}
