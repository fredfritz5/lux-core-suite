import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Wallet } from "lucide-react";
import { OpsShell, Panel, StatCard } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { usePropertyContext } from "@/hooks/use-property-context";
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
import { createExpense, getAccountingSummary, getRevenueByDepartment, listExpenses } from "@/lib/api/accounting";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import type { ExpenseCategory } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/accounting")({
  head: () => ({ meta: [{ title: "Accounting — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => <AccountingPage />,
});

function AccountingPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();

  const summary = useQuery({
    queryKey: ["accounting", "summary", filterPropertyId],
    queryFn: () => getAccountingSummary(filterPropertyId),
    enabled: isReady,
  });
  const expenses = useQuery({
    queryKey: ["expenses", filterPropertyId],
    queryFn: () => listExpenses(filterPropertyId),
    enabled: isReady,
  });
  const byDepartment = useQuery({
    queryKey: ["accounting", "revenue-by-department", filterPropertyId],
    queryFn: () => getRevenueByDepartment(filterPropertyId),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <Wallet className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Accounting</h1>
        </div>
        <div className="flex items-center gap-3">
          {filterPropertyId && (
            <NewExpenseDialog
              propertyId={filterPropertyId}
              onCreated={() => {
                queryClient.invalidateQueries({ queryKey: ["expenses"] });
                queryClient.invalidateQueries({ queryKey: ["accounting", "summary"] });
              }}
            />
          )}
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Revenue collected, money spent, and the difference.</p>

      {summary.isLoading || !summary.data ? (
        <div className="mt-8 grid h-32 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-subtle" />
        </div>
      ) : (
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <StatCard label="Total revenue" value={currency(summary.data.totalRevenue, { compact: true })} tone="primary" />
          <StatCard label="Total expenses" value={currency(summary.data.totalExpenses, { compact: true })} tone="dark" />
          <StatCard label="Net income" value={currency(summary.data.netIncome, { compact: true })} />
        </div>
      )}

      <div className="mt-8">
        <Panel title="Revenue billed · by department">
          {byDepartment.isLoading || !byDepartment.data ? (
            <div className="grid h-24 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : (
            <>
              <p className="px-6 pt-4 text-xs text-subtle">
                What each department has charged for real stays and orders — not the same as revenue collected
                above, since a guest can be billed before they've paid.
              </p>
              <div className="mt-2 grid grid-cols-2 gap-px bg-hairline md:grid-cols-4">
                {(
                  [
                    ["Room", byDepartment.data.room],
                    ["Kitchen", byDepartment.data.kitchen],
                    ["Laundry", byDepartment.data.laundry],
                    ["Facilities", byDepartment.data.facilities],
                    ["Bar", byDepartment.data.bar],
                    ["Coffee Shop", byDepartment.data.coffeeShop],
                    ["Spa", byDepartment.data.spa],
                    ["Conference & Events", byDepartment.data.conferenceEvents],
                    ["Pool & Recreation", byDepartment.data.poolRecreation],
                    ["Transportation", byDepartment.data.transportation],
                    ["Gym", byDepartment.data.gym],
                  ] as const
                ).map(([label, amount]) => (
                  <div key={label} className="bg-card p-5">
                    <div className="text-[10px] uppercase tracking-widest text-subtle">{label}</div>
                    <div className="mt-1 font-semibold text-lg">{currency(amount)}</div>
                  </div>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-px bg-hairline">
                <div className="bg-primary/10 p-5">
                  <div className="text-[10px] uppercase tracking-widest text-subtle">Total F&amp;B (Kitchen + Bar + Coffee Shop)</div>
                  <div className="mt-1 font-semibold text-lg text-primary">{currency(byDepartment.data.foodAndBeverage)}</div>
                </div>
                <div className="bg-card p-5">
                  <div className="text-[10px] uppercase tracking-widest text-subtle">Total — every department</div>
                  <div className="mt-1 font-semibold text-lg">{currency(byDepartment.data.total)}</div>
                </div>
              </div>
            </>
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
            <p className="p-6 text-sm text-subtle">No expenses recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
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
    </OpsShell>
  );
}

function NewExpenseDialog({ propertyId, onCreated }: { propertyId: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ExpenseCategory>("SUPPLIES");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");

  const create = useMutation({
    mutationFn: () => createExpense({ propertyId, category, description, amount: Number(amount) }),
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
        <p className="text-sm text-subtle -mt-2">Money going out — supplies, utilities, payroll, maintenance.</p>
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
