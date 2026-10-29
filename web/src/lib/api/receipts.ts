import { api } from "./client";

// P3-01 - receipts (P2-04). A receipt is a payment receipt, NOT a fiscal (eTIMS) invoice; the document says so itself.
export interface Receipt {
  id: string;
  kind: "RECEIPT" | "REFUND_NOTE";
  receiptNumber: string;
  paymentId: string;
  amount: string;
  method: string;
  issuedAt: string;
  paymentStatus?: string;
  refundNote?: { id: string; receiptNumber: string } | null;
  history?: { action: string; actorUserId: string | null; createdAt: string }[];
}
// Issue-or-retrieve (idempotent): never creates a second receipt; refuses a payment that is not completed.
export const issueReceipt = (paymentId: string) => api.post<Receipt>("/receipts", { paymentId });
export const getReceipt = (id: string) => api.get<Receipt>(`/receipts/${id}`);
export const previewReceipt = (id: string) => api.get<{ receiptNumber: string; html: string }>(`/receipts/${id}/print?format=json`);
export const recordPrint = (id: string) => api.post<{ receiptNumber: string; copy: number; action: string; html: string }>(`/receipts/${id}/reprint`, { channel: "PRINT" });
