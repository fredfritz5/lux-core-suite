import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Banknote, CheckCircle2, Loader2, Receipt } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useCanAny } from "@/hooks/use-capabilities";
import { usePropertyContext } from "@/hooks/use-property-context";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { listProperties } from "@/lib/api/tenants";
import { getBusinessDate } from "@/lib/api/businessDate";
import {
  OUTLET_NAME,
  closeCashierSession,
  getMySession,
  getOutlets,
  getReconciliation,
  listCashierSessions,
  listSessionTransactions,
  money,
  openCashierSession,
  reviewCashierSession,
  supervisorCloseCashierSession,
  type CashierSession,
} from "@/lib/api/cashier";
import { ReceiptDialog } from "@/components/payments/ReceiptDialog";
import { RefundRequestDialog } from "@/components/approvals/RefundRequestDialog";

// P3-01 - the Cashier workspace. One screen, three jobs: start a shift at an outlet, see what the drawer should hold while
// working, and count up and close. It uses the shared cashier-session service (P2-01) and the shared receipt (P2-04) and refund
// request (P2-02) pieces; it holds no financial logic of its own. Opening a session does not collect money: payments are taken in
// each outlet's own screen (links below) and are attributed to the open session by the server.
export const Route = createFileRoute("/dashboard/cashier")({
  head: () => ({ meta: [{ title: "Cashier" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (s: Record<string, unknown>) => ({ session: typeof s.session === "string" ? s.session : undefined }),
  component: () => <CashierPage />,
});

const COLLECT_LINK: Record<string, { to: string; label: string }> = {
  accommodation: { to: "/dashboard/frontdesk", label: "Front desk: take a room payment" },
  restaurant: { to: "/dashboard/kitchen", label: "Restaurant orders: take payment" },
  bar: { to: "/dashboard/bar/orders", label: "Bar orders: take payment" },
  coffee_shop: { to: "/dashboard/coffee-shop/orders", label: "Coffee shop orders: take payment" },
};
const STATUS_TONE: Record<string, string> = { COMPLETED: "text-emerald-700", PENDING: "text-amber-700", FAILED: "text-destructive", REFUNDED: "text-subtle" };
const bigInput = "h-14 w-full rounded-md border border-hairline bg-background px-3 text-2xl font-semibold tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : fallback);

function CashierPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const search = Route.useSearch();
  const qc = useQueryClient();
  const { filterPropertyId } = usePropertyContext();
  const canReview = useCanAny("cashier.session.review");
  const canSupervise = useCanAny("cashier.session.supervise");

  const mine = useQuery({ queryKey: ["cashier-mine", filterPropertyId], queryFn: getMySession, enabled: isReady });
  const outlets = useQuery({ queryKey: ["cashier-outlets", filterPropertyId], queryFn: getOutlets, enabled: isReady, retry: false });
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  const day = useQuery({ queryKey: ["business-date", filterPropertyId], queryFn: getBusinessDate, enabled: isReady, retry: false });
  const history = useQuery({ queryKey: ["cashier-history", filterPropertyId], queryFn: () => listCashierSessions({ limit: 20 }), enabled: isReady });
  const [viewId, setViewId] = useState<string | undefined>(search.session);
  useEffect(() => setViewId(search.session), [search.session]);

  const session = mine.data?.session ?? null;
  const shown: CashierSession | null = useMemo(() => {
    if (viewId) return history.data?.items.find((s) => s.id === viewId) ?? (session?.id === viewId ? session : null);
    return session;
  }, [viewId, history.data, session]);
  const propertyName = properties.data?.find((p) => p.id === (outlets.data?.propertyId ?? filterPropertyId))?.name ?? "This branch";
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["cashier-mine"] });
    qc.invalidateQueries({ queryKey: ["cashier-history"] });
    qc.invalidateQueries({ queryKey: ["cashier-recon"] });
    qc.invalidateQueries({ queryKey: ["cashier-tx"] });
  };

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  return (
    <OpsShell brand="Hospitality" role={`Cashier · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex flex-wrap items-center gap-3">
        <Banknote className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Cashier</h1>
        <span className="rounded-full bg-primary-wash px-2 py-0.5 text-xs text-primary" data-testid="cashier-context">
          {propertyName}
          {day.data?.currentBusinessDate ? ` · business date ${day.data.currentBusinessDate}` : ""}
        </span>
      </div>

      {mine.isLoading ? (
        <div className="mt-8 grid h-24 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
      ) : shown ? (
        <SessionView session={shown} isMine={shown.id === session?.id} onChanged={refresh} onLeave={() => setViewId(undefined)} />
      ) : (
        <StartShift outlets={outlets.data?.outlets ?? []} loading={outlets.isLoading} error={outlets.error} onOpened={refresh} />
      )}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Panel title="Recent sessions">
          <ul className="divide-y divide-hairline text-sm" data-testid="session-history">
            {(history.data?.items ?? []).length === 0 && <li className="p-4 text-subtle">No sessions yet.</li>}
            {(history.data?.items ?? []).map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <div>
                  <div className="font-medium">{OUTLET_NAME[s.businessUnitId] ?? s.businessUnitId} · {s.collectionPoint}</div>
                  <div className="text-xs text-subtle">{when(s.openedAt)} {s.status === "CLOSED" ? `→ ${when(s.closedAt)}` : "(open)"}</div>
                </div>
                <div className="flex items-center gap-2">
                  {s.discrepancyStatus === "PENDING_REVIEW" && <span className="rounded bg-destructive/10 px-2 py-0.5 text-xs text-destructive">Variance {money(s.cashVariance)} · needs review</span>}
                  {s.discrepancyStatus === "REVIEWED" && <span className="rounded bg-primary-wash px-2 py-0.5 text-xs">Reviewed</span>}
                  <button type="button" onClick={() => setViewId(s.id)} className="btn-ghost px-3 py-1 text-xs">Open</button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
        {(canReview || canSupervise) && <SupervisorPanel sessions={history.data?.items ?? []} canReview={canReview} canSupervise={canSupervise} myId={session?.id} onChanged={refresh} />}
      </div>
    </OpsShell>
  );
}

function StartShift({ outlets, loading, error, onOpened }: { outlets: { businessUnitId: string; label: string; collectionPoints: string[] }[]; loading: boolean; error: unknown; onOpened: () => void }) {
  const [unit, setUnit] = useState("");
  const [point, setPoint] = useState("MAIN");
  const [custom, setCustom] = useState("");
  const [float, setFloat] = useState("");
  const outlet = outlets.find((o) => o.businessUnitId === unit);
  const open = useMutation({
    mutationFn: () => openCashierSession({ businessUnitId: unit, collectionPoint: (custom.trim() || point) || undefined, openingFloat: float.trim() || "0" }),
    onSuccess: () => {
      toast.success("Session open. You can start taking payments.");
      onOpened();
    },
    onError: (e: unknown) => toast.error(errText(e, "Could not open the session.")),
  });
  return (
    <div className="mt-6">
      <Panel title="Start your shift">
        <div className="grid gap-4 p-5 text-sm" data-testid="start-shift">
          {loading && <Loader2 className="h-5 w-5 animate-spin text-subtle" />}
          {!loading && outlets.length === 0 && (
            <p className="rounded-md bg-primary-wash p-3" data-testid="no-outlets">
              {error instanceof ApiError && error.code === "PROPERTY_REQUIRED" ? "Choose a branch first (top right)." : "You are not set up to take payments at this branch. Ask your manager."}
            </p>
          )}
          {outlets.length > 0 && (
            <>
              <label className="grid gap-1">
                <span className="text-subtle">Which outlet are you collecting for?</span>
                <select value={unit} onChange={(e) => { setUnit(e.target.value); setPoint("MAIN"); setCustom(""); }} className="h-12 rounded-md border border-hairline bg-background px-3 text-base" data-testid="outlet-select">
                  <option value="">Choose an outlet</option>
                  {outlets.map((o) => <option key={o.businessUnitId} value={o.businessUnitId}>{o.label}</option>)}
                </select>
              </label>
              {outlet && (
                <>
                  <label className="grid gap-1">
                    <span className="text-subtle">Drawer or till</span>
                    <select value={point} onChange={(e) => setPoint(e.target.value)} className="h-12 rounded-md border border-hairline bg-background px-3 text-base" data-testid="drawer-select">
                      {outlet.collectionPoints.map((p) => <option key={p} value={p}>{p === "MAIN" ? "Main drawer" : p}</option>)}
                    </select>
                  </label>
                  <label className="grid gap-1">
                    <span className="text-subtle">…or a new drawer name (optional)</span>
                    <input value={custom} onChange={(e) => setCustom(e.target.value)} maxLength={60} className="h-12 rounded-md border border-hairline bg-background px-3 text-base" />
                  </label>
                  <label className="grid gap-1">
                    <span className="text-subtle">Cash in the drawer to start with (opening float)</span>
                    <input inputMode="decimal" value={float} onChange={(e) => setFloat(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" className={bigInput} data-testid="float-input" />
                  </label>
                  <button type="button" disabled={open.isPending} onClick={() => open.mutate()} className="btn-primary h-12 px-6 text-base" data-testid="open-session">
                    Open session
                  </button>
                  <p className="text-xs text-subtle">Opening a session does not take any payment. Payments are taken in the outlet's own screen and are counted against your session automatically.</p>
                </>
              )}
            </>
          )}
        </div>
      </Panel>
    </div>
  );
}

function SessionView({ session, isMine, onChanged, onLeave }: { session: CashierSession; isMine: boolean; onChanged: () => void; onLeave: () => void }) {
  const [counted, setCounted] = useState("");
  const [note, setNote] = useState("");
  const [receiptFor, setReceiptFor] = useState<string | null>(null);
  const [refundFor, setRefundFor] = useState<{ id: string; amount: string; method: string } | null>(null);
  const open = session.status === "OPEN";

  const tx = useQuery({ queryKey: ["cashier-tx", session.id], queryFn: () => listSessionTransactions(session.id), refetchInterval: open ? 15_000 : false });
  const recon = useQuery({
    queryKey: ["cashier-recon", session.id, counted],
    queryFn: () => getReconciliation(session.id, counted || undefined),
    refetchInterval: open && !counted ? 15_000 : false,
  });
  const r = recon.data;
  const close = useMutation({
    mutationFn: () => closeCashierSession(session.id, { countedCash: counted, expectedVersion: session.version, note: note.trim() || undefined }),
    onSuccess: (res) => {
      const v = Number(res.session.cashVariance ?? 0);
      toast[v === 0 ? "success" : "warning"](v === 0 ? "Session closed. The count matches." : `Session closed with a variance of ${money(res.session.cashVariance)}. It has been sent for review.`);
      setCounted("");
      setNote("");
      onChanged();
    },
    onError: (e: unknown) => toast.error(e instanceof ApiError && e.code === "SESSION_HAS_PENDING_PAYMENTS" ? "Some payments are still pending with the provider. Wait for them to settle or fail, then close." : errText(e, "Could not close the session.")),
  });
  const variance = r?.cashVariance !== null && r?.cashVariance !== undefined ? Number(r.cashVariance) : null;
  const link = COLLECT_LINK[session.businessUnitId];

  return (
    <div className="mt-6 grid gap-4" data-testid="session-view">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-sm text-subtle" data-testid="session-title">{OUTLET_NAME[session.businessUnitId] ?? session.businessUnitId} · {session.collectionPoint === "MAIN" ? "Main drawer" : session.collectionPoint} · {open ? "open since" : "closed"} {when(open ? session.openedAt : session.closedAt)}</div>
          {!isMine && <button type="button" onClick={onLeave} className="text-xs text-primary underline">Back to my session</button>}
        </div>
        {open && link && <Link to={link.to} className="btn-primary px-4 py-2 text-sm" data-testid="collect-link">{link.label}</Link>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="totals">
        <Stat label={open ? "Cash that should be in the drawer" : "Expected cash at close"} value={money(r?.expectedCash ?? session.expectedCash)} big testId="expected-cash" />
        <Stat label="Cash taken" value={money(r?.totals.cash.collected)} />
        <Stat label="Cash refunded" value={money(r?.totals.cash.refundedInSession)} />
        <Stat label="Opening float" value={money(session.openingFloat)} />
        {r && Object.entries(r.totals.nonCash).map(([m, v]) => <Stat key={m} label={`${m.toLowerCase()} (not cash)`} value={money(v.collected)} />)}
        {r && r.totals.pending.count > 0 && <Stat label={`Pending with provider (${r.totals.pending.count})`} value={money(r.totals.pending.amount)} warn />}
      </div>

      <Panel title="Transactions in this session">
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="tx-table">
            <thead className="text-left text-xs text-subtle"><tr><th className="p-3">Time</th><th className="p-3">Method</th><th className="p-3 text-right">Amount</th><th className="p-3">Status</th><th className="p-3"></th></tr></thead>
            <tbody>
              {(tx.data?.items ?? []).length === 0 && <tr><td colSpan={5} className="p-4 text-subtle">No payments in this session yet.</td></tr>}
              {(tx.data?.items ?? []).map((p) => (
                <tr key={p.id} className="border-t border-hairline" data-testid="tx-row">
                  <td className="p-3">{when(p.createdAt)}</td>
                  <td className="p-3">{p.method.toLowerCase()}</td>
                  <td className="p-3 text-right font-medium tabular-nums">{money(p.amount)}</td>
                  <td className={`p-3 ${STATUS_TONE[p.status] ?? ""}`}>{p.status.toLowerCase()}</td>
                  <td className="p-3 text-right">
                    <div className="flex justify-end gap-2">
                      {(p.status === "COMPLETED" || p.status === "REFUNDED") && (
                        <button type="button" onClick={() => setReceiptFor(p.id)} className="btn-ghost px-2 py-1 text-xs" data-testid="receipt-btn"><Receipt className="h-3.5 w-3.5" /> Receipt</button>
                      )}
                      {p.status === "COMPLETED" && (
                        <button type="button" onClick={() => setRefundFor({ id: p.id, amount: p.amount, method: p.method })} className="btn-ghost px-2 py-1 text-xs" data-testid="refund-btn">Request refund</button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {open && isMine && (
        <Panel title="Count up and close">
          <div className="grid gap-3 p-5 text-sm" data-testid="close-box">
            <label className="grid gap-1">
              <span className="text-subtle">Cash you counted in the drawer</span>
              <input inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0.00" className={bigInput} data-testid="counted-input" />
            </label>
            {r && counted && (
              <div className={`rounded-md p-3 ${variance === 0 ? "bg-emerald-50 text-emerald-900" : "bg-destructive/10 text-destructive"}`} data-testid="variance-box">
                {variance === 0 ? <CheckCircle2 className="mr-1 inline h-4 w-4" /> : <AlertTriangle className="mr-1 inline h-4 w-4" />}
                Expected {money(r.expectedCash)} · counted {money(r.countedCash)} · difference <b data-testid="variance-value">{money(r.cashVariance)}</b>. {r.explanation}
              </div>
            )}
            {r && r.blockers.length > 0 && <p className="rounded-md bg-amber-50 p-3 text-amber-900" data-testid="close-blockers">You cannot close yet: {r.totals.pending.count} payment(s) are still pending with the provider.</p>}
            {r && r.unattributedCollections && r.unattributedCollections.count > 0 && <p className="text-xs text-subtle">Note: {r.unattributedCollections.count} payment(s) you received here during this shift are not counted in this session (taken outside it). A manager can look into them.</p>}
            <label className="grid gap-1">
              <span className="text-subtle">Note (optional)</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} className="h-10 rounded-md border border-hairline bg-background px-3" />
            </label>
            <button type="button" disabled={close.isPending || !counted || !r?.canClose} onClick={() => close.mutate()} className="btn-primary h-12 px-6 text-base disabled:opacity-60" data-testid="close-session">
              Close session
            </button>
            <p className="text-xs text-subtle">Closing does not change any payment. A difference is recorded as it is and sent to a manager to review.</p>
          </div>
        </Panel>
      )}
      {!open && (
        <p className="rounded-md bg-primary-wash p-3 text-sm" data-testid="closed-summary">
          Closed {when(session.closedAt)} · expected {money(session.expectedCash)} · counted {money(session.countedCash)} · difference {money(session.cashVariance)}
          {session.discrepancyStatus === "PENDING_REVIEW" ? " · waiting for a manager's review" : session.discrepancyStatus === "REVIEWED" ? " · reviewed" : ""}
        </p>
      )}
      <ReceiptDialog paymentId={receiptFor} onClose={() => setReceiptFor(null)} />
      <RefundRequestDialog payment={refundFor} onClose={() => setRefundFor(null)} />
    </div>
  );
}

function Stat({ label, value, big, warn, testId }: { label: string; value: string; big?: boolean; warn?: boolean; testId?: string }) {
  return (
    <div className={`rounded-lg border p-4 ${warn ? "border-amber-400" : "border-hairline"} ${big ? "sm:col-span-2" : ""}`}>
      <div className="text-xs text-subtle">{label}</div>
      <div className={`${big ? "text-3xl" : "text-xl"} font-semibold tabular-nums`} data-testid={testId}>{value}</div>
    </div>
  );
}

// Only shown to people holding the review / supervise keys; the server decides again on every action.
function SupervisorPanel({ sessions, canReview, canSupervise, myId, onChanged }: { sessions: CashierSession[]; canReview: boolean; canSupervise: boolean; myId?: string; onChanged: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [counted, setCounted] = useState("");
  const review = useMutation({
    mutationFn: (id: string) => reviewCashierSession(id, text.trim()),
    onSuccess: () => { toast.success("Review recorded"); setOpenId(null); setText(""); onChanged(); },
    onError: (e: unknown) => toast.error(errText(e, "Could not record the review.")),
  });
  const closeFor = useMutation({
    mutationFn: (s: CashierSession) => supervisorCloseCashierSession(s.id, { countedCash: counted, expectedVersion: s.version, note: text.trim() }),
    onSuccess: () => { toast.success("Session closed for the cashier"); setOpenId(null); setText(""); setCounted(""); onChanged(); },
    onError: (e: unknown) => toast.error(errText(e, "Could not close the session.")),
  });
  const needsReview = sessions.filter((s) => canReview && s.status === "CLOSED" && s.discrepancyStatus === "PENDING_REVIEW");
  const othersOpen = sessions.filter((s) => canSupervise && s.status === "OPEN" && s.id !== myId);
  return (
    <Panel title="For supervisors">
      <div className="grid gap-3 p-4 text-sm" data-testid="supervisor-panel">
        {needsReview.length === 0 && othersOpen.length === 0 && <p className="text-subtle">Nothing waiting for you.</p>}
        {needsReview.map((s) => (
          <div key={s.id} className="rounded-md border border-hairline p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{OUTLET_NAME[s.businessUnitId] ?? s.businessUnitId} · variance <b>{money(s.cashVariance)}</b></span>
              <button type="button" className="btn-ghost px-3 py-1 text-xs" onClick={() => setOpenId(openId === s.id ? null : s.id)}>Review</button>
            </div>
            {openId === s.id && (
              <div className="mt-2 grid gap-2">
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="What did you find?" className="rounded-md border border-hairline bg-background p-2" />
                <button type="button" disabled={review.isPending || text.trim().length < 3} onClick={() => review.mutate(s.id)} className="btn-primary px-3 py-1.5 text-xs">Record review</button>
              </div>
            )}
          </div>
        ))}
        {othersOpen.map((s) => (
          <div key={s.id} className="rounded-md border border-hairline p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>Open: {OUTLET_NAME[s.businessUnitId] ?? s.businessUnitId} · {s.collectionPoint}</span>
              <button type="button" className="btn-ghost px-3 py-1 text-xs" onClick={() => setOpenId(openId === s.id ? null : s.id)}>Close for cashier</button>
            </div>
            {openId === s.id && (
              <div className="mt-2 grid gap-2">
                <input inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="Counted cash" className="h-10 rounded-md border border-hairline bg-background px-2" />
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Why are you closing it for them?" className="rounded-md border border-hairline bg-background p-2" />
                <button type="button" disabled={closeFor.isPending || !counted || text.trim().length < 3} onClick={() => closeFor.mutate(s)} className="btn-primary px-3 py-1.5 text-xs">Close session</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}
