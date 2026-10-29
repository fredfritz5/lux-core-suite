import { api } from "./client";

// P3-01 - typed contract for the shared cashier-session service (P2-01). Money values are 2-decimal strings.
export interface CashierSession {
  id: string;
  propertyId: string;
  businessUnitId: string;
  collectionPoint: string;
  status: "OPEN" | "CLOSED";
  version: number;
  openedByStaffId: string;
  openedAt: string;
  openingFloat: string;
  closedAt: string | null;
  closeMode: "SELF" | "SUPERVISOR" | null;
  countedCash: string | null;
  expectedCash: string | null;
  cashVariance: string | null;
  discrepancyStatus: "NONE" | "PENDING_REVIEW" | "REVIEWED";
  reviewNote: string | null;
}
export interface SessionTotals {
  openingFloat: string;
  cash: { collected: string; refundedInSession: string; expected: string };
  nonCash: Record<string, { collected: string; refundedInSession: string }>;
  counts: { completed: number; refunded: number; pending: number; failed: number };
  pending: { count: number; amount: string };
  postCloseRefunds: { count: number; amount: string };
}
export interface Reconciliation {
  session: CashierSession;
  totals: SessionTotals;
  expectedCash: string;
  countedCash: string | null;
  cashVariance: string | null;
  explanation: string;
  blockers: { code: string; count: number; amount?: string; message?: string }[];
  canClose: boolean;
  unattributedCollections?: { count: number; amount: string } | null;
}
export interface SessionTransaction {
  id: string;
  createdAt: string;
  method: string;
  status: "PENDING" | "COMPLETED" | "FAILED" | "REFUNDED";
  amount: string;
  referenceType: string | null;
  refundedAt: string | null;
}
export interface Outlet {
  businessUnitId: string;
  label: string;
  collectionPoints: string[];
}

export const getOutlets = () => api.get<{ propertyId: string; outlets: Outlet[] }>("/cashier-sessions/outlets");
export const getMySession = () => api.get<{ session: CashierSession | null }>("/cashier-sessions/mine");
export const openCashierSession = (input: { businessUnitId: string; collectionPoint?: string; openingFloat?: string }) => api.post<CashierSession>("/cashier-sessions", input);
export const getCashierSession = (id: string) => api.get<{ session: CashierSession; totals: SessionTotals }>(`/cashier-sessions/${id}`);
export const listSessionTransactions = (id: string) => api.get<{ items: SessionTransaction[]; nextCursor: string | null }>(`/cashier-sessions/${id}/transactions?limit=200`);
export const getReconciliation = (id: string, countedCash?: string) => api.get<Reconciliation>(`/cashier-sessions/${id}/reconciliation${countedCash ? `?countedCash=${encodeURIComponent(countedCash)}` : ""}`);
export const closeCashierSession = (id: string, input: { countedCash: string; expectedVersion: number; note?: string }) => api.post<{ session: CashierSession; totals: SessionTotals }>(`/cashier-sessions/${id}/close`, input);
export const supervisorCloseCashierSession = (id: string, input: { countedCash: string; expectedVersion: number; note: string }) => api.post<{ session: CashierSession }>(`/cashier-sessions/${id}/supervisor-close`, input);
export const reviewCashierSession = (id: string, note: string) => api.post<CashierSession>(`/cashier-sessions/${id}/review`, { note });
export const listCashierSessions = (opts: { status?: string; discrepancy?: string; limit?: number } = {}) => {
  const q = new URLSearchParams();
  if (opts.status) q.set("status", opts.status);
  if (opts.discrepancy) q.set("discrepancy", opts.discrepancy);
  q.set("limit", String(opts.limit ?? 25));
  return api.get<{ items: CashierSession[]; nextCursor: string | null }>(`/cashier-sessions?${q}`);
};

export const money = (v: string | null | undefined) => (v === null || v === undefined ? "-" : Number(v).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
export const OUTLET_NAME: Record<string, string> = { accommodation: "Front desk", restaurant: "Restaurant", bar: "Bar", coffee_shop: "Coffee shop" };
