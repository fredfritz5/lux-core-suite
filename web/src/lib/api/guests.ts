import { api } from "./client";
import type { Guest } from "./types";

export function listGuests(propertyId?: string) {
  return api.get<Guest[]>(propertyId ? `/guests?propertyId=${propertyId}` : "/guests");
}

export function createGuest(input: { name: string; phone?: string; email?: string }) {
  return api.post<Guest>("/guests", input);
}

export function searchGuests(q: string) {
  return api.get<Guest[]>(`/guests/search?q=${encodeURIComponent(q)}`);
}
