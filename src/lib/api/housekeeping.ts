import { api } from "./client";
import type { Room } from "./types";

const transition = (roomId: string, action: string) =>
  api.patch<Room>(`/rooms/${roomId}/${action}`);

export const startCleaning = (roomId: string) => transition(roomId, "start-cleaning");
export const submitForInspection = (roomId: string) => transition(roomId, "submit-for-inspection");
export const passInspection = (roomId: string) => transition(roomId, "pass-inspection");
export const failInspection = (roomId: string) => transition(roomId, "fail-inspection");
export const flagOutOfService = (roomId: string) => transition(roomId, "flag-out-of-service");
export const flagOutOfOrder = (roomId: string) => transition(roomId, "flag-out-of-order");
export const markBackInService = (roomId: string) => transition(roomId, "mark-back-in-service");

export const assignRoom = (roomId: string, userId: string | null) =>
  api.patch<Room>(`/rooms/${roomId}/assign`, { userId });
