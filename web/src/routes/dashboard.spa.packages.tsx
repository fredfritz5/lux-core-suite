import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Boxes, Loader2, Plus, Trash2, X } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { CardCheckoutDialog } from "@/components/payments/CardCheckoutDialog";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import {
  createPackage,
  deletePackage,
  listPackages,
  updatePackage,
  addPackageItem,
  removePackageItem,
  type SpaPackage,
} from "@/lib/api/spaPackages";
import { listTreatments } from "@/lib/api/spaTreatments";
import { listPackagePurchases, sellPackage } from "@/lib/api/spaAppointments";
import { listPayments } from "@/lib/api/payments";
import { currency } from "@/lib/format";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/dashboard/spa/packages")({
  head: () => ({ meta: [{ title: "Packages | Spa" }, { name: "robots", content: "noindex" }] }),
  component: PackagesPage,
});

function PackagesPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const queryClient = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const packages = useQuery({
    queryKey: ["spa", "packages", filterPropertyId],
    queryFn: listPackages,
    enabled: isReady,
  });
  const treatments = useQuery({
    queryKey: ["spa", "treatments", "", filterPropertyId],
    queryFn: () => listTreatments(),
    enabled: isReady,
  });
  const purchases = useQuery({
    queryKey: ["spa", "package-purchases", filterPropertyId],
    queryFn: listPackagePurchases,
    enabled: isReady,
  });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [sellPackageId, setSellPackageId] = useState("");
  const [sellGuestName, setSellGuestName] = useState("");
  const [sellGuestPhone, setSellGuestPhone] = useState("");
  const [sellMethod, setSellMethod] = useState<"CASH" | "CARD">("CASH");
  // SpaPackagePurchase has no status field at all (see
  // spaAppointmentService.sellPackage's own comment: the purchase row is
  // created up front, the same for CASH and CARD — only the payment
  // itself is pending), so there's nothing on the purchase to poll for
  // "paid" the way Bar/Kitchen/etc. poll their order's own status. Poll
  // the Payment ledger directly by the paymentId the CARD branch returned
  // instead.
  const [cardCheckout, setCardCheckout] = useState<{ url: string; paymentId: string } | null>(null);
  const cardPayment = useQuery({
    queryKey: ["payments", "spa", filterPropertyId],
    queryFn: () => listPayments(filterPropertyId, { businessUnitId: "spa" }),
    enabled: Boolean(cardCheckout),
  });
  const cardSettled = Boolean(
    cardCheckout && (cardPayment.data ?? []).some((p) => p.id === cardCheckout.paymentId && p.status === "COMPLETED"),
  );

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["spa", "packages"] });
  const invalidatePurchases = () => queryClient.invalidateQueries({ queryKey: ["spa", "package-purchases"] });
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const sell = useMutation({
    mutationFn: () =>
      sellPackage({
        packageId: sellPackageId,
        guestName: sellGuestName || undefined,
        guestPhone: sellGuestPhone || undefined,
        method: sellMethod,
      }),
    onSuccess: (data) => {
      if (data.paymentPending && data.checkoutUrl && data.paymentId) {
        setCardCheckout({ url: data.checkoutUrl, paymentId: data.paymentId });
        setSellPackageId("");
        setSellGuestName("");
        setSellGuestPhone("");
        return;
      }
      toast.success("Package sold");
      setSellPackageId("");
      setSellGuestName("");
      setSellGuestPhone("");
      invalidatePurchases();
    },
    onError,
  });

  const create = useMutation({
    mutationFn: () => createPackage({ name, description: description || undefined, price: Number(price) }),
    onSuccess: () => {
      toast.success("Package created");
      setName("");
      setDescription("");
      setPrice("");
      invalidate();
    },
    onError,
  });
  const toggleActive = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => updatePackage(id, { isActive }),
    onSuccess: invalidate,
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deletePackage(id),
    onSuccess: () => {
      toast.success("Package removed");
      invalidate();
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

  const rows = packages.data ?? [];
  const treatmentRows = treatments.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Spa · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3">
        <Boxes className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Packages</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">Bundle several treatments together at a package price: "Couples Retreat," "Full Day Spa," and so on.</p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="New package">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!name.trim() || !price) return;
              create.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Couples Retreat" className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Description (optional)</span>
              <input value={description} onChange={(e) => setDescription(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Package price</span>
              <input type="number" min={0} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <button type="submit" disabled={create.isPending || !name.trim() || !price} className="btn-primary justify-center disabled:opacity-50">
              {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Add package
            </button>
          </form>
        </Panel>

        <Panel title="Packages">
          {packages.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No packages yet. Add your first one.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {rows.map((pkg) => (
                <PackageRow
                  key={pkg.id}
                  pkg={pkg}
                  treatmentRows={treatmentRows}
                  onToggleActive={() => toggleActive.mutate({ id: pkg.id, isActive: !pkg.isActive })}
                  onDelete={() => remove.mutate(pkg.id)}
                  invalidate={invalidate}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_1.5fr]">
        <Panel title="Sell a package">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!sellPackageId) return;
              sell.mutate();
            }}
            className="grid gap-4 p-6"
          >
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Package</span>
              <select value={sellPackageId} onChange={(e) => setSellPackageId(e.target.value)} className="border border-hairline bg-background px-3 py-2">
                <option value="">Select a package…</option>
                {rows.filter((p) => p.isActive).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {currency(Number(p.price))}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest name (optional)</span>
              <input value={sellGuestName} onChange={(e) => setSellGuestName(e.target.value)} className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Guest phone (optional, links to guest record)</span>
              <input value={sellGuestPhone} onChange={(e) => setSellGuestPhone(e.target.value)} placeholder="254..." className="border border-hairline bg-background px-3 py-2" />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="text-subtle">Payment method</span>
              <select value={sellMethod} onChange={(e) => setSellMethod(e.target.value as "CASH" | "CARD")} className="border border-hairline bg-background px-3 py-2">
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
              </select>
            </label>
            <button type="submit" disabled={sell.isPending || !sellPackageId} className="btn-primary justify-center disabled:opacity-50">
              {sell.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Record sale
            </button>
          </form>
        </Panel>

        <Panel title="Package sales">
          {purchases.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (purchases.data ?? []).length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No packages sold yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {(purchases.data ?? []).map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-4 p-4">
                  <div>
                    <div className="font-medium">{p.package?.name ?? "Package"} · {p.guestName ?? p.guest?.name ?? "Walk-in"}</div>
                    <div className="text-[11px] text-subtle">
                      {new Date(p.purchasedAt).toLocaleString()} · {p.redemptionsRemaining} redemption{p.redemptionsRemaining === 1 ? "" : "s"} remaining
                    </div>
                  </div>
                  <span className="font-medium tabular-nums">{currency(Number(p.package?.price ?? 0))}</span>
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
            invalidatePurchases();
          }}
        />
      )}
    </OpsShell>
  );
}

function PackageRow({
  pkg,
  treatmentRows,
  onToggleActive,
  onDelete,
  invalidate,
}: {
  pkg: SpaPackage;
  treatmentRows: { id: string; name: string }[];
  onToggleActive: () => void;
  onDelete: () => void;
  invalidate: () => void;
}) {
  const [treatmentId, setTreatmentId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : "That action failed.");

  const addItem = useMutation({
    mutationFn: () => addPackageItem(pkg.id, { treatmentId, quantity: Number(quantity) || 1 }),
    onSuccess: () => {
      setTreatmentId("");
      setQuantity("1");
      invalidate();
    },
    onError,
  });
  const removeItem = useMutation({
    mutationFn: (itemId: string) => removePackageItem(pkg.id, itemId),
    onSuccess: invalidate,
    onError,
  });

  return (
    <div className="p-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="font-medium">{pkg.name}</div>
          <div className="text-[11px] text-subtle">
            {currency(Number(pkg.price))}
            {pkg.description ? ` · ${pkg.description}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onToggleActive}
            className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${
              pkg.isActive ? "bg-primary text-primary-foreground" : "bg-subtle/20 text-subtle"
            }`}
          >
            {pkg.isActive ? "Active" : "Inactive"}
          </button>
          <button onClick={onDelete} className="text-subtle hover:text-destructive">
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mt-3 pl-2">
        {pkg.items.length > 0 && (
          <div className="grid gap-1.5">
            {pkg.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between text-xs text-subtle">
                <span>
                  {item.quantity}× {item.treatment?.name ?? treatmentRows.find((t) => t.id === item.treatmentId)?.name ?? "Treatment"}
                </span>
                <button onClick={() => removeItem.mutate(item.id)} className="text-subtle hover:text-destructive">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="mt-2 flex items-center gap-2">
          <select value={treatmentId} onChange={(e) => setTreatmentId(e.target.value)} className="border border-hairline bg-background px-2 py-1 text-xs">
            <option value="">Add a treatment…</option>
            {treatmentRows.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={1}
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            className="w-14 border border-hairline bg-background px-2 py-1 text-xs"
          />
          <button
            onClick={() => treatmentId && addItem.mutate()}
            disabled={!treatmentId || addItem.isPending}
            className="btn-ghost text-xs disabled:opacity-40"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}
