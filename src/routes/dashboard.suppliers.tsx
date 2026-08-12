import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Truck } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { PropertySwitcher } from "@/components/ops/PropertySwitcher";
import { useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider, usePropertyContext } from "@/hooks/use-property-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createPurchaseOrder,
  createSupplier,
  listPurchaseOrders,
  listSuppliers,
  markOrdered,
  markPaid,
  markReceived,
} from "@/lib/api/suppliers";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import type { PurchaseOrderStatus, SupplierCategory } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/suppliers")({
  head: () => ({ meta: [{ title: "Suppliers — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => (
    <PropertyProvider>
      <SuppliersPage />
    </PropertyProvider>
  ),
});

const PO_TONE: Record<PurchaseOrderStatus, string> = {
  REQUESTED: "bg-primary/15 text-primary",
  ORDERED: "bg-ink text-white",
  RECEIVED: "bg-primary text-primary-foreground",
  PAID: "bg-hairline text-subtle",
};

function SuppliersPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: listSuppliers, enabled: isReady });
  const purchaseOrders = useQuery({
    queryKey: ["purchase-orders", filterPropertyId],
    queryFn: () => listPurchaseOrders(filterPropertyId),
    enabled: isReady,
  });

  const invalidatePOs = () => queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doMarkOrdered = useMutation({ mutationFn: markOrdered, onSuccess: invalidatePOs, onError });
  const doMarkReceived = useMutation({
    mutationFn: markReceived,
    onSuccess: invalidatePOs,
    onError,
  });
  const doMarkPaid = useMutation({ mutationFn: markPaid, onSuccess: invalidatePOs, onError });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell
      brand="Hospitality"
      role={`Property Admin · ${user!.email}`}
      items={[]}
      navRole={user!.role}
    >
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Truck className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Suppliers</h1>
        </div>
        <div className="flex items-center gap-3">
          <PropertySwitcher />
          <NewSupplierDialog
            onCreated={() => queryClient.invalidateQueries({ queryKey: ["suppliers"] })}
          />
          {filterPropertyId && (
            <NewPurchaseOrderDialog
              supplierIds={(suppliers.data ?? []).map((s) => s.id)}
              propertyId={filterPropertyId}
              onCreated={invalidatePOs}
            />
          )}
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Vendors and every purchase order, from request through payment.
      </p>

      <div className="mt-8 grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-1">
          <Panel title="Suppliers">
            {suppliers.isLoading ? (
              <div className="grid h-32 place-items-center">
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              </div>
            ) : (suppliers.data ?? []).length === 0 ? (
              <p className="p-6 text-sm text-subtle">No suppliers yet.</p>
            ) : (
              <div className="divide-y divide-hairline">
                {(suppliers.data ?? []).map((s) => (
                  <div key={s.id} className="p-4">
                    <div className="text-sm font-medium">{s.name}</div>
                    <div className="text-[11px] text-subtle">
                      {s.category} {s.phone ? `· ${s.phone}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="xl:col-span-2">
          <Panel title="Purchase orders">
            {purchaseOrders.isLoading ? (
              <div className="grid h-32 place-items-center">
                <Loader2 className="h-5 w-5 animate-spin text-subtle" />
              </div>
            ) : (purchaseOrders.data ?? []).length === 0 ? (
              <p className="p-6 text-sm text-subtle">No purchase orders yet.</p>
            ) : (
              <div className="divide-y divide-hairline">
                {(purchaseOrders.data ?? []).map((po) => (
                  <div key={po.id} className="flex items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{po.description}</div>
                      <div className="mt-0.5 text-[11px] text-subtle">
                        {po.supplier?.name} · {new Date(po.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <span className="font-semibold tabular-nums">
                        {currency(Number(po.amount))}
                      </span>
                      <span
                        className={`px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${PO_TONE[po.status]}`}
                      >
                        {po.status}
                      </span>
                      {po.status === "REQUESTED" && (
                        <button
                          onClick={() => doMarkOrdered.mutate(po.id)}
                          className="btn-ghost text-xs"
                        >
                          Mark ordered
                        </button>
                      )}
                      {po.status === "ORDERED" && (
                        <button
                          onClick={() => doMarkReceived.mutate(po.id)}
                          className="btn-ghost text-xs"
                        >
                          Mark received
                        </button>
                      )}
                      {po.status === "RECEIVED" && (
                        <button
                          onClick={() => doMarkPaid.mutate(po.id)}
                          className="btn-primary text-xs"
                        >
                          Mark paid
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </OpsShell>
  );
}

function NewSupplierDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] = useState<SupplierCategory>("OTHER");

  const create = useMutation({
    mutationFn: () =>
      createSupplier({ name, phone: phone || undefined, email: email || undefined, category }),
    onSuccess: () => {
      toast.success("Supplier added");
      onCreated();
      setOpen(false);
      setName("");
      setPhone("");
      setEmail("");
      setCategory("OTHER");
    },
    onError: () => toast.error("Could not add the supplier."),
  });

  const submit = () => {
    if (!name.trim()) {
      toast.error("Supplier name is required.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-ghost text-sm">
        <Plus className="h-4 w-4" /> Supplier
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New supplier</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Vendors you order supplies, linen, or maintenance from.
        </p>
        <div className="grid gap-4">
          <div>
            <Label>Name</Label>
            <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label>Phone</Label>
              <Input
                className="mt-1.5"
                placeholder="2547XXXXXXXX"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <div>
              <Label>Email</Label>
              <Input
                type="email"
                className="mt-1.5"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <div>
            <Label>Category</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as SupplierCategory)}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="FOOD">Food</SelectItem>
                <SelectItem value="LINEN">Linen</SelectItem>
                <SelectItem value="MAINTENANCE">Maintenance</SelectItem>
                <SelectItem value="OTHER">Other</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Add supplier"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function NewPurchaseOrderDialog({
  supplierIds,
  propertyId,
  onCreated,
}: {
  supplierIds: string[];
  propertyId: string;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");

  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: listSuppliers, enabled: open });
  const options = (suppliers.data ?? []).filter((s) => supplierIds.includes(s.id));

  const create = useMutation({
    mutationFn: () =>
      createPurchaseOrder({ propertyId, supplierId, description, amount: Number(amount) }),
    onSuccess: () => {
      toast.success("Purchase order created");
      onCreated();
      setOpen(false);
      setSupplierId("");
      setDescription("");
      setAmount("");
    },
    onError: () => toast.error("Could not create the purchase order."),
  });

  const submit = () => {
    if (!supplierId || !description.trim() || !amount || Number(amount) <= 0) {
      toast.error("Fill in supplier, description, and a valid amount.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Purchase order
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">New purchase order</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Tracks a restock or order from request through payment.
        </p>
        <div className="grid gap-4">
          <div>
            <Label>Supplier</Label>
            <Select value={supplierId} onValueChange={setSupplierId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue
                  placeholder={options.length ? "Select supplier" : "Add a supplier first"}
                />
              </SelectTrigger>
              <SelectContent>
                {options.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Description</Label>
            <Input
              className="mt-1.5"
              placeholder="Weekly vegetable restock"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <Label>Amount (KSh)</Label>
            <Input
              type="number"
              step="0.01"
              className="mt-1.5"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
          <button
            onClick={submit}
            disabled={create.isPending}
            className="btn-primary mt-2 justify-center"
          >
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Create order"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
