import { RoomStatus } from "@prisma/client";

const VALID_TRANSITIONS: Record<RoomStatus, RoomStatus[]> = {
  DIRTY: ["CLEANING", "OUT_OF_SERVICE"],
  CLEANING: ["INSPECTION", "OUT_OF_SERVICE"],
  INSPECTION: ["READY", "CLEANING", "OUT_OF_SERVICE"],
  READY: ["OCCUPIED", "OUT_OF_SERVICE"],
  OCCUPIED: ["DIRTY", "OUT_OF_SERVICE"],
  OUT_OF_SERVICE: ["DIRTY"],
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
