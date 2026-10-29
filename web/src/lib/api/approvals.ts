import { api } from "./client";

// P3-02 - typed contract for the shared approval engine (P2-02). Only PAYMENT_REFUND is integrated end to end; any other
// operation type is refused by the server, and this client deliberately offers none.
export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED" | "EXPIRED";
export interface Approval {
  id: string;
  operationType: string;
  subjectType: string;
  subjectId: string;
  propertyId: string | null;
  businessUnitId: string | null;
  requestedByUserId: string;
  requestedByName?: string | null;
  decidedByName?: string | null;
  reason: string;
  amount: string | null;
  status: ApprovalStatus;
  effectiveStatus: ApprovalStatus;
  version: number;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  decidedByUserId: string | null;
  decisionNote: string | null;
  execution: {
    status: "NOT_EXECUTED" | "EXECUTING" | "EXECUTED" | "EXECUTION_FAILED";
    attempts: number;
    executedAt: string | null;
    error: string | null;
    resultResourceId: string | null;
    uncertain: boolean;
    needsReconciliation: boolean;
  };
}
export interface ApprovalDetail extends Approval {
  history: { id: string; action: string; actorUserId: string | null; actorName?: string | null; note: string | null; createdAt: string }[];
  context: { atRequest: Record<string, unknown> | null; now: Record<string, unknown> | null };
}

export const requestRefund = (paymentId: string, reason: string) => api.post<Approval>("/approvals", { operationType: "PAYMENT_REFUND", subjectId: paymentId, reason });
export const listMyApprovals = () => api.get<{ items: Approval[] }>("/approvals/mine");
export const listPendingApprovals = () => api.get<{ items: Approval[] }>("/approvals/pending");
export const listApprovalHistory = (status?: string) => api.get<{ items: Approval[]; nextCursor: string | null }>(`/approvals?limit=50${status ? `&status=${status}` : ""}`);
export const getApproval = (id: string) => api.get<ApprovalDetail>(`/approvals/${id}`);
export const approveApproval = (id: string, note?: string) => api.post<Approval>(`/approvals/${id}/approve`, { note });
export const rejectApproval = (id: string, note: string) => api.post<Approval>(`/approvals/${id}/reject`, { note });
export const cancelApproval = (id: string) => api.post<Approval>(`/approvals/${id}/cancel`, {});
export const executeApproval = (id: string) => api.post<Approval>(`/approvals/${id}/execute`, {});
export const reconcileApproval = (id: string) => api.post<{ outcome: string; detail: string; approval: Approval }>(`/approvals/${id}/reconcile`, {});

// The one honest sentence a person needs about where a refund stands. Approved is NOT refunded.
export function refundProgress(a: Approval): { label: string; tone: "neutral" | "good" | "warn" | "bad" } {
  if (a.execution.status === "EXECUTED") return { label: "Refund completed", tone: "good" };
  if (a.effectiveStatus === "REJECTED") return { label: "Rejected - no refund", tone: "bad" };
  if (a.effectiveStatus === "CANCELLED") return { label: "Withdrawn - no refund", tone: "neutral" };
  if (a.effectiveStatus === "EXPIRED") return { label: "Expired - no refund", tone: "neutral" };
  if (a.status === "PENDING") return { label: "Waiting for a manager's decision", tone: "warn" };
  if (a.execution.needsReconciliation || a.execution.uncertain) return { label: "Approved - the refund's outcome is not confirmed. Needs investigation.", tone: "bad" };
  if (a.execution.status === "EXECUTING") return { label: "Approved - the refund is being carried out", tone: "warn" };
  if (a.execution.status === "EXECUTION_FAILED") return { label: "Approved - the refund FAILED and has not been made", tone: "bad" };
  return { label: "Approved - the refund has not been carried out yet", tone: "warn" };
}
