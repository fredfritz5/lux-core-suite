import { api } from "./client";
import type { GuestServiceCategory, GuestServiceRequest, GuestServiceRequestStatus } from "./types";

// Staff-side view of the same GuestServiceRequest rows guests create
// themselves via /guest/service-requests — one queue, not a separate
// mirrored dataset.
export function listGuestServiceRequests(category?: GuestServiceCategory) {
  return api.get<GuestServiceRequest[]>(
    category ? `/guest-service-requests?category=${category}` : "/guest-service-requests",
  );
}

export function updateGuestServiceRequestStatus(id: string, status: GuestServiceRequestStatus) {
  return api.patch<GuestServiceRequest>(`/guest-service-requests/${id}/status`, { status });
}

export function assignGuestServiceRequest(id: string, assignedToStaffId: string | null) {
  return api.patch<GuestServiceRequest>(`/guest-service-requests/${id}/assign`, { assignedToStaffId });
}
