import { PoolBookingStatus } from "@prisma/client";

// Simpler than Bar/Coffee Shop's OPEN->PREPARING->SERVED — a pool booking
// (activity slot + cabana rental) has no kitchen-style prep step, so it
// moves directly from OPEN to COMPLETED once the guest's session/rental
// is over, then PAID.
const VALID_TRANSITIONS: Record<PoolBookingStatus, PoolBookingStatus[]> = {
  OPEN: ["COMPLETED", "CANCELLED"],
  COMPLETED: ["PAID"],
  PAID: [],
  CANCELLED: [],
};

export class InvalidPoolBookingTransitionError extends Error {
  constructor(from: PoolBookingStatus, to: PoolBookingStatus) {
    super(`Cannot move a booking from ${from} to ${to}`);
  }
}

export function assertValidPoolBookingTransition(from: PoolBookingStatus, to: PoolBookingStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidPoolBookingTransitionError(from, to);
  }
}
