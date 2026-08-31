import { api } from "./client";
import type { StaffActivityLogEntry } from "./types";

export function listStaffActivity(propertyId?: string) {
  return api.get<StaffActivityLogEntry[]>(
    propertyId ? `/staff-activity?propertyId=${propertyId}` : "/staff-activity",
  );
}
