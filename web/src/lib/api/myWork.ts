import { api } from "./client";

// P3-04 / P3-05 - "my work" contracts. Everything here is decided by the SIGNED-IN worker on the server: no staff id is ever
// sent, so a worker cannot ask for - or act on - anyone else's rooms or jobs.
export type RoomStatus = "DIRTY" | "CLEANING" | "INSPECTION" | "READY" | "OCCUPIED" | "OUT_OF_SERVICE" | "OUT_OF_ORDER";
export interface MyRoom {
  id: string;
  label: string;
  floor: string | null;
  status: RoomStatus;
  propertyId: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT" | null;
  dueAt: string | null;
  supervisorNote: string | null;
  openIssues: number;
}
export interface MyCompletedRoom { roomId: string; label: string; floor: string | null; completedAt: string }
export const listMyRooms = () => api.get<MyRoom[]>("/rooms/mine");
export const listMyCompletedRooms = () => api.get<MyCompletedRoom[]>("/rooms/mine/completed");
export const startMyCleaning = (roomId: string) => api.patch(`/rooms/${roomId}/my/start-cleaning`);
export const submitMyRoomForInspection = (roomId: string) => api.patch(`/rooms/${roomId}/my/submit-for-inspection`);
export const reportRoomProblem = (input: { propertyId: string; roomId: string; description: string; priority: "LOW" | "MEDIUM" | "HIGH" }) =>
  api.post("/maintenance-tasks", { ...input, category: "OTHER" });

export interface MyJob {
  id: string;
  propertyId: string;
  category: string;
  priority: "LOW" | "MEDIUM" | "HIGH" | "URGENT";
  status: "ASSIGNED" | "IN_PROGRESS";
  description: string;
  createdAt: string;
  blockedReason: string | null;
  blockedAt: string | null;
  room: { id: string; label: string; floor: string | null } | null;
}
export const listMyJobs = () => api.get<MyJob[]>("/maintenance-tasks/mine");
export const startMyJob = (id: string) => api.patch(`/maintenance-tasks/${id}/my/start`);
export const completeMyJob = (id: string, resolutionNotes?: string) => api.patch(`/maintenance-tasks/${id}/my/complete`, { resolutionNotes });
export const blockMyJob = (id: string, reason: string) => api.patch(`/maintenance-tasks/${id}/my/block`, { reason });
export const unblockMyJob = (id: string) => api.patch(`/maintenance-tasks/${id}/my/unblock`, {});
