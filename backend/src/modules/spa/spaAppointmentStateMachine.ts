import { SpaAppointmentStatus } from "@prisma/client";

// A spa appointment is a single scheduled service, not a cart — its own
// lifecycle: BOOKED (scheduled) -> CONFIRMED (reconfirmed ahead of the
// visit, optional step) -> CHECKED_IN (guest physically here) ->
// IN_PROGRESS (therapist has started) -> COMPLETED (service finished) ->
// PAID (settled). NO_SHOW and CANCELLED are terminal escape hatches from
// any pre-IN_PROGRESS state (a guest who doesn't show up never reaches
// IN_PROGRESS, from whichever state they were last confirmed at).
// EPIC 1 gap-closure — CONFIRMED/CHECKED_IN added; BOOKED can still skip
// straight to CHECKED_IN or IN_PROGRESS for a walk-in/same-day booking
// that never goes through a separate reconfirmation step.
const VALID_TRANSITIONS: Record<SpaAppointmentStatus, SpaAppointmentStatus[]> = {
  BOOKED: ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "CANCELLED", "NO_SHOW"],
  CONFIRMED: ["CHECKED_IN", "IN_PROGRESS", "CANCELLED", "NO_SHOW"],
  CHECKED_IN: ["IN_PROGRESS", "CANCELLED", "NO_SHOW"],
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
