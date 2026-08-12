import { api } from "./client";

export function generateDailySummary(propertyId?: string) {
  return api.post<{ summary: string }>("/ai/daily-summary", { propertyId });
}

export function generateHousekeepingPriority(propertyId?: string) {
  return api.post<{ suggestion: string }>("/ai/housekeeping-priority", { propertyId });
}
