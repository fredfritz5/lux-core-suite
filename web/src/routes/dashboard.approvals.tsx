import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ClipboardCheck, Loader2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { useNavForRole } from "@/lib/role-nav";
import { ApiError } from "@/lib/api/client";
import { OUTLET_NAME, money } from "@/lib/api/cashier";
import {
  approveApproval,
  cancelApproval,
  executeApproval,
  getApproval,
  listApprovalHistory,
  listMyApprovals,
  listPendingApprovals,
  reconcileApproval,
  refundProgress,
  rejectApproval,
  type Approval,
} from "@/lib/api/approvals";

// P3-02 - one approvals screen for every business (Restaurant-only, Bar-only, hotels...). Three views: what I can decide, what
// I asked for, and the history I may see. The server decides who sees what; this page only shows it. Only refunds are
// approval-integrated today, so only refunds appear; nothing else is offered.
//
// The wording is deliberate: APPROVED is not REFUNDED. A refund is "completed" only when the server says it was carried out,
// and an unconfirmed outcome is shown as a problem to investigate, never as success.
export const Route = createFileRoute("/dashboard/approvals")({
  head: () => ({ meta: [{ title: "Approvals" }, { name: "robots", content: "noindex" }] }),
  validateSearch: (s: Record<string, unknown>) => ({ open: typeof s.open === "string" ? s.open : undefined }),
  component: () => <ApprovalsPage />,
});

type Tab = "decide" | "mine" | "history";
const TONE: Record<string, string> = { good: "text-emerald-700", warn: "text-amber-700", bad: "text-destructive", neutral: "text-subtle" };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "-");
const errText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : e instanceof Error ? e.message : fallback);
const TYPE_LABEL: Record<string, string> = { PAYMENT_REFUND: "Refund of a payment" };

function ApprovalsPage() {
  const { user, isLoading, isReady } = useRequireAuth();
  const navItems = useNavForRole();
  const search = Route.useSearch();
  const [tab, setTab] = useState<Tab>("decide");
  const [openId, setOpenId] = useState<string | undefined>(search.open);
  useEffect(() => {
    if (search.open) setOpenId(search.open);
  }, [search.open]);

  const pending = useQuery({ queryKey: ["approvals-pending"], queryFn: listPendingApprovals, enabled: isReady, refetchInterval: 20_000 });
  const mine = useQuery({ queryKey: ["approvals-mine"], queryFn: listMyApprovals, enabled: isReady, refetchInterval: 20_000 });
  const history = useQuery({ queryKey: ["approvals-history"], queryFn: () => listApprovalHistory(), enabled: isReady && tab === "history" });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }
  const list = tab === "decide" ? pending.data?.items : tab === "mine" ? mine.data?.items : history.data?.items;
  const loading = tab === "decide" ? pending.isLoading : tab === "mine" ? mine.isLoading : history.isLoading;

  return (
    <OpsShell brand="Hospitality" role={`Approvals · ${user!.email}`} items={navItems} propertySwitcher>
      <div className="flex flex-wrap items-center gap-3">
        <ClipboardCheck className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Approvals</h1>
        <span className="rounded-full bg-primary-wash px-2 py-0.5 text-xs text-primary" data-testid="pending-count">{pending.data?.items.length ?? 0} waiting for you</span>
      </div>
      <p className="mt-2 text-sm text-subtle">Refund requests only, for now. Other kinds of approval are not available yet.</p>

      <div className="mt-4 flex flex-wrap gap-2" role="tablist">
        {([["decide", "To decide"], ["mine", "My requests"], ["history", "History"]] as [Tab, string][]).map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={tab === k ? "btn-primary px-4 py-2 text-sm" : "btn-ghost px-4 py-2 text-sm"} data-testid={`tab-${k}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <Panel title={tab === "decide" ? "Waiting for a decision" : tab === "mine" ? "Requests I made" : "History"}>
          {loading ? (
            <div className="grid h-20 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>
          ) : (list ?? []).length === 0 ? (
            <p className="p-5 text-sm text-subtle" data-testid="empty-approvals">{tab === "decide" ? "Nothing is waiting for your decision." : "Nothing here."}</p>
          ) : (
            <ul className="divide-y divide-hairline" data-testid="approval-list">
              {(list ?? []).map((a) => {
                const prog = refundProgress(a);
                return (
                  <li key={a.id}>
                    <button type="button" onClick={() => setOpenId(a.id)} className={`block w-full p-4 text-left hover:bg-accent ${openId === a.id ? "bg-primary-wash" : ""}`} data-testid="approval-row">
                      <div className="flex items-center justify-between gap-2 text-sm font-medium">
                        <span>{TYPE_LABEL[a.operationType] ?? a.operationType}</span>
                        <span className="tabular-nums">{money(a.amount)}</span>
                      </div>
                      <div className="mt-0.5 text-xs text-subtle">{a.businessUnitId ? `${OUTLET_NAME[a.businessUnitId] ?? a.businessUnitId} · ` : ""}{a.requestedByName ?? "A colleague"} · {when(a.createdAt)}</div>
                      <div className={`mt-1 text-xs ${TONE[prog.tone]}`}>{prog.label}</div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title="Request">{openId ? <Detail key={openId} id={openId} myId={user!.id} /> : <p className="p-5 text-sm text-subtle">Choose a request to see the details.</p>}</Panel>
      </div>
    </OpsShell>
  );
}

function Detail({ id, myId }: { id: string; myId: string }) {
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const q = useQuery({ queryKey: ["approval", id], queryFn: () => getApproval(id), retry: false });
  const refresh = () => {
    for (const k of ["approval", "approvals-pending", "approvals-mine", "approvals-history"]) qc.invalidateQueries({ queryKey: [k] });
  };
  const run = <T,>(fn: () => Promise<T>, ok: string) => ({
    mutationFn: fn,
    onSuccess: () => { toast.success(ok); setNote(""); refresh(); },
    onError: (e: unknown) => { toast.error(errText(e, "That did not work.")); refresh(); },
  });
  const approve = useMutation(run(() => approveApproval(id, note.trim() || undefined), "Approved. The refund has NOT been made yet."));
  const reject = useMutation(run(() => rejectApproval(id, note.trim()), "Rejected"));
  const cancel = useMutation(run(() => cancelApproval(id), "Request withdrawn"));
  const execute = useMutation(run(() => executeApproval(id), "Refund carried out"));
  const reconcile = useMutation({
    mutationFn: () => reconcileApproval(id),
    onSuccess: (r) => { toast[r.outcome === "UNKNOWN" ? "warning" : "success"](r.detail); refresh(); },
    onError: (e: unknown) => { toast.error(errText(e, "Could not check with the provider.")); refresh(); },
  });

  if (q.isLoading) return <div className="grid h-20 place-items-center"><Loader2 className="h-5 w-5 animate-spin text-subtle" /></div>;
  if (q.error || !q.data) return <p className="p-5 text-sm text-subtle" data-testid="approval-unavailable">This request is not available to you.</p>;
  const a = q.data;
  const prog = refundProgress(a);
  const own = a.requestedByUserId === myId;
  const now = a.context.now as Record<string, string> | null;
  const decided = a.status !== "PENDING";

  return (
    <div className="grid gap-3 p-5 text-sm" data-testid="approval-detail">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-lg font-semibold">{TYPE_LABEL[a.operationType] ?? a.operationType} · {money(a.amount)}</div>
          <div className="text-xs text-subtle">{a.businessUnitId ? `${OUTLET_NAME[a.businessUnitId] ?? a.businessUnitId} · ` : ""}asked by {own ? "you" : (a.requestedByName ?? "a colleague")} · {when(a.createdAt)}</div>
        </div>
      </div>
      <p className={`rounded-md p-3 font-medium ${a.execution.status === "EXECUTED" ? "bg-emerald-50" : "bg-primary-wash"} ${TONE[prog.tone]}`} data-testid="progress">{prog.label}</p>
      <div><div className="text-xs text-subtle">Reason given</div><div>{a.reason}</div></div>
      {now && (
        <div className="rounded-md border border-hairline p-3" data-testid="subject-now">
          <div className="text-xs text-subtle">The payment right now</div>
          <div>{String(now.method ?? "").toLowerCase()} · {money(now.amount)} · <b>{String(now.status ?? "").toLowerCase()}</b></div>
        </div>
      )}
      {a.decidedAt && <div className="text-xs text-subtle">{a.status === "APPROVED" ? "Approved" : a.status === "REJECTED" ? "Rejected" : "Closed"} by {a.decidedByName ?? "a manager"} · {when(a.decidedAt)}{a.decisionNote ? ` · "${a.decisionNote}"` : ""}</div>}
      {a.execution.status === "EXECUTION_FAILED" && a.execution.error && <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive" data-testid="exec-error">Last attempt: {a.execution.error}</p>}

      {a.status === "PENDING" && !own && (
        <div className="grid gap-2" data-testid="decide-box">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (required to reject)" maxLength={500} className="h-10 rounded-md border border-hairline bg-background px-3" data-testid="decision-note" />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={approve.isPending} onClick={() => approve.mutate()} className="btn-primary px-4 py-2" data-testid="approve-btn">Approve</button>
            <button type="button" disabled={reject.isPending || note.trim().length < 3} onClick={() => reject.mutate()} className="btn-ghost px-4 py-2 text-destructive" data-testid="reject-btn">Reject</button>
          </div>
          <p className="text-xs text-subtle">Approving gives permission to refund. The money is only returned when the refund is carried out.</p>
        </div>
      )}
      {a.status === "PENDING" && own && (
        <div className="grid gap-2" data-testid="own-pending">
          <p className="text-xs text-subtle">You asked for this, so a different manager has to decide it.</p>
          <button type="button" onClick={() => cancel.mutate()} disabled={cancel.isPending} className="btn-ghost px-4 py-2" data-testid="cancel-btn">Withdraw my request</button>
        </div>
      )}
      {a.status === "APPROVED" && a.execution.status !== "EXECUTED" && !a.execution.needsReconciliation && a.execution.status !== "EXECUTING" && !own && (
        <div className="grid gap-2" data-testid="execute-box">
          <button type="button" onClick={() => execute.mutate()} disabled={execute.isPending} className="btn-primary px-4 py-2" data-testid="execute-btn">Carry out the refund now</button>
          <p className="text-xs text-subtle">This sends the refund. If the payment was by M-Pesa or card, the payment provider must confirm it before it counts as returned.</p>
        </div>
      )}
      {a.status === "APPROVED" && a.execution.needsReconciliation && !own && (
        <div className="grid gap-2" data-testid="reconcile-box">
          <p className="rounded-md bg-destructive/10 p-2 text-xs text-destructive">We do not know whether the provider returned the money. Do not try the refund again. Check with the provider first.</p>
          <button type="button" onClick={() => reconcile.mutate()} disabled={reconcile.isPending} className="btn-primary px-4 py-2" data-testid="reconcile-btn">Check with the payment provider</button>
        </div>
      )}
      {decided && own && a.status === "APPROVED" && a.execution.status !== "EXECUTED" && <p className="text-xs text-subtle">A manager will carry out the refund. You will see it here when it is done.</p>}

      <div>
        <div className="text-xs text-subtle">What happened</div>
        <ol className="mt-1 grid gap-1 text-xs" data-testid="approval-history">
          {a.history.map((h) => <li key={h.id}>{when(h.createdAt)} · {h.action.toLowerCase().replace(/_/g, " ")}{h.actorName ? ` · ${h.actorName}` : ""}{h.note ? ` · "${h.note}"` : ""}</li>)}
        </ol>
      </div>
    </div>
  );
}
