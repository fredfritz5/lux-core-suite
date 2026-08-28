import type { Prisma } from "@prisma/client";

// Restaurant Business Unit Program — closes the M-Pesa gap: CASH/CARD
// payments settle synchronously (the caller's own request knows the
// moment payment completed and can flip the order to PAID inline), but
// an M-Pesa payment only completes later, asynchronously, when
// Safaricom's callback arrives — and paymentService.ts's
// handleMpesaCallback is deliberately generic (it has no idea what a
// "kitchen order" is, and shouldn't). This is the seam that lets it
// settle whichever order a payment belongs to without paymentService.ts
// importing kitchenService.ts (which already imports paymentService.ts —
// a reverse import would be circular). Each order-owning module
// registers its own "mark PAID once balance is 0" handler once at
// load time; the payment module only ever calls through this registry,
// never a concrete module directly. The same registry a future Bar/
// Coffee Shop M-Pesa integration would use too.
type SettlementHandler = (tx: Prisma.TransactionClient, tenantId: string, referenceId: string) => Promise<void>;

const handlers = new Map<string, SettlementHandler>();

export function registerOrderSettlementHandler(referenceType: string, handler: SettlementHandler): void {
  handlers.set(referenceType, handler);
}

export async function settleReferencedOrderIfApplicable(
  tx: Prisma.TransactionClient,
  tenantId: string,
  referenceType: string | null,
  referenceId: string | null,
): Promise<void> {
  if (!referenceType || !referenceId) return;
  const handler = handlers.get(referenceType);
  if (handler) await handler(tx, tenantId, referenceId);
}
