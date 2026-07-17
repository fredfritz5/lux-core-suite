import { api } from "./client";
import type { Notification } from "./types";

export function listNotifications() {
  return api.get<Notification[]>("/notifications");
}

export function markNotificationRead(id: string) {
  return api.patch<Notification>(`/notifications/${id}/read`);
}
