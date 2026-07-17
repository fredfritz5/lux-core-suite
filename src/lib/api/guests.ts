import { api } from "./client";
import type { Guest } from "./types";

export function listGuests() {
  return api.get<Guest[]>("/guests");
}

export function createGuest(input: { name: string; phone?: string; email?: string }) {
  return api.post<Guest>("/guests", input);
}
