import { SpaAppointmentStatus } from "@prisma/client";

// A spa appointment is a single scheduled service, not a cart — its own
// lifecycle: BOOKED (scheduled) -> IN_PROGRESS (therapist has started) ->
// COMPLETED (service finished) -> PAID (settled). NO_SHOW and CANCELLED
// are both terminal escape hatches from BOOKED (a guest who doesn't show
// up never reaches IN_PROGRESS).
const VALID_TRANSITIONS: Record<SpaAppointmentStatus, SpaAppointmentStatus[]> = {
  BOOKED: ["IN_PROGRESS", "CANCELLED", "NO_SHOW"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: ["PAID"],
  PAID: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export class InvalidSpaAppointmentTransitionError extends Error {
  constructor(from: SpaAppointmentStatus, to: SpaAppointmentStatus) {
    super(`Cannot move an appointment from ${from} to ${to}`);
  }
}

export function assertValidSpaAppointmentTransition(from: SpaAppointmentStatus, to: SpaAppointmentStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidSpaAppointmentTransitionError(from, to);
  }
}
