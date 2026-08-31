import { api } from "./client";
import type { ShiftAttendanceStatus, ShiftPeriod, StaffShift } from "./types";

export function listStaffShifts(input: { propertyId?: string; date: string }) {
  const params = new URLSearchParams({ date: input.date });
  if (input.propertyId) params.set("propertyId", input.propertyId);
  return api.get<StaffShift[]>(`/staff-shifts?${params.toString()}`);
}

export function createStaffShift(input: {
  propertyId: string;
  staffId: string;
  date: string;
  period: ShiftPeriod;
  note?: string;
  scheduledStart?: string;
  scheduledEnd?: string;
}) {
  return api.post<StaffShift>("/staff-shifts", input);
}

export function markShiftAttendance(id: string, status: ShiftAttendanceStatus) {
  return api.patch<StaffShift>(`/staff-shifts/${id}/attendance`, { status });
}

export function deleteStaffShift(id: string) {
  return api.delete<void>(`/staff-shifts/${id}`);
}

export function clockIn(id: string) {
  return api.patch<StaffShift>(`/staff-shifts/${id}/clock-in`, {});
}

export function clockOut(id: string) {
  return api.patch<StaffShift>(`/staff-shifts/${id}/clock-out`, {});
}
