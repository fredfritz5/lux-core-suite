import { ReservationStatus } from "@prisma/client";

const VALID_TRANSITIONS: Record<ReservationStatus, ReservationStatus[]> = {
  CONFIRMED: ["CHECKED_IN", "CANCELLED", "NO_SHOW"],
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
