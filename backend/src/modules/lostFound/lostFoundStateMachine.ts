import { LostFoundStatus } from "@prisma/client";

// Simpler than Maintenance's pipeline on purpose — there's no "in progress"
// state for a found item sitting in storage; it's either still waiting
// (FOUND) or resolved one of two ways. Both resolutions are terminal: a
// claimed or disposed item doesn't come back to FOUND — logging a fresh
// item if one turns up again is more honest than reopening an old record.
const VALID_TRANSITIONS: Record<LostFoundStatus, LostFoundStatus[]> = {
  FOUND: ["CLAIMED", "DISPOSED"],
  CLAIMED: [],
  DISPOSED: [],
};

export class InvalidLostFoundTransitionError extends Error {
  constructor(from: LostFoundStatus, to: LostFoundStatus) {
    super(`Cannot move a lost & found item from ${from} to ${to}`);
  }
}

export function assertValidLostFoundTransition(from: LostFoundStatus, to: LostFoundStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidLostFoundTransitionError(from, to);
  }
}
