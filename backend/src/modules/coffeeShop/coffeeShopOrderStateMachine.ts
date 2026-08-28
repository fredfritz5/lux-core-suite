import { CoffeeShopOrderStatus } from "@prisma/client";

// Same shape as barOrderStateMachine.ts — counter/walk-up service, not
// room-delivered, so PAID (not DELIVERED) is the terminal success state.
// VOIDED reached only via voidCoffeeShopOrder directly (bypassing this
// map, same as Bar/Kitchen's own VOIDED), from SERVED or PAID.
const VALID_TRANSITIONS: Record<CoffeeShopOrderStatus, CoffeeShopOrderStatus[]> = {
  OPEN: ["PREPARING", "CANCELLED"],
  PREPARING: ["SERVED", "CANCELLED"],
  SERVED: ["PAID", "CANCELLED"],
  PAID: [],
  VOIDED: [],
  CANCELLED: [],
};

export class InvalidCoffeeShopOrderTransitionError extends Error {
  constructor(from: CoffeeShopOrderStatus, to: CoffeeShopOrderStatus) {
    super(`Cannot move an order from ${from} to ${to}`);
  }
}

export function assertValidCoffeeShopOrderTransition(from: CoffeeShopOrderStatus, to: CoffeeShopOrderStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidCoffeeShopOrderTransitionError(from, to);
  }
}
