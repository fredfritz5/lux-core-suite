import { PurchaseOrderStatus } from "@prisma/client";

const VALID_TRANSITIONS: Record<PurchaseOrderStatus, PurchaseOrderStatus[]> = {
  REQUESTED: ["ORDERED"],
  ORDERED: ["RECEIVED"],
  RECEIVED: ["PAID"],
  PAID: [],
};

export class InvalidPurchaseOrderTransitionError extends Error {
  constructor(from: PurchaseOrderStatus, to: PurchaseOrderStatus) {
    super(`Cannot move a purchase order from ${from} to ${to}`);
  }
}

export function assertValidPurchaseOrderTransition(from: PurchaseOrderStatus, to: PurchaseOrderStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidPurchaseOrderTransitionError(from, to);
  }
}
