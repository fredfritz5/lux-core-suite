import { Prisma } from "@prisma/client";

// P2-02 safety closure — the ONE place that decides "does a configured policy require approval for this refund?".
// It has no dependencies on the approval service or the payment service, so every pathway that can refund money (the
// refund service, and the four void flows that mark a payment REFUNDED) can import it without a cycle and none can
// invent its own, weaker answer. With no matching policy (the default) nothing is ever required.

type Tx = Prisma.TransactionClient;

export class ApprovalRequiredError extends Error {
  readonly exposeToClient = true;
  readonly httpStatus = 409;
  readonly code = "APPROVAL_REQUIRED";
  get details() {
    return { operationType: this.operationType, subjectId: this.subjectId };
  }
  constructor(
    public readonly operationType: string,
    public readonly subjectId: string,
    public readonly policyId: string,
  ) {
    super("This refund must be requested and approved before it can be carried out.");
  }
}

// P2-03 stabilization - a payment held by a payment PROVIDER (M-Pesa / card via the gateway) can only be returned by the
// provider. Marking it REFUNDED because its order was voided would tell the books (and the customer) that money came back
// when it did not. So a void that would touch such a payment is refused BEFORE anything changes, and the refund must be
// carried out through the shared refund service (policy gate, provider reversal, uncertain-outcome handling, audit) first.
// Cash and other non-provider payments keep their existing, truthful local reversal.
export class ProviderRefundRequiredError extends Error {
  readonly exposeToClient = true;
  readonly httpStatus = 409;
  readonly code = "PROVIDER_REFUND_REQUIRED";
  get details() {
    return { paymentIds: this.paymentIds, hint: "Refund these payments through the refund service first, then repeat the void." };
  }
  constructor(public readonly paymentIds: string[]) {
    super("This order was paid through a payment provider. Refund the payment through the provider first, then void the order.");
  }
}

export interface PolicyScope {
  propertyId: string | null;
  businessUnitId: string | null;
  amount: string | null;
}

// Most specific active policy that applies to the scope: property, then unit, then a bounded amount band; ties go to the
// newest. A band needs an amount to compare; an unbounded side is genuinely unbounded (never "unlimited authority").
export async function findApplicablePolicy(tx: Tx, tenantId: string, operationType: string, scope: PolicyScope) {
  const policies = await tx.approvalPolicy.findMany({
    where: {
      tenantId,
      operationType,
      status: "ACTIVE",
      AND: [
        { OR: [{ propertyId: null }, ...(scope.propertyId ? [{ propertyId: scope.propertyId }] : [])] },
        { OR: [{ businessUnitId: null }, ...(scope.businessUnitId ? [{ businessUnitId: scope.businessUnitId }] : [])] },
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const amount = scope.amount === null ? null : new Prisma.Decimal(scope.amount);
  const applicable = policies.filter((p) => {
    if (p.minAmount === null && p.maxAmount === null) return true;
    if (amount === null) return false;
    return (p.minAmount === null || amount.gte(p.minAmount)) && (p.maxAmount === null || amount.lte(p.maxAmount));
  });
  const score = (p: (typeof policies)[number]) => (p.propertyId ? 4 : 0) + (p.businessUnitId ? 2 : 0) + (p.minAmount !== null || p.maxAmount !== null ? 1 : 0);
  return applicable.sort((a, b) => score(b) - score(a))[0] ?? null;
}

export const PAYMENT_REFUND_OPERATION = "PAYMENT_REFUND";

type PaymentScope = { id: string; propertyId: string; businessUnitId: string; amount: Prisma.Decimal; gatewayPaymentId?: string | null };

// Throws ApprovalRequiredError when a REQUIRE_APPROVAL policy covers this payment's refund.
export async function assertRefundNotGated(tx: Tx, tenantId: string, payment: PaymentScope): Promise<void> {
  const policy = await findApplicablePolicy(tx, tenantId, PAYMENT_REFUND_OPERATION, {
    propertyId: payment.propertyId,
    businessUnitId: payment.businessUnitId,
    amount: payment.amount.toFixed(2),
  });
  if (policy?.directExecution === "REQUIRE_APPROVAL") throw new ApprovalRequiredError(PAYMENT_REFUND_OPERATION, payment.id, policy.id);
}

// Void flows refund the order's completed payments as a side effect. If ANY of them is covered by a REQUIRE_APPROVAL
// policy the whole void is refused before anything changes: the refund must first go through the approval path, after
// which the order's void proceeds (its payments are then already REFUNDED). Called inside the void's own transaction.
export async function assertVoidRefundsNotGated(tx: Tx, tenantId: string, payments: PaymentScope[]): Promise<void> {
  const providerPaid = payments.filter((p) => p.gatewayPaymentId);
  if (providerPaid.length > 0) throw new ProviderRefundRequiredError(providerPaid.map((p) => p.id));
  for (const payment of payments) await assertRefundNotGated(tx, tenantId, payment);
}

// Defence in depth for the approval-executed path: only a request that is genuinely APPROVED, for THIS payment, and
// currently claimed for execution may skip the gate.
export async function isApprovedRefundExecution(tx: Tx, tenantId: string, approvalId: string, paymentId: string): Promise<boolean> {
  const row = await tx.approvalRequest.findFirst({
    where: { id: approvalId, tenantId, operationType: PAYMENT_REFUND_OPERATION, subjectType: "payment", subjectId: paymentId, status: "APPROVED", executionStatus: "EXECUTING" },
    select: { id: true },
  });
  return row !== null;
}
