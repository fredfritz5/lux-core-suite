import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CreditCard, Loader2, Plus } from "lucide-react";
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
import { getPaymentTotalsByBusinessUnit, listPayments, payWithCash, payWithMpesa } from "@/lib/api/payments";
import { listReservations } from "@/lib/api/reservations";
import { useNavForRole } from "@/lib/role-nav";
import { currency } from "@/lib/format";
import type { PaymentStatus } from "@/lib/api/types";

export const Route = createFileRoute("/dashboard/payments")({
  head: () => ({ meta: [{ title: "Master POS — Admin" }, { name: "robots", content: "noindex" }] }),
  component: () => <PaymentsPage />,
});

const STATUS_TONE: Record<PaymentStatus, string> = {
  COMPLETED: "bg-primary text-primary-foreground",
  PENDING: "bg-primary/15 text-primary",
  FAILED: "bg-destructive/15 text-destructive",
  REFUNDED: "bg-subtle/20 text-subtle",
};

// Same word-prettify transform the backend already applies to
// referenceType (paymentService.ts's prettifyReferenceType) — no
// hardcoded BU list to keep in sync as new units are added.
function prettifyBusinessUnitId(id: string): string {
  return id
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function todayIso(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function PaymentsPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "FRONT_DESK", "ACCOUNTING"]);
  const navItems = useNavForRole(user?.role ?? "OWNER");
  const { filterPropertyId } = usePropertyContext();
  const queryClient = useQueryClient();
  const [businessUnitFilter, setBusinessUnitFilter] = useState("");

  // Master POS rollup (Restaurant Business Unit Program, Phase 16) — one
  // view across every Business Unit's sales, not just Accommodation's.
  // Today's per-unit totals come straight from Payment (cash-basis,
  // date-ranged); the transaction list below is filterable by unit.
  const todaysTotals = useQuery({
    queryKey: ["payments", "totals-by-business-unit", filterPropertyId],
    queryFn: () => getPaymentTotalsByBusinessUnit(filterPropertyId, { from: todayIso() }),
    enabled: isReady,
  });
  const payments = useQuery({
    queryKey: ["payments", filterPropertyId, businessUnitFilter],
    queryFn: () => listPayments(filterPropertyId, { businessUnitId: businessUnitFilter || undefined }),
    enabled: isReady,
  });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const all = payments.data ?? [];
  const completed = all.filter((p) => p.status === "COMPLETED").reduce((sum, p) => sum + Number(p.amount), 0);
  const pending = all.filter((p) => p.status === "PENDING").length;
  const failed = all.filter((p) => p.status === "FAILED").length;
  const unitTotals = todaysTotals.data ?? [];

  return (
    <OpsShell brand="Hospitality" role={`Branch Admin · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-baseline justify-between flex-wrap gap-4">
        <div className="flex items-center gap-3">
          <CreditCard className="h-5 w-5 text-primary" />
          <h1 className="font-sans text-2xl font-semibold tracking-tight">Master POS</h1>
        </div>
        <div className="flex items-center gap-3">
          <RecordPaymentDialog onRecorded={() => queryClient.invalidateQueries({ queryKey: ["payments"] })} />
        </div>
      </div>
      <p className="mt-2 text-sm text-subtle">Every Business Unit's sales in one place — filterable, not siloed per unit.</p>

      <div className="mt-6">
        <Panel title="Collected today, by unit">
          {todaysTotals.isLoading ? (
            <div className="grid h-24 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : unitTotals.length === 0 ? (
            <p className="p-6 text-center text-sm text-subtle">No sales recorded yet today.</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 p-6 sm:grid-cols-3 lg:grid-cols-4">
              {unitTotals.map((t) => (
                <button
                  key={t.businessUnitId}
                  onClick={() => setBusinessUnitFilter(businessUnitFilter === t.businessUnitId ? "" : t.businessUnitId)}
                  className={`border p-4 text-left transition ${
                    businessUnitFilter === t.businessUnitId ? "border-primary bg-primary/10" : "border-hairline hover:bg-stone/50"
                  }`}
                >
                  <div className="text-[10px] uppercase tracking-wide text-subtle">{prettifyBusinessUnitId(t.businessUnitId)}</div>
                  <div className="mt-1 font-sans text-xl font-semibold tabular-nums">{currency(t.total, { compact: true })}</div>
                  <div className="text-[11px] text-subtle">{t.count} transaction{t.count === 1 ? "" : "s"}</div>
                </button>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-3">
        <StatCard label="Collected (filtered)" value={currency(completed, { compact: true })} tone="primary" />
        <StatCard label="Pending" value={String(pending)} />
        <StatCard label="Failed" value={String(failed)} tone="dark" />
      </div>

      <div className="mt-8">
        <Panel
          title={`Transactions · ${all.length}`}
          action={
            businessUnitFilter ? (
              <button onClick={() => setBusinessUnitFilter("")} className="btn-ghost text-xs">
                Clear filter ({prettifyBusinessUnitId(businessUnitFilter)})
              </button>
            ) : undefined
          }
        >
          {payments.isLoading ? (
            <div className="grid h-48 place-items-center">
              <Loader2 className="h-5 w-5 animate-spin text-subtle" />
            </div>
          ) : all.length === 0 ? (
            <p className="p-8 text-center text-sm text-subtle">No payments recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-widest text-subtle border-b border-hairline">
                    <th className="px-6 py-3">Unit</th>
                    <th className="px-6 py-3">Description</th>
                    <th className="px-6 py-3">Method</th>
                    <th className="px-6 py-3">Receipt</th>
                    <th className="px-6 py-3">Date</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {all.map((p) => (
                    <tr key={p.id} className="hover:bg-stone/60 transition">
                      <td className="px-6 py-3 text-[11px] uppercase tracking-wide text-subtle">{prettifyBusinessUnitId(p.businessUnitId)}</td>
                      <td className="px-6 py-3 font-medium">{p.description}</td>
                      <td className="px-6 py-3 text-subtle">{p.method}</td>
                      <td className="px-6 py-3 font-mono text-[11px] text-subtle">{p.mpesaReceiptNumber ?? "—"}</td>
                      <td className="px-6 py-3 text-subtle">{new Date(p.createdAt).toLocaleDateString()}</td>
                      <td className="px-6 py-3">
                        <span className={`inline-block px-2 py-1 text-[10px] uppercase tracking-wide font-medium ${STATUS_TONE[p.status]}`}>
                          {p.status}
                        </span>
                      </td>
                      <td className="px-6 py-3 text-right font-semibold tabular-nums">{currency(Number(p.amount))}</td>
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

function RecordPaymentDialog({ onRecorded }: { onRecorded: () => void }) {
  const [open, setOpen] = useState(false);
  const [reservationId, setReservationId] = useState("");
  const [method, setMethod] = useState<"CASH" | "MPESA">("CASH");
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");

  const reservations = useQuery({
    queryKey: ["reservations"],
    queryFn: () => listReservations(),
    enabled: open,
  });
  const active = useMemo(
    () => (reservations.data ?? []).filter((r) => r.status === "CONFIRMED" || r.status === "CHECKED_IN"),
    [reservations.data],
  );

  const record = useMutation({
    mutationFn: () =>
      method === "CASH"
        ? payWithCash(reservationId, { amount: Number(amount) })
        : payWithMpesa(reservationId, { amount: Number(amount), phoneNumber: phone }),
    onSuccess: () => {
      toast.success(method === "CASH" ? "Cash payment recorded" : "M-Pesa prompt sent to the guest's phone");
      onRecorded();
      setOpen(false);
      setReservationId("");
      setAmount("");
      setPhone("");
      setMethod("CASH");
    },
    onError: (error: unknown) => toast.error(error instanceof Error ? error.message : "Could not record the payment."),
  });

  const submit = () => {
    if (!reservationId || !amount || Number(amount) <= 0) {
      toast.error("Select a reservation and enter a valid amount.");
      return;
    }
    if (method === "MPESA" && !/^254\d{9}$/.test(phone)) {
      toast.error("Phone must be in format 2547XXXXXXXX.");
      return;
    }
    record.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="btn-primary text-sm">
        <Plus className="h-4 w-4" /> Record payment
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="font-sans">Record payment</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-subtle -mt-2">
          Cash is recorded immediately. M-Pesa sends a real STK push to the guest's phone — the payment stays pending
          until they enter their PIN.
        </p>
        <div className="grid gap-4">
          <div>
            <Label>Reservation</Label>
            <Select value={reservationId} onValueChange={setReservationId}>
              <SelectTrigger className="mt-1.5">
                <SelectValue placeholder={reservations.isLoading ? "Loading…" : "Select reservation"} />
              </SelectTrigger>
              <SelectContent>
                {active.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.guest?.name} · Room {r.room?.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Method</Label>
            <Select value={method} onValueChange={(v) => setMethod(v as "CASH" | "MPESA")}>
              <SelectTrigger className="mt-1.5">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="CASH">Cash</SelectItem>
                <SelectItem value="MPESA">M-Pesa</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Amount (KSh)</Label>
            <Input type="number" step="0.01" className="mt-1.5" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          {method === "MPESA" && (
            <div>
              <Label>Guest phone</Label>
              <Input className="mt-1.5" placeholder="2547XXXXXXXX" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          )}
          <button onClick={submit} disabled={record.isPending} className="btn-primary mt-2 justify-center">
            {record.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : method === "MPESA" ? "Send STK push" : "Record cash payment"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
