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
import { createExpense, getAccountingSummary, getRevenueByDepartment, listExpenses } from "@/lib/api/accounting";
import { currency, formatDate } from "@/lib/format";
import { usePropertyContext } from "@/hooks/use-property-context";

export const Route = createFileRoute("/admin/accounting")({
  component: Accounting,
});

const schema = z.object({
  category: z.enum(["SUPPLIES", "UTILITIES", "PAYROLL", "MAINTENANCE", "OTHER"]),
  description: z.string().min(1, "Describe the expense"),
  amount: z.string().min(1, "Amount is required").refine((v) => Number(v) > 0, "Must be greater than zero"),
});
type FormValues = z.infer<typeof schema>;

function NewExpenseDialog({ propertyId }: { propertyId: string }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { category: "SUPPLIES" } });

  const create = useMutation({
    mutationFn: (v: FormValues) => createExpense({ ...v, propertyId, amount: Number(v.amount) }),
    onSuccess: () => {
      toast.success("Expense recorded");
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
      queryClient.invalidateQueries({ queryKey: ["accounting", "summary"] });
      reset({ category: "SUPPLIES" });
      setOpen(false);
    },
    onError: () => toast.error("Could not record the expense."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <PrimaryButton variant="emerald" size="sm">
          <Plus className="h-3.5 w-3.5" /> New expense
        </PrimaryButton>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record expense</DialogTitle>
          <DialogDescription>Money going out — supplies, utilities, payroll, maintenance.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit((v) => create.mutate(v))} className="space-y-4">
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
                    <SelectItem value="SUPPLIES">Supplies</SelectItem>
                    <SelectItem value="UTILITIES">Utilities</SelectItem>
                    <SelectItem value="PAYROLL">Payroll</SelectItem>
                    <SelectItem value="MAINTENANCE">Maintenance</SelectItem>
                    <SelectItem value="OTHER">Other</SelectItem>
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-description">Description</Label>
            <Input id="e-description" {...register("description")} />
            {errors.description && <p className="text-xs text-danger">{errors.description.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="e-amount">Amount (KSh)</Label>
            <Input id="e-amount" type="number" step="0.01" {...register("amount")} />
            {errors.amount && <p className="text-xs text-danger">{errors.amount.message}</p>}
          </div>
          <DialogFooter>
            <PrimaryButton type="submit" variant="emerald" disabled={create.isPending}>
              {create.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Record expense
            </PrimaryButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Accounting() {
  const { selectedPropertyId } = usePropertyContext();
  const summary = useQuery({
    queryKey: ["accounting", "summary", selectedPropertyId],
    queryFn: () => getAccountingSummary(selectedPropertyId),
    enabled: Boolean(selectedPropertyId),
  });
  const expenses = useQuery({
    queryKey: ["expenses", selectedPropertyId],
    queryFn: () => listExpenses(selectedPropertyId),
    enabled: Boolean(selectedPropertyId),
  });
  const byDepartment = useQuery({
    queryKey: ["accounting", "revenue-by-department", selectedPropertyId],
    queryFn: () => getRevenueByDepartment(selectedPropertyId),
    enabled: Boolean(selectedPropertyId),
  });

  return (
    <div className="mx-auto max-w-[1600px] px-6 py-8 md:px-10">
      <PageHeader
        eyebrow="Finance"
        title="Accounting"
        description="Revenue collected, money spent, and the difference."
        actions={selectedPropertyId && <NewExpenseDialog propertyId={selectedPropertyId} />}
      />

      {summary.isLoading || !summary.data ? (
        <div className="grid h-32 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          <GlassPanel className="p-5">
            <div className="text-eyebrow">Total revenue</div>
            <div className="mt-1 font-display text-2xl font-medium tabular-nums text-emerald">
              {currency(summary.data.totalRevenue)}
            </div>
          </GlassPanel>
          <GlassPanel className="p-5">
            <div className="text-eyebrow">Total expenses</div>
            <div className="mt-1 font-display text-2xl font-medium tabular-nums text-danger">
              {currency(summary.data.totalExpenses)}
            </div>
          </GlassPanel>
          <GlassPanel className={summary.data.netIncome >= 0 ? "border-l-2 border-l-emerald p-5" : "border-l-2 border-l-danger p-5"}>
            <div className="text-eyebrow">Net income</div>
            <div className="mt-1 font-display text-2xl font-medium tabular-nums">
              {currency(summary.data.netIncome)}
            </div>
          </GlassPanel>
        </div>
      )}

      <GlassPanel className="mt-8 overflow-hidden">
        <div className="border-b border-border p-5">
          <div className="text-eyebrow">By department</div>
          <h2 className="mt-1 font-display text-lg font-medium">Revenue billed</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            What each department has charged for real stays and orders — not the same as revenue
            collected above, since a guest can be billed before they've paid.
          </p>
        </div>
        {byDepartment.isLoading || !byDepartment.data ? (
          <div className="grid h-24 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-px bg-border md:grid-cols-4">
            {(
              [
                ["Room", byDepartment.data.room],
                ["Kitchen", byDepartment.data.kitchen],
                ["Laundry", byDepartment.data.laundry],
                ["Facilities", byDepartment.data.facilities],
              ] as const
            ).map(([label, amount]) => (
              <div key={label} className="bg-card p-5">
                <div className="text-eyebrow">{label}</div>
                <div className="mt-1 font-display text-lg font-medium tabular-nums">{currency(amount)}</div>
              </div>
            ))}
          </div>
        )}
      </GlassPanel>

      <GlassPanel className="mt-6 overflow-hidden">
        <div className="border-b border-border p-5">
          <div className="text-eyebrow">Ledger</div>
          <h2 className="mt-1 font-display text-lg font-medium">Expenses</h2>
        </div>
        {expenses.isLoading ? (
          <div className="grid h-32 place-items-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (expenses.data ?? []).length === 0 ? (
          <p className="p-5 text-sm text-muted-foreground">No expenses recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[10px] uppercase tracking-widest text-muted-foreground">
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {(expenses.data ?? []).map((e) => (
                  <tr key={e.id} className="transition-colors hover:bg-muted">
                    <td className="px-4 py-3 font-medium">{e.description}</td>
                    <td className="px-4 py-3 text-muted-foreground">{e.category}</td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(e.createdAt)}</td>
                    <td className="px-4 py-3 text-right font-display tabular-nums text-danger">
                      {currency(e.amount)}
                    </td>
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
