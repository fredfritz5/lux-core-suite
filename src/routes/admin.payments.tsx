import { useMemo, useState } from "react";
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
import { listPayments, payWithCash, payWithMpesa } from "@/lib/api/payments";
import { listReservations } from "@/lib/api/reservations";
import { ApiError } from "@/lib/api/client";
import type { PaymentStatus } from "@/lib/api/types";
import { currency, formatDate } from "@/lib/format";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/payments")({
  component: Payments,
});

const toneMap: Record<PaymentStatus, "emerald" | "amber" | "danger"> = {
  COMPLETED: "emerald",
  PENDING: "amber",
  FAILED: "danger",
};

const schema = z
  .object({
    reservationId: z.string().min(1, "Select a reservation"),
    method: z.enum(["CASH", "MPESA"]),
    amount: z
      .string()
      .min(1, "Amount is required")
      .refine((v) => Number(v) > 0, "Amount must be greater than zero"),
    phoneNumber: z.string().optional(),
  })
  .refine((data) => data.method !== "MPESA" || /^254\d{9}$/.test(data.phoneNumber ?? ""), {
    message: "Phone number must be in format 2547XXXXXXXX",
    path: ["phoneNumber"],
  });
type FormValues = z.infer<typeof schema>;

function RecordPaymentDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const reservations = useQuery({ queryKey: ["reservations"], queryFn: () => listReservations(), enabled: open });

  const active = useMemo(
    () => (reservations.data ?? []).filter((r) => r.status === "CONFIRMED" || r.status === "CHECKED_IN"),
    [reservations.data],
  );

  const {
    register,
    handleSubmit,
    control,
    watch,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { method: "CASH" } });

  const method = watch("method");

  const record = useMutation({
    mutationFn: (values: FormValues) =>
      values.method === "CASH"
        ? payWithCash(values.reservationId, { amount: Number(values.amount) })
        : payWithMpesa(values.reservationId, {
            amount: Number(values.amount),
            phoneNumber: values.phoneNumber!,
          }),
    onSuccess: (_, values) => {
      toast.success(
        values.method === "CASH"
          ? "Cash payment recorded"
          : "M-Pesa prompt sent to the guest's phone",
      );
      queryClient.invalidateQueries({ queryKey: ["payments"] });
      reset({ method: "CASH" });
      setOpen(false);
    },
    onError: (error) => {
      toast.error(error instanceof ApiError ? error.message : "Could not record the payment.");
    },
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> Record payment
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record payment</DialogTitle>
          <DialogDescription>
            Cash is recorded immediately. M-Pesa sends a real STK push to the guest's phone — the payment
            stays pending until they enter their PIN.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => record.mutate(v))} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Reservation</Label>
            <Controller
              control={control}
              name="reservationId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue placeholder="Select reservation" />
                  </SelectTrigger>
                  <SelectContent>
                    {active.map((r) => (
                      <SelectItem key={r.id} value={r.id}>
                        {r.guest?.name} · Room {r.room?.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
            {errors.reservationId && <p className="text-xs text-danger">{errors.reservationId.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label>Method</Label>
            <Controller
              control={control}
              name="method"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASH">Cash</SelectItem>
                    <SelectItem value="MPESA">M-Pesa</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="amount">Amount (KSh)</Label>
            <Input id="amount" type="number" step="0.01" {...register("amount")} />
            {errors.amount && <p className="text-xs text-danger">{errors.amount.message}</p>}
          </div>

          {method === "MPESA" && (
            <div className="space-y-1.5">
              <Label htmlFor="phoneNumber">Guest phone</Label>
              <Input id="phoneNumber" placeholder="2547XXXXXXXX" {...register("phoneNumber")} />
              {errors.phoneNumber && <p className="text-xs text-danger">{errors.phoneNumber.message}</p>}
            </div>
          )}

          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={record.isPending}>
              {record.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              {method === "MPESA" ? "Send STK push" : "Record cash payment"}
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Payments() {
  const { selectedPropertyId } = usePropertyContext();
  const payments = useQuery({
    queryKey: ["payments", selectedPropertyId],
    queryFn: () => listPayments(selectedPropertyId),
  });
  const all = payments.data ?? [];

  const totals = useMemo(
    () => ({
      completed: all.filter((p) => p.status === "COMPLETED").reduce((sum, p) => sum + Number(p.amount), 0),
      pending: all.filter((p) => p.status === "PENDING").length,
      failed: all.filter((p) => p.status === "FAILED").length,
    }),
    [all],
  );

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Finance"
        title="Payments"
        description="Every cash and M-Pesa transaction, in the order it happened."
        actions={<RecordPaymentDialog />}
      />

      <div className="grid gap-3 md:grid-cols-3">
        <GlassPanel className="p-5">
          <div className="text-eyebrow">Collected</div>
          <div className="mt-1 font-display text-2xl font-medium tabular-nums text-emerald">
            {currency(totals.completed)}
          </div>
        </GlassPanel>
        <GlassPanel className="p-5">
          <div className="text-eyebrow">Pending</div>
          <div className="mt-1 font-display text-2xl font-medium tabular-nums text-amber">{totals.pending}</div>
        </GlassPanel>
        <GlassPanel className="p-5">
          <div className="text-eyebrow">Failed</div>
          <div className="mt-1 font-display text-2xl font-medium tabular-nums text-danger">{totals.failed}</div>
        </GlassPanel>
      </div>

      <GlassPanel className="mt-8 overflow-hidden">
        {payments.isLoading ? (
          <div className="grid h-48 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : all.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted-foreground">No payments recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Room</th>
                  <th className="px-4 py-3">Method</th>
                  <th className="px-4 py-3">Receipt</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {all.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-white/5">
                    <td className="px-4 py-3 font-medium">{p.reservation?.guest?.name ?? "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">{p.reservation?.room?.label ?? "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">{p.method}</td>
                    <td className="px-4 py-3 font-mono text-[11px] text-muted-foreground">
                      {p.mpesaReceiptNumber ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(p.createdAt)}</td>
                    <td className="px-4 py-3">
                      <StatusPill tone={toneMap[p.status]}>{p.status}</StatusPill>
                    </td>
                    <td className="px-4 py-3 text-right font-display tabular-nums">{currency(p.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassPanel>
    </div>
  );
}
