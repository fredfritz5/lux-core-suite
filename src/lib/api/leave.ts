import { api } from "./client";
import type { LeaveRequest, LeaveStatus, LeaveType } from "./types";

export function listLeaveRequests(input?: { propertyId?: string; userId?: string; status?: LeaveStatus }) {
  const params = new URLSearchParams();
  if (input?.propertyId) params.set("propertyId", input.propertyId);
  if (input?.userId) params.set("userId", input.userId);
  if (input?.status) params.set("status", input.status);
  const qs = params.toString();
  return api.get<LeaveRequest[]>(`/leave-requests${qs ? `?${qs}` : ""}`);
}

export function createLeaveRequest(input: { userId: string; type: LeaveType; startDate: string; endDate: string; reason?: string }) {
  return api.post<LeaveRequest>("/leave-requests", input);
}

export function decideLeaveRequest(id: string, status: "APPROVED" | "REJECTED") {
  return api.patch<LeaveRequest>(`/leave-requests/${id}/decide`, { status });
}
