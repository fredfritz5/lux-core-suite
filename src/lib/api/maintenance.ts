import { api } from "./client";
import type {
  MaintenanceCategory,
  MaintenancePriority,
  MaintenanceStatus,
  MaintenanceTask,
} from "./types";

export function listMaintenanceTasks(
  filters: { propertyId?: string; status?: MaintenanceStatus } = {},
) {
  const params = new URLSearchParams();
  if (filters.propertyId) params.set("propertyId", filters.propertyId);
  if (filters.status) params.set("status", filters.status);
  const qs = params.toString();
  return api.get<MaintenanceTask[]>(`/maintenance-tasks${qs ? `?${qs}` : ""}`);
}

export function createMaintenanceTask(input: {
  propertyId: string;
  roomId?: string;
  category?: MaintenanceCategory;
  priority?: MaintenancePriority;
  description: string;
  isRecurring?: boolean;
  recurAfterDays?: number;
}) {
  return api.post<MaintenanceTask>("/maintenance-tasks", input);
}

export function assignMaintenanceTask(id: string, userId: string) {
  return api.patch<MaintenanceTask>(`/maintenance-tasks/${id}/assign`, { userId });
}

export function startMaintenanceTask(id: string) {
  return api.patch<MaintenanceTask>(`/maintenance-tasks/${id}/start`, {});
}

export function completeMaintenanceTask(
  id: string,
  input: { resolutionNotes?: string; cost?: number } = {},
) {
  return api.patch<MaintenanceTask>(`/maintenance-tasks/${id}/complete`, input);
}

export function cancelMaintenanceTask(id: string) {
  return api.patch<MaintenanceTask>(`/maintenance-tasks/${id}/cancel`, {});
}
