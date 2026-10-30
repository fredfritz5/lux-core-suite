import { useMemo, useRef, useState } from "react";
import { Link, createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Banknote, Loader2, WifiOff } from "lucide-react";
import { OpsShell } from "@/components/ops/OpsShell";
import { ReceiptDialog } from "@/components/payments/ReceiptDialog";
import { ChargeToRoomPanel } from "@/components/payments/ChargeToRoomPanel";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { getMySession } from "@/lib/api/cashier";
import { payKitchenOrder } from "@/lib/api/kitchen";
import { listRestaurantBills, newRequestKey, type Bill } from "@/lib/api/restaurantOps";
import { currency } from "@/lib/format";

// P4-04 - Restaurant bills for the cashier. Lists open bills with their live totals (computed by the same function that
// collects, so what is shown is exactly what would be taken) and collects through the existing pay route. This page does not
// open or close shifts - that stays on the shared Cashier screen, and the page says so. A pending card/M-Pesa payment is shown as
// PENDING, never as paid, and a bill charged to a room is a receivable, not a collection. Each collection attempt carries one
// idempotency key, so a double tap or a retry after a lost response cannot collect twice.
export const Route = createFileRoute("/dashboard/bills")({
  head: () => ({ meta: [{ title: "Restaurant Bills" }, { name: "robots", content: "noindex" }] }),
  component: () => <BillsPage />,
});

const errText = (e: unknown) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : "That did not work.");

function BillsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const qc = useQueryClient();
  const bills = useQuery({ queryKey: ["bills"], queryFn: listRestaurantBills, enabled: isReady, refetchInterval: 20_000, refetchIntervalInBackground: false });
  const mine = useQuery({ queryKey: ["cashier-mine"], queryFn: getMySession, enabled: isReady });
  const [receiptFor, setReceiptFor] = useState<string | null>(null);
  // A fully paid bill leaves the list at once, so its receipt link must not live on the bill card: it is kept here until dismissed.
  const [justPaid, setJustPaid] = useState<{ paymentId: string; label: string; amount: number }[]>([]);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["bills"] }); qc.invalidateQueries({ queryKey: ["cashier-mine"] }); qc.invalidateQueries({ queryKey: ["cashier-tx"] }); };

  if (isLoading || !isReady) return <div className="grid min-h-screen place-items-center bg-background"><Loader2 className="h-6 w-6 animate-spin text-subtle" /></div>;
  const session = mine.data?.session ?? null;
  const asOf = bills.data ? new Date(bills.data.asOf).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  const ready = (bills.data?.bills ?? []).filter((b) => b.readyToSettle);
  const notReady = (bills.data?.bills ?? []).filter((b) => !b.readyToSettle);

  return (
    <OpsShell brand="Hospitality" role={`Bills · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex items-center gap-3"><Banknote className="h-5 w-5 text-primary" /><h1 className="font-sans text-2xl font-semibold tracking-tight">Restaurant Bills</h1></div>
      <div className={`mt-3 rounded-md p-3 text-sm ${session ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`} data-testid="session-banner">
        {session
          ? <>Your shift is open ({session.businessUnitId === "restaurant" ? "Restaurant" : session.businessUnitId}). Payments you take are recorded against it. <Link to="/dashboard/cashier" search={{ session: undefined }} className="underline">Count and close</Link></>
          : <>You have no open shift. You can still take payments, but they will not belong to a cashier session. <Link to="/dashboard/cashier" search={{ session: undefined }} className="underline" data-testid="open-shift-link">Open your shift first</Link></>}
      </div>
      {justPaid.length > 0 && (
        <section aria-label="Recently paid" className="mt-3 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="just-paid">
          <div className="flex items-center justify-between"><b>Recently paid</b><button type="button" className="underline" onClick={() => setJustPaid([])}>Clear</button></div>
          <ul className="mt-1 grid gap-1">
            {justPaid.map((p) => (
              <li key={p.paymentId} className="flex items-center justify-between gap-2"><span>{p.label} · {currency(p.amount)}</span><button type="button" onClick={() => setReceiptFor(p.paymentId)} className="btn-ghost h-10 px-3 text-sm" data-testid="view-receipt">View receipt</button></li>
            ))}
          </ul>
        </section>
      )}
      {(bills.isError || bills.fetchStatus === "paused") && bills.data && <p role="alert" className="mt-3 flex items-center gap-2 rounded-md bg-amber-50 p-3 text-sm text-amber-900" data-testid="stale-banner"><WifiOff className="h-4 w-4" />Cannot reach the server. These bills are from {asOf} and may be out of date.</p>}

      {bills.isLoading ? <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
        : bills.isError && !bills.data ? <p className="mt-6 rounded-md bg-primary-wash p-4 text-sm" data-testid="bills-error">{errText(bills.error)} <button className="underline" onClick={() => bills.refetch()}>Try again</button></p>
        : (bills.data?.bills.length ?? 0) === 0 ? <p className="mt-6 rounded-md bg-primary-wash p-6 text-center" data-testid="no-bills">No open bills. Served orders appear here ready to be paid.</p>
        : (
          <>
            <h2 className="mt-5 text-sm font-semibold uppercase tracking-wide text-subtle">Ready to pay · {ready.length}</h2>
            <ul className="mt-2 grid gap-3 md:grid-cols-2" data-testid="bills-ready">{ready.map((b) => <BillCard key={b.id} bill={b} onDone={refresh} onReceipt={setReceiptFor} onPaid={(paymentId, amount) => setJustPaid((l) => [{ paymentId, label: `#${b.ref} · ${b.table ? `Table ${b.table}` : b.guestName}`, amount }, ...l].slice(0, 8))} />)}</ul>
            {ready.length === 0 && <p className="mt-2 text-sm text-subtle">Nothing is waiting to be paid yet.</p>}
            {notReady.length > 0 && (
              <>
                <h2 className="mt-6 text-sm font-semibold uppercase tracking-wide text-subtle">Not served yet · {notReady.length}</h2>
                <ul className="mt-2 grid gap-2 md:grid-cols-2" data-testid="bills-notready">
                  {notReady.map((b) => (
                    <li key={b.id} className="rounded-lg border border-hairline bg-card p-3 text-sm" data-testid="bill-notready">
                      <div className="flex justify-between"><b>#{b.ref} · {b.table ? `Table ${b.table}` : b.guestName}</b><span className="tabular-nums">{currency(b.totalDue)}</span></div>
                      <div className="text-xs text-subtle">{b.status === "PENDING" ? "Waiting for the kitchen" : b.status === "PREPARING" ? "Being prepared" : "Ready, not yet served"} — it can be paid after it is served.</div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      <ReceiptDialog paymentId={receiptFor} onClose={() => setReceiptFor(null)} />
    </OpsShell>
  );
}

function BillCard({ bill, onDone, onReceipt, onPaid }: { bill: Bill; onDone: () => void; onReceipt: (paymentId: string) => void; onPaid: (paymentId: string, amount: number) => void }) {
  const [method, setMethod] = useState<"CASH" | "MPESA" | "CARD">("CASH");
  const [amount, setAmount] = useState("");
  const [phone, setPhone] = useState("");
  const [paid, setPaid] = useState<{ paymentId?: string; pending: boolean; checkoutUrl?: string } | null>(null);
  const attempt = useRef<{ sig: string; key: string } | null>(null);
  const sig = useMemo(() => JSON.stringify({ id: bill.id, m: method, a: amount, p: phone, b: bill.balance }), [bill.id, bill.balance, method, amount, phone]);
  const keyNow = () => { if (!attempt.current || attempt.current.sig !== sig) attempt.current = { sig, key: newRequestKey() }; return attempt.current.key; };

  const pay = useMutation({
    mutationFn: () => payKitchenOrder(bill.id, { method, amount: amount ? Number(amount) : undefined, phoneNumber: method === "MPESA" ? phone : undefined, clientRequestId: keyNow() }),
    onSuccess: (r) => {
      const pending = Boolean((r as { paymentPending?: boolean }).paymentPending);
      const pid = (r as { paymentId?: string }).paymentId;
      setPaid({ paymentId: pid, pending, checkoutUrl: (r as { checkoutUrl?: string }).checkoutUrl });
      if (!pending && pid) onPaid(pid, amount ? Number(amount) : bill.balance);
      toast[pending ? "info" : "success"](pending ? "Payment started. It is NOT paid until it is confirmed." : "Payment recorded");
      setAmount(""); attempt.current = null; onDone();
    },
    onError: (e) => { toast.error(errText(e)); onDone(); },
  });
  const partial = amount !== "" && Number(amount) < bill.balance;
  const bad = amount !== "" && (!(Number(amount) > 0) || Number(amount) > bill.balance);

  return (
    <li className="rounded-xl border border-hairline bg-card p-4" data-testid="bill">
      <div className="flex items-start justify-between gap-2">
        <div><div className="text-lg font-semibold">#{bill.ref} · {bill.table ? `Table ${bill.table}` : bill.guestName}</div><div className="text-xs text-subtle">{bill.server ? `Served by ${bill.server} · ` : ""}{bill.ageMinutes} min</div></div>
        <div className="text-right"><div className="text-xs text-subtle">To pay</div><div className="text-xl font-bold tabular-nums" data-testid="bill-balance">{currency(bill.balance)}</div></div>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-3 text-sm"><dt className="text-subtle">Bill total</dt><dd className="text-right tabular-nums">{currency(bill.totalDue)}</dd><dt className="text-subtle">Already paid</dt><dd className="text-right tabular-nums">{currency(bill.totalPaid)}</dd></dl>
      {bill.hasPendingPayment && <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900" data-testid="pending-note">A card or M-Pesa payment is still pending confirmation. It does not count as paid.</p>}
      <div className="mt-3 grid gap-2">
        <div className="flex gap-2" role="radiogroup" aria-label="Payment method">
          {(["CASH", "MPESA", "CARD"] as const).map((m) => <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => setMethod(m)} className={`${method === m ? "btn-primary" : "btn-ghost"} h-11 flex-1 text-sm`} data-testid={`method-${m}`}>{m === "MPESA" ? "M-Pesa" : m === "CARD" ? "Card" : "Cash"}</button>)}
        </div>
        {method === "MPESA" && <input value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="2547XXXXXXXX" aria-label="M-Pesa phone number" className="h-11 rounded-md border border-hairline bg-background px-3 text-base" data-testid="mpesa-phone" />}
        <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" placeholder={`Amount (blank = full ${bill.balance.toFixed(2)})`} aria-label="Amount to take" className="h-11 rounded-md border border-hairline bg-background px-3 text-base" data-testid="pay-amount" />
        {bad && <p role="alert" className="text-xs text-destructive">Enter an amount between 0.01 and {bill.balance.toFixed(2)}.</p>}
        <button type="button" disabled={pay.isPending || bad || (method === "MPESA" && phone.length < 12)} onClick={() => pay.mutate()} className="btn-primary h-12 text-base" data-testid="take-payment">
          {pay.isPending ? "Working…" : partial ? `Take ${currency(Number(amount))} (part payment)` : `Take ${currency(bill.balance)}`}
        </button>
      </div>
      {paid?.pending && <p className="mt-2 rounded bg-amber-50 p-2 text-sm text-amber-900" data-testid="payment-pending">Waiting for confirmation{paid.checkoutUrl ? <> — <a className="underline" href={paid.checkoutUrl} target="_blank" rel="noreferrer">open card checkout</a></> : ""}. This bill is still unpaid.</p>}
      <ChargeToRoomPanel sourceType="kitchen_order" sourceId={bill.id} onDone={onDone} />
    </li>
  );
}
