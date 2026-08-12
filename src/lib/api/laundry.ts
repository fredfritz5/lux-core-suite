import { api } from "./client";
import type { LaundryRequest } from "./types";

export function listLaundryRequests(propertyId?: string) {
  return api.get<LaundryRequest[]>(
    propertyId ? `/laundry-requests?propertyId=${propertyId}` : "/laundry-requests",
  );
}

export function createLaundryRequest(input: {
  propertyId: string;
  roomId: string;
  itemsDescription: string;
}) {
  return api.post<LaundryRequest>("/laundry-requests", input);
}

const transition = (id: string, action: string) =>
  api.patch<LaundryRequest>(`/laundry-requests/${id}/${action}`);

export const startLaundry = (id: string) => transition(id, "start");
export const markLaundryReady = (id: string) => transition(id, "mark-ready");
export const markLaundryDelivered = (id: string) => transition(id, "mark-delivered");
