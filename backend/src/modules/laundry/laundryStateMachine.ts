import { LaundryStatus } from "@prisma/client";

const VALID_TRANSITIONS: Record<LaundryStatus, LaundryStatus[]> = {
  REQUESTED: ["IN_PROGRESS"],
  IN_PROGRESS: ["READY"],
  READY: ["DELIVERED"],
  DELIVERED: [],
};

export class InvalidLaundryTransitionError extends Error {
  constructor(from: LaundryStatus, to: LaundryStatus) {
    super(`Cannot move a laundry request from ${from} to ${to}`);
  }
}

export function assertValidLaundryTransition(from: LaundryStatus, to: LaundryStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidLaundryTransitionError(from, to);
  }
}
