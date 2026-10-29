import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import type { AuthContext } from "../auth/authMiddleware.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import { assertRefundAuthorized, completeLocalRefund, refundPayment, RefundNotAuthorizedError, RefundOutcomeUncertainError, RefundPendingAtProviderError } from "../payments/paymentService.js";
import { getRazzoPayPayment } from "../payments/razzoPayClient.js";
import { resolveStaffIdForUser } from "../staff/staffService.js";
import { SESSION_UNITS } from "../cashierSessions/cashierSessionService.js";

// P2-02 — the registry of operations that can be put behind an approval. The approval SERVICE is generic; each operation
// supplies four things: how to load its subject, who may REQUEST it, who may DECIDE/EXECUTE it, and how to run it through
// its own authoritative service. An operation that is not registered here cannot be requested — so "approval-integrated"
// in the reports means exactly "has an entry in this file whose execute() is the real service call".
//
// Authority is always a function of (acting login, property, business unit): the per-assignment resolver evaluates it
// against the SUBJECT's own scope recorded on the request, never against anything the client selected.

export interface ApprovalScope {
  propertyId: string | null;
  businessUnitId: string | null;
}

export interface ApprovalSubject extends ApprovalScope {
  amount: string | null;
  currency: string | null;
  snapshot: Record<string, unknown>;
}

// The operation ran something external whose outcome cannot be established from the failure alone. The approval layer
// records it as UNCERTAIN: no plain retry, no expiry — only reconciliation against the record of truth resolves it.
export class ExecutionOutcomeUncertainError extends Error {}

export type ReconcileResult = { outcome: "EXECUTED" | "NOT_EXECUTED" | "UNKNOWN"; resultResourceId?: string; detail: string };

export interface ApprovalOperation {
  type: string;
  subjectType: string;
  // The subject as it is NOW (under the caller's tenant RLS), or null when it does not exist.
  loadSubject(tx: Prisma.TransactionClient, subjectId: string): Promise<ApprovalSubject | null>;
  // A failure code when the subject cannot (or can no longer) be the target of this operation, else null.
  eligibility(subject: ApprovalSubject): string | null;
  // A failure code when the subject differs from what was approved (re-checked at execution), else null.
  changedSince(subject: ApprovalSubject, snapshot: Record<string, unknown>): string | null;
  canRequest(auth: AuthContext, scope: ApprovalScope): Promise<boolean>;
  // Authority to approve/reject AND to run the approved operation (evaluated live, again, at execution).
  canDecide(auth: AuthContext, scope: ApprovalScope): Promise<boolean>;
  // Runs the real operation through its authoritative service. Throws on failure; the approval layer records the outcome.
  execute(args: { auth: AuthContext; subjectId: string; reason: string; approvalId: string }): Promise<{ resultResourceId?: string }>;
  // Establishes — from the payment/provider record, WITHOUT repeating the operation — whether an uncertain or interrupted
  // execution actually happened. May finish the local half when the provider is verified to have completed its half.
  reconcile(args: { auth: AuthContext; subjectId: string; reason: string }): Promise<ReconcileResult>;
}

// ----------------------------------------------------------------------------------------------- PAYMENT_REFUND
// Subject = a Payment. Request authority = someone who collects at that outlet (the unit's settle key, or `payments`
// for Accommodation) or anyone with refund authority; decision/execution authority = refund authority for the payment's
// own property and business unit (exactly the check the direct refund route uses: assertRefundAuthorized). Execution is
// the existing refundPayment — status compare-and-swap, gateway reversal and audit all stay where they were.
const PAYMENT_REFUND: ApprovalOperation = {
  type: "PAYMENT_REFUND",
  subjectType: "payment",

  async loadSubject(tx, subjectId) {
    const p = await tx.payment.findUnique({ where: { id: subjectId } });
    if (!p) return null;
    return {
      propertyId: p.propertyId,
      businessUnitId: p.businessUnitId,
      amount: p.amount.toFixed(2),
      currency: null,
      snapshot: { status: p.status, method: p.method, amount: p.amount.toFixed(2), propertyId: p.propertyId, businessUnitId: p.businessUnitId },
    };
  },

  eligibility(subject) {
    return subject.snapshot.status === "COMPLETED" ? null : "SUBJECT_NOT_ELIGIBLE";
  },

  changedSince(subject, snapshot) {
    for (const key of ["status", "amount", "method", "propertyId", "businessUnitId"]) {
      if (subject.snapshot[key] !== snapshot[key]) return "SUBJECT_CHANGED";
    }
    return null;
  },

  async canRequest(auth, scope) {
    if (!scope.propertyId || !scope.businessUnitId) return false;
    const collectKey = SESSION_UNITS[scope.businessUnitId] ?? "payments";
    if (await hasPermissionInContext(auth, scope.propertyId, collectKey, { businessUnitId: scope.businessUnitId })) return true;
    return PAYMENT_REFUND.canDecide(auth, scope);
  },

  async canDecide(auth, scope) {
    if (!scope.propertyId || !scope.businessUnitId) return false;
    try {
      await assertRefundAuthorized(auth.tenantId, auth.role, scope.businessUnitId, { userId: auth.userId, propertyId: scope.propertyId });
      return true;
    } catch (error) {
      if (error instanceof RefundNotAuthorizedError) return false;
      throw error;
    }
  },

  async execute({ auth, subjectId, reason, approvalId }) {
    // Every refund must stay attributable to a workforce identity (same rule as the direct route).
    const refundedByStaffId = await resolveStaffIdForUser(auth.tenantId, auth.userId);
    if (!refundedByStaffId) throw new RefundNotAuthorizedError();
    // contextPropertyId is the payment's own property: this call is made by the approval layer, which has already
    // scoped the request; refundPayment still re-runs its own authorization against the payment's real scope.
    try {
      const payment = await refundPaymentForApproval(auth, subjectId, reason, refundedByStaffId, approvalId);
      return { resultResourceId: payment.id };
    } catch (error) {
      // "Sent to the provider but not confirmed" is treated exactly like an unknown outcome: no retry, no expiry, resolved
      // only by reconciliation against the provider's own status.
      if (error instanceof RefundOutcomeUncertainError || error instanceof RefundPendingAtProviderError) throw new ExecutionOutcomeUncertainError(error.message);
      throw error;
    }
  },

  // Order of evidence: our own payment row first (it is what every report reads), then the provider's record (read-only).
  async reconcile({ auth, subjectId, reason }) {
    const payment = await withTenant(auth.tenantId, (tx) => tx.payment.findUnique({ where: { id: subjectId } }));
    if (!payment) return { outcome: "UNKNOWN", detail: "The payment no longer exists." };
    if (payment.status === "REFUNDED") return { outcome: "EXECUTED", resultResourceId: payment.id, detail: "The payment is recorded as refunded." };
    if (payment.status !== "COMPLETED") return { outcome: "UNKNOWN", detail: `The payment is ${payment.status}; a person must investigate.` };
    if (!payment.gatewayPaymentId) {
      // No provider is involved: a COMPLETED local payment proves the local refund never committed.
      return { outcome: "NOT_EXECUTED", detail: "No provider is involved and the payment is still completed locally: the refund did not happen." };
    }
    let provider;
    try {
      provider = await getRazzoPayPayment(payment.gatewayPaymentId);
    } catch (error) {
      return { outcome: "UNKNOWN", detail: `The provider could not be asked (${error instanceof Error ? error.message.slice(0, 160) : "error"}). Nothing was changed.` };
    }
    if (provider.status === "REFUNDED") {
      // The provider already refunded: only our record catches up. NO second provider call is made.
      const refundedByStaffId = (await resolveStaffIdForUser(auth.tenantId, auth.userId)) ?? undefined;
      await completeLocalRefund(auth.tenantId, payment.id, { reason, refundedByStaffId }, "reconciled").catch((error) => {
        // A concurrent finisher is fine; anything else is surfaced.
        if (!(error as Error)?.message?.includes("completed payment")) throw error;
      });
      return { outcome: "EXECUTED", resultResourceId: payment.id, detail: "The provider reports the charge refunded; the local record was brought up to date without calling the provider again." };
    }
    if (provider.status === "SUCCESS") return { outcome: "NOT_EXECUTED", detail: "The provider reports the charge still settled and not refunded: the refund did not happen." };
    return { outcome: "UNKNOWN", detail: `The provider reports ${provider.status}; this needs a person to check the provider's dashboard. Nothing was changed.` };
  },
};

async function refundPaymentForApproval(auth: AuthContext, paymentId: string, reason: string, refundedByStaffId: string, approvalId: string) {
  const propertyId = await withTenant(auth.tenantId, async (tx) => (await tx.payment.findUniqueOrThrow({ where: { id: paymentId } })).propertyId);
  return refundPayment(auth.tenantId, paymentId, { reason, refundedByStaffId }, propertyId, auth.role, auth.userId, { approvalId });
}

export const APPROVAL_OPERATIONS: Readonly<Record<string, ApprovalOperation>> = {
  [PAYMENT_REFUND.type]: PAYMENT_REFUND,
};

// Operations the design names but that are NOT connected end to end yet (reported as "awaiting integration").
export const OPERATIONS_AWAITING_INTEGRATION = [
  "PAYMENT_VOID",
  "PAYMENT_ADJUSTMENT",
  "DISCOUNT",
  "COMPLIMENTARY",
  "CASH_VARIANCE_WRITE_OFF",
  "STOCK_ADJUSTMENT",
  "WASTAGE",
  "RATE_OVERRIDE",
  "PERIOD_REOPEN",
] as const;
