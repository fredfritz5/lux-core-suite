import { KitchenOrderStatus } from "@prisma/client";

// PAID and VOIDED are deliberately not reached via this transition map at
// all — they're set directly by kitchenService.payKitchenOrder/
// voidKitchenOrder (bypassing assertValidKitchenOrderTransition), the
// same way BarOrderStatus's own PAID is set by payBarOrder rather than
// through its own state machine. voidKitchenOrder enforces its own
// DELIVERED/PAID-only rule directly, not through this map.
const VALID_TRANSITIONS: Record<KitchenOrderStatus, KitchenOrderStatus[]> = {
  PENDING: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["DELIVERED"],
  DELIVERED: [],
  PAID: [],
  VOIDED: [],
  CANCELLED: [],
};

export class InvalidKitchenOrderTransitionError extends Error {
  constructor(from: KitchenOrderStatus, to: KitchenOrderStatus) {
    super(`Cannot move an order from ${from} to ${to}`);
  }
}

export function assertValidKitchenOrderTransition(from: KitchenOrderStatus, to: KitchenOrderStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidKitchenOrderTransitionError(from, to);
  }
}
