import { KitchenOrderStatus } from "@prisma/client";

const VALID_TRANSITIONS: Record<KitchenOrderStatus, KitchenOrderStatus[]> = {
  PENDING: ["PREPARING", "CANCELLED"],
  PREPARING: ["READY", "CANCELLED"],
  READY: ["DELIVERED"],
  DELIVERED: [],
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
