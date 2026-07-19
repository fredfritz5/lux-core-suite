import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { GlassPanel } from "@/components/hospitality/glass-panel";
import { PageHeader } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { StatusPill } from "@/components/hospitality/status-pill";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
import { currency, formatDate } from "@/lib/format";
import type { PurchaseOrderStatus } from "@/lib/api/types";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/suppliers")({
  component: Suppliers,
});

const supplierSchema = z.object({
  name: z.string().min(1, "Name is required"),
  phone: z.string().optional(),
  email: z.union([z.literal(""), z.string().email()]).optional(),
  category: z.enum(["FOOD", "LINEN", "MAINTENANCE", "OTHER"]),
});
type SupplierForm = z.infer<typeof supplierSchema>;

function NewSupplierDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<SupplierForm>({ resolver: zodResolver(supplierSchema), defaultValues: { category: "OTHER" } });

  const create = useMutation({
    mutationFn: (v: SupplierForm) =>
      createSupplier({ name: v.name, phone: v.phone || undefined, email: v.email || undefined, category: v.category }),
    onSuccess: () => {
      toast.success("Supplier added");
      queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      reset({ category: "OTHER" });
      setOpen(false);
    },
    onError: () => toast.error("Could not add the supplier."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="ghost" size="sm">
          <Plus className="h-3.5 w-3.5" /> Supplier
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New supplier</DialogTitle>
          <DialogDescription>Vendors you order supplies, linen, or maintenance from.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="s-name">Name</Label>
            <Input id="s-name" {...register("name")} />
            {errors.name && <p className="text-xs text-danger">{errors.name.message}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="s-phone">Phone</Label>
              <Input id="s-phone" placeholder="2547XXXXXXXX" {...register("phone")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="s-email">Email</Label>
              <Input id="s-email" type="email" {...register("email")} />
              {errors.email && <p className="text-xs text-danger">{errors.email.message}</p>}
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="FOOD">Food</SelectItem>
                    <SelectItem value="LINEN">Linen</SelectItem>
                    <SelectItem value="MAINTENANCE">Maintenance</SelectItem>
                    <SelectItem value="OTHER">Other</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Add supplier
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const poSchema = z.object({
  supplierId: z.string().min(1, "Select a supplier"),
  description: z.string().min(1, "Describe what's being ordered"),
  amount: z.string().min(1, "Amount is required").refine((v) => Number(v) > 0, "Must be greater than zero"),
});
type PoForm = z.infer<typeof poSchema>;

function NewPurchaseOrderDialog({ supplierIds, propertyId }: { supplierIds: string[]; propertyId: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: listSuppliers, enabled: open });
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<PoForm>({ resolver: zodResolver(poSchema) });

  const create = useMutation({
    mutationFn: (v: PoForm) => createPurchaseOrder({ ...v, propertyId, amount: Number(v.amount) }),
    onSuccess: () => {
      toast.success("Purchase order created");
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      reset();
      setOpen(false);
    },
    onError: () => toast.error("Could not create the purchase order."),
  });

  const options = (suppliers.data ?? []).filter((s) => supplierIds.includes(s.id));

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> Purchase order
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New purchase order</DialogTitle>
          <DialogDescription>Tracks a restock or order from request through payment.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Supplier</Label>
            <Controller
              control={control}
              name="supplierId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue placeholder={options.length ? "Select supplier" : "Add a supplier first"} />
                  </SelectTrigger>
                  <SelectContent>
                    {options.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.supplierId && <p className="text-xs text-danger">{errors.supplierId.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-description">Description</Label>
            <Input id="po-description" placeholder="Weekly vegetable restock" {...register("description")} />
            {errors.description && <p className="text-xs text-danger">{errors.description.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="po-amount">Amount (KSh)</Label>
            <Input id="po-amount" type="number" step="0.01" {...register("amount")} />
            {errors.amount && <p className="text-xs text-danger">{errors.amount.message}</p>}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Create order
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const poTone: Record<PurchaseOrderStatus, "amber" | "gold" | "emerald" | "muted"> = {
  REQUESTED: "amber",
  ORDERED: "gold",
  RECEIVED: "emerald",
  PAID: "muted",
};

function Suppliers() {
  const queryClient = useQueryClient();
  const { selectedPropertyId } = usePropertyContext();
  const suppliers = useQuery({ queryKey: ["suppliers"], queryFn: listSuppliers });
  const purchaseOrders = useQuery({
    queryKey: ["purchase-orders", selectedPropertyId],
    queryFn: () => listPurchaseOrders(selectedPropertyId),
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
  const onError = (error: unknown) =>
    toast.error(error instanceof Error ? error.message : "That action failed. Please try again.");

  const doMarkOrdered = useMutation({ mutationFn: markOrdered, onSuccess: invalidate, onError });
  const doMarkReceived = useMutation({ mutationFn: markReceived, onSuccess: invalidate, onError });
  const doMarkPaid = useMutation({ mutationFn: markPaid, onSuccess: invalidate, onError });

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Finance"
        title="Suppliers"
        description="Vendors and every purchase order, from request through payment."
        actions={
          <>
            <NewSupplierDialog />
            {selectedPropertyId && (
              <NewPurchaseOrderDialog
                supplierIds={(suppliers.data ?? []).map((s) => s.id)}
                propertyId={selectedPropertyId}
              />
            )}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-3">
        <GlassPanel className="overflow-hidden xl:col-span-1">
          <div className="border-b border-white/5 p-5">
            <div className="text-eyebrow">Vendors</div>
            <h2 className="mt-1 font-display text-lg font-medium">Suppliers</h2>
          </div>
          {suppliers.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (suppliers.data ?? []).length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No suppliers yet.</p>
          ) : (
            <div className="divide-y divide-white/5">
              {(suppliers.data ?? []).map((s) => (
                <div key={s.id} className="p-4">
                  <div className="text-sm font-medium">{s.name}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {s.category} {s.phone ? `· ${s.phone}` : ""}
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>

        <GlassPanel className="overflow-hidden xl:col-span-2">
          <div className="border-b border-white/5 p-5">
            <div className="text-eyebrow">Procurement</div>
            <h2 className="mt-1 font-display text-lg font-medium">Purchase orders</h2>
          </div>
          {purchaseOrders.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (purchaseOrders.data ?? []).length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No purchase orders yet.</p>
          ) : (
            <div className="divide-y divide-white/5">
              {(purchaseOrders.data ?? []).map((po) => (
                <div key={po.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{po.description}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {po.supplier?.name} · {formatDate(po.createdAt)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="font-display tabular-nums">{currency(po.amount)}</span>
                    <StatusPill tone={poTone[po.status]}>{po.status}</StatusPill>
                    {po.status === "REQUESTED" && (
                      <PrimaryButton variant="ghost" size="sm" onClick={() => doMarkOrdered.mutate(po.id)}>
                        Mark ordered
                      </PrimaryButton>
                    )}
                    {po.status === "ORDERED" && (
                      <PrimaryButton variant="ghost" size="sm" onClick={() => doMarkReceived.mutate(po.id)}>
                        Mark received
                      </PrimaryButton>
                    )}
                    {po.status === "RECEIVED" && (
                      <PrimaryButton variant="emerald" size="sm" onClick={() => doMarkPaid.mutate(po.id)}>
                        Mark paid
                      </PrimaryButton>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </GlassPanel>
      </div>
    </div>
  );
}
