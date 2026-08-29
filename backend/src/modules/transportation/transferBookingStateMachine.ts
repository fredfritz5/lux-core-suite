import { TransferBookingStatus } from "@prisma/client";

// A trip's real-world lifecycle: requested -> confirmed by dispatch ->
// assigned a driver+vehicle -> en route to pickup -> arrived at pickup ->
// in progress (guest aboard) -> completed -> paid. EPIC 1 gap-closure —
// ASSIGNED/ARRIVED/IN_PROGRESS added; the old REQUESTED->CONFIRMED->
// EN_ROUTE->COMPLETED chain collapsed 3 real dispatch states into one.
const VALID_TRANSITIONS: Record<TransferBookingStatus, TransferBookingStatus[]> = {
  REQUESTED: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["ASSIGNED", "CANCELLED"],
  ASSIGNED: ["EN_ROUTE", "CANCELLED"],
  EN_ROUTE: ["ARRIVED", "CANCELLED"],
  ARRIVED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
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
