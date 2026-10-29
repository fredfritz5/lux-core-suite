import { api } from "./client";

// P2-05 "my notifications": strictly the signed-in person's own operational inbox.
export interface OperationalNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  propertyId: string | null;
  businessUnitId: string | null;
  target: { type: string; id: string; entityType?: string } | null;
  canOpen: boolean;
  createdAt: string;
  readAt: string | null;
  acknowledgedAt: string | null;
}
export interface NotificationPage {
  items: OperationalNotification[];
  unreadCount: number;
  nextCursor: string | null;
}

export const listMyNotifications = (opts: { unreadOnly?: boolean; cursor?: string; limit?: number } = {}) => {
  const q = new URLSearchParams();
  if (opts.unreadOnly) q.set("unread", "true");
  if (opts.cursor) q.set("cursor", opts.cursor);
  if (opts.limit) q.set("limit", String(opts.limit));
  return api.get<NotificationPage>(`/my-notifications${q.toString() ? `?${q}` : ""}`);
};
export const getMyUnreadCount = () => api.get<{ unreadCount: number }>("/my-notifications/unread-count");
export const markMyNotificationRead = (id: string) => api.post<OperationalNotification>(`/my-notifications/${id}/read`, {});
export const acknowledgeMyNotification = (id: string) => api.post<OperationalNotification>(`/my-notifications/${id}/acknowledge`, {});
export const markAllMyNotificationsRead = () => api.post<{ marked: number }>("/my-notifications/read-all", {});
