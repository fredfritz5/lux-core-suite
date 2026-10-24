import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { Panel, StatCard } from "@/components/ops/OpsShell";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePropertyContext } from "@/hooks/use-property-context";
import { createExpense, getAccountingSummary, listExpenses } from "@/lib/api/accounting";
import { listPayments } from "@/lib/api/payments";
import { listPurchaseOrders } from "@/lib/api/suppliers";
import { currency } from "@/lib/format";
import type { ExpenseCategory } from "@/lib/api/types";

// EPIC1 gap-closure (user feedback, 2026-08-30) — "each business unit
// needs its own finance page, not only a master finance." Revenue reads
// straight off Payment.businessUnitId (already required on every row —
// Restaurant Business Unit Program, Phase D3). Expenses and purchase
// orders read off the new nullable Expense.businessUnitId /
// PurchaseOrder.businessUnitId columns (this pass) — anything logged
// from here carries the id; anything logged before this still shows up
// on the tenant-wide /dashboard/finance rollup, just not here. No
// "revenue by department" breakdown here (unlike the master Accounting
// page) — a single Business Unit's page already knows what department
// it is.
export function BusinessUnitFinancePanel({ businessUnitId, businessUnitLabel }: { businessUnitId: string; businessUnitLabel: string }) {
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const summary = useQuery({
    queryKey: ["accounting", "summary", businessUnitId, filterPropertyId],
    queryFn: () => getAccountingSummary(filterPropertyId, businessUnitId),
  });
  const payments = useQuery({
    queryKey: ["payments", businessUnitId, filterPropertyId],
    queryFn: () => listPayments(filterPropertyId, { businessUnitId }),
  });
  const purchaseOrders = useQuery({
    queryKey: ["purchase-orders", businessUnitId, filterPropertyId],
    queryFn: () => listPurchaseOrders(filterPropertyId, businessUnitId),
  });
  const expenses = useQuery({
    queryKey: ["expenses", businessUnitId, filterPropertyId],
    queryFn: () => listExpenses(filterPropertyId, businessUnitId),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["accounting", "summary", businessUnitId] });
    queryClient.invalidateQueries({ queryKey: ["expenses", businessUnitId] });
  };

  const recentPayments = (payments.data ?? []).slice(0, 6);
  const outstandingOrders = (purchaseOrders.data ?? []).filter((po) => po.status !== "PAID");
  const outstandingTotal = outstandingOrders.reduce((sum, po) => sum + Number(po.amount), 0);

  return (
    <div className="mt-8">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h2 className="font-sans text-lg font-semibold tracking-tight">{businessUnitLabel} finance</h2>
        {filterPropertyId && (
          <NewExpenseDialog propertyId={filterPropertyId} businessUnitId={businessUnitId} onCreated={invalidateAll} />
        )}
      </div>

      {summary.isLoading || !summary.data ? (
        <div className="mt-6 grid h-24 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-4 grid gap-4 grid-cols-2 md:grid-cols-4">
          <StatCard label="Revenue collected" value={currency(summary.data.totalRevenue, { compact: true })} tone="primary" />
          <StatCard label="Expenses" value={currency(summary.data.totalExpenses, { compact: true })} />
          <StatCard label="Net income" value={currency(summary.data.netIncome, { compact: true })} tone="dark" />
          <StatCard
            label="Owed to suppliers"
            value={currency(outstandingTotal, { compact: true })}
            sub={`${outstandingOrders.length} order${outstandingOrders.length === 1 ? "" : "s"} unpaid`}
          />
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Recent payments">
          {payments.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : recentPayments.length === 0 ? (
            <p className="p-6 text-sm text-subtle">No payments recorded yet.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {recentPayments.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{p.description}</div>
                    <div className="mt-0.5 text-[11px] text-subtle">
                      {p.method} · {new Date(p.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="shrink-0 text-sm font-medium tabular-nums">{currency(Number(p.amount))}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Purchase orders awaiting payment">
          {purchaseOrders.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : outstandingOrders.length === 0 ? (
            <p className="p-6 text-sm text-subtle">Nothing owed to suppliers right now.</p>
          ) : (
            <div className="divide-y divide-hairline">
              {outstandingOrders.slice(0, 6).map((po) => (
                <div key={po.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{po.supplier?.name ?? "Supplier"}</div>
                    <div className="mt-0.5 text-[11px] text-subtle">{po.description} · {po.status}</div>
                  </div>
                  <div className="shrink-0 text-sm font-medium tabular-nums">{currency(Number(po.amount))}</div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-6">
        <Panel title="Expenses">
          {expenses.isLoading ? (
            <div className="grid h-32 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (expenses.data ?? []).length === 0 ? (
            <p className="p-6 text-sm text-subtle">No expenses recorded here yet.</p>
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Description</th>
                    <th className="px-6 py-3">Category</th>
                    <th className="px-6 py-3">Date</th>
                    <th className="px-6 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {(expenses.data ?? []).map((e) => (
                    <tr key={e.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3 font-medium">{e.description}</td>
                      <td className="px-6 py-3 text-subtle">{e.category}</td>
                      <td className="px-6 py-3 text-subtle">{new Date(e.createdAt).toLocaleDateString()}</td>
                      <td className="px-6 py-3 text-right font-semibold tabular-nums text-destructive">
                        {currency(Number(e.amount))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

function NewExpenseDialog({
  propertyId,
  businessUnitId,
  onCreated,
}: {
  propertyId: string;
  businessUnitId: string;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ExpenseCategory>("SUPPLIES");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");

  const create = useMutation({
    mutationFn: () => createExpense({ propertyId, businessUnitId, category, description, amount: Number(amount) }),
    onSuccess: () => {
      toast.success("Expense recorded");
      onCreated();
      setOpen(false);
      setCategory("SUPPLIES");
      setDescription("");
      setAmount("");
    },
    onError: () => toast.error("Could not record the expense."),
  });

  const submit = () => {
    if (!description.trim() || !amount || Number(amount) <= 0) {
      toast.error("Describe the expense and enter a valid amount.");
      return;
    }
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> New expense
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Record expense</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">Money going out for this unit: supplies, utilities, payroll, maintenance.</p>
        <div className="grid gap-4">
          <div>
            <Label>Category</Label>
            <Select value={category} onValueChange={(v) => setCategory(v as ExpenseCategory)}>
              <SelectTrigger className="mt-1.5">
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
          </div>
          <div>
            <Label>Description</Label>
            <Input className="mt-1.5" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <Label>Amount (KSh)</Label>
            <Input type="number" step="0.01" className="mt-1.5" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <button onClick={submit} disabled={create.isPending} className="btn-primary mt-2 justify-center">
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Record expense"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
