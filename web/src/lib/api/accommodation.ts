import { ApiError } from "./client";
import type { ConflictCommitment } from "./types";

// AC-S2 — this module used to hold the Accommodation model, building, setup-status and readiness API calls. Those
// concepts are retired, so what remains is the one helper still needed: turning an availability refusal into a list the
// operator can read.

export interface InventoryConflict {
  message: string;
  code?: string;
  commitments: ConflictCommitment[];
}

// A 409 carrying a commitment list or a conflict list (UNIT_NOT_AVAILABLE: the room is already held, blocked or booked on
// those dates) — null for any other error, which callers show as a plain message.
export function conflictFrom(error: unknown): InventoryConflict | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const details = error.details as { commitments?: unknown; conflicts?: unknown } | undefined;
  const list = Array.isArray(details?.commitments)
    ? details.commitments
    : Array.isArray(details?.conflicts)
      ? details.conflicts
      : null;
  if (!list) return null;
  const commitments = list.filter(
    (c): c is ConflictCommitment =>
      Boolean(c) &&
      typeof c === "object" &&
      typeof (c as ConflictCommitment).kind === "string" &&
      typeof (c as ConflictCommitment).startDate === "string",
  );
  return { message: error.message, code: error.code, commitments };
}
