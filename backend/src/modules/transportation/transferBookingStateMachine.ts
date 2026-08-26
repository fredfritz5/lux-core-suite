import { TransferBookingStatus } from "@prisma/client";

// A trip's real-world lifecycle: requested -> confirmed by dispatch ->
// en route -> completed -> paid. EN_ROUTE is the one state with no
// analogue in Bar/Coffee Shop/Spa/Conference — Transportation is the
// only unit where the "order" itself physically moves.
const VALID_TRANSITIONS: Record<TransferBookingStatus, TransferBookingStatus[]> = {
  REQUESTED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["EN_ROUTE", "CANCELLED"],
  EN_ROUTE: ["COMPLETED", "CANCELLED"],
  COMPLETED: ["PAID"],
  PAID: [],
  CANCELLED: [],
};

export class InvalidTransferBookingTransitionError extends Error {
  constructor(from: TransferBookingStatus, to: TransferBookingStatus) {
    super(`Cannot move a booking from ${from} to ${to}`);
  }
}

export function assertValidTransferBookingTransition(from: TransferBookingStatus, to: TransferBookingStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidTransferBookingTransitionError(from, to);
  }
}
