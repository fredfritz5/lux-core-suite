import { ConferenceBookingStatus } from "@prisma/client";

// A conference/event booking starts as an unconfirmed inquiry, unlike
// Bar/Coffee Shop/Spa which start as an already-committed order —
// events are commonly quoted and negotiated before being confirmed.
const VALID_TRANSITIONS: Record<ConferenceBookingStatus, ConferenceBookingStatus[]> = {
  INQUIRY: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: ["PAID"],
  PAID: [],
  CANCELLED: [],
};

export class InvalidConferenceBookingTransitionError extends Error {
  constructor(from: ConferenceBookingStatus, to: ConferenceBookingStatus) {
    super(`Cannot move a booking from ${from} to ${to}`);
  }
}

export function assertValidConferenceBookingTransition(from: ConferenceBookingStatus, to: ConferenceBookingStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidConferenceBookingTransitionError(from, to);
  }
}
