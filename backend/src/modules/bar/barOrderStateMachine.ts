import { BarOrderStatus } from "@prisma/client";

// A bar ticket's lifecycle isn't a kitchen ticket's — there's no
// "delivered" step (drinks are served at the bar/table directly), but
// there is a PAID state a kitchen order doesn't need, since the folio/
// guest-charge model only exists for Accommodation-linked orders and a
// walk-in bar tab is settled directly against this order.
// VOIDED reached only via voidBarOrder directly (bypassing this map, same
// as KitchenOrder's own VOIDED — a reversal after the fact, not a normal
// forward transition), from SERVED or PAID.
const VALID_TRANSITIONS: Record<BarOrderStatus, BarOrderStatus[]> = {
  OPEN: ["PREPARING", "CANCELLED"],
  PREPARING: ["SERVED", "CANCELLED"],
  SERVED: ["PAID", "CANCELLED"],
  PAID: [],
  VOIDED: [],
  CANCELLED: [],
};

export class InvalidBarOrderTransitionError extends Error {
  constructor(from: BarOrderStatus, to: BarOrderStatus) {
    super(`Cannot move an order from ${from} to ${to}`);
  }
}

export function assertValidBarOrderTransition(from: BarOrderStatus, to: BarOrderStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidBarOrderTransitionError(from, to);
  }
}
