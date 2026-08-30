import { api } from "./client";
import type { LeaveRequest, LeaveStatus, LeaveType } from "./types";

export function listLeaveRequests(input?: { propertyId?: string; staffId?: string; status?: LeaveStatus; businessUnitId?: string }) {
  const params = new URLSearchParams();
  if (input?.propertyId) params.set("propertyId", input.propertyId);
  if (input?.staffId) params.set("staffId", input.staffId);
  if (input?.status) params.set("status", input.status);
  if (input?.businessUnitId) params.set("businessUnitId", input.businessUnitId);
  const qs = params.toString();
  return api.get<LeaveRequest[]>(`/leave-requests${qs ? `?${qs}` : ""}`);
}

export function createLeaveRequest(input: { staffId: string; type: LeaveType; startDate: string; endDate: string; reason?: string }) {
  return api.post<LeaveRequest>("/leave-requests", input);
}

export function decideLeaveRequest(id: string, status: "APPROVED" | "REJECTED") {
  return api.patch<LeaveRequest>(`/leave-requests/${id}/decide`, { status });
}
