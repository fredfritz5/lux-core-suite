import { api } from "./client";
import type { LostFoundCategory, LostFoundItem, LostFoundStatus } from "./types";

export function listLostFoundItems(
  filters: { propertyId?: string; status?: LostFoundStatus } = {},
) {
  const params = new URLSearchParams();
  if (filters.propertyId) params.set("propertyId", filters.propertyId);
  if (filters.status) params.set("status", filters.status);
  const qs = params.toString();
  return api.get<LostFoundItem[]>(`/lost-found-items${qs ? `?${qs}` : ""}`);
}

export function createLostFoundItem(input: {
  propertyId: string;
  roomId?: string;
  foundLocation?: string;
  category?: LostFoundCategory;
  description: string;
}) {
  return api.post<LostFoundItem>("/lost-found-items", input);
}

export function claimLostFoundItem(
  id: string,
  input: { claimedByName: string; claimedByContact?: string },
) {
  return api.patch<LostFoundItem>(`/lost-found-items/${id}/claim`, input);
}

export function disposeLostFoundItem(id: string, input: { resolutionNotes?: string } = {}) {
  return api.patch<LostFoundItem>(`/lost-found-items/${id}/dispose`, input);
}
