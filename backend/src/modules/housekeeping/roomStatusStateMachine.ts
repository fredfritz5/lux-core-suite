import { RoomStatus } from "@prisma/client";

// OUT_OF_SERVICE (planned — renovation) and OUT_OF_ORDER (unplanned — a
// broken AC, a flood) are deliberately two separate states, not one
// catch-all: reachable from anywhere a room can be, since a maintenance
// problem doesn't wait for a convenient moment in the cleaning cycle, and
// both return to DIRTY (not straight to READY) once resolved, since the
// room still needs a real cleaning pass before it can be sold again.
const VALID_TRANSITIONS: Record<RoomStatus, RoomStatus[]> = {
  DIRTY: ["CLEANING", "OUT_OF_SERVICE", "OUT_OF_ORDER"],
  CLEANING: ["INSPECTION", "OUT_OF_SERVICE", "OUT_OF_ORDER"],
  INSPECTION: ["READY", "CLEANING", "OUT_OF_SERVICE", "OUT_OF_ORDER"],
  READY: ["OCCUPIED", "OUT_OF_SERVICE", "OUT_OF_ORDER"],
  OCCUPIED: ["DIRTY", "OUT_OF_SERVICE", "OUT_OF_ORDER"],
  OUT_OF_SERVICE: ["DIRTY"],
  OUT_OF_ORDER: ["DIRTY"],
};

export class InvalidRoomStatusTransitionError extends Error {
  constructor(from: RoomStatus, to: RoomStatus) {
    super(`Cannot move a room from ${from} to ${to}`);
  }
}

export function assertValidRoomStatusTransition(from: RoomStatus, to: RoomStatus): void {
  if (!VALID_TRANSITIONS[from].includes(to)) {
    throw new InvalidRoomStatusTransitionError(from, to);
  }
}
