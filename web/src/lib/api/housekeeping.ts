import { api } from "./client";
import type { Room } from "./types";

const transition = (roomId: string, action: string) =>
  api.patch<Room>(`/rooms/${roomId}/${action}`);

export const startCleaning = (roomId: string) => transition(roomId, "start-cleaning");
export const submitForInspection = (roomId: string) => transition(roomId, "submit-for-inspection");
export const passInspection = (roomId: string) => transition(roomId, "pass-inspection");
export const failInspection = (roomId: string) => transition(roomId, "fail-inspection");
export const flagOutOfService = (roomId: string) => transition(roomId, "flag-out-of-service");

// Unlike every other plain transition above, this one always requires a
// reason — see roomStatusService.ts for why (it opens a real maintenance
// task from it).
export const flagOutOfOrder = (roomId: string, reason: string) =>
  api.patch<Room>(`/rooms/${roomId}/flag-out-of-order`, { reason });
export const markBackInService = (roomId: string) => transition(roomId, "mark-back-in-service");

// Phase 2 (staff-linking pattern extension, 2026-08-31) — staffId, not
// userId, so a housekeeper with no login account can be assigned.
export const assignRoom = (roomId: string, staffId: string | null) =>
  api.patch<Room>(`/rooms/${roomId}/assign`, { staffId });
