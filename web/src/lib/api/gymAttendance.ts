import { api } from "./client";

export interface GymAttendance {
  id: string;
  memberId: string;
  checkedInAt: string;
  checkedOutAt: string | null;
  member?: { id: string; fullName: string; status: string };
}

export function listAttendance() {
  return api.get<GymAttendance[]>("/gym/attendance");
}

export function checkIn(memberId: string) {
  return api.post<GymAttendance>("/gym/attendance/check-in", { memberId });
}

export function checkOut(id: string) {
  return api.patch<GymAttendance>(`/gym/attendance/${id}/check-out`, {});
}
