import { ReservationStatus } from "@prisma/client";

// CHECKING_IN is a real, visible "reception is actively processing this
// guest right now" state — not forced on every check-in, though: CONFIRMED
// → CHECKED_IN directly is still allowed, for the express one-click path
// (a guest who already completed pre-arrival registration online needs no
// intermediate processing step). CHECKING_IN is for the walk-in/longer
// case where that's actually true.
const VALID_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  CONFIRMED: ["CHECKING_IN", "CHECKED_IN", "CANCELLED", "NO_SHOW"],
  CHECKING_IN: ["CHECKED_IN", "CANCELLED"],
  CHECKED_IN: ["CHECKED_OUT"],
  CHECKED_OUT: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export class InvalidStatusTransitionError extends Error {
  constructor(from: ReservationStatus, to: ReservationStatus) {
    super(`Cannot move a reservation from ${from} to ${to}`);
  }
}

export function assertValidTransition(from: ReservationStatus, to: ReservationStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidStatusTransitionError(from, to);
  }
}
