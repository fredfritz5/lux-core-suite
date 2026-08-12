import { api } from "./client";
import type { GuestRequestQueueItem } from "./types";

export function listGuestRequestsQueue(filters: { propertyId?: string } = {}) {
  const params = new URLSearchParams();
  if (filters.propertyId) params.set("propertyId", filters.propertyId);
  const qs = params.toString();
  return api.get<GuestRequestQueueItem[]>(`/guest-requests${qs ? `?${qs}` : ""}`);
}
