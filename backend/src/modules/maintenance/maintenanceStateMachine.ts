import { MaintenanceStatus } from "@prisma/client";

// ASSIGNED can go back to REPORTED (unassign) as well as forward — the
// only truly terminal states are COMPLETED and CANCELLED. Cancellation is
// reachable from every non-terminal state: a maintenance issue can turn
// out to be a non-issue (guest error, already fixed some other way) at
// any point before it's actually done.
const VALID_TRANSITIONS: Record<MaintenanceStatus, MaintenanceStatus[]> = {
  REPORTED: ["ASSIGNED", "CANCELLED"],
  ASSIGNED: ["REPORTED", "IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export class InvalidMaintenanceTransitionError extends Error {
  constructor(from: MaintenanceStatus, to: MaintenanceStatus) {
    super(`Cannot move a maintenance task from ${from} to ${to}`);
  }
}

export function assertValidMaintenanceTransition(from: MaintenanceStatus, to: MaintenanceStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidMaintenanceTransitionError(from, to);
  }
}
