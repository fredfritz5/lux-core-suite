import { api } from "./client";
import type { SecurityLog, SecurityLogType } from "./types";

export function listSecurityLogs(propertyId?: string) {
  return api.get<SecurityLog[]>(
    propertyId ? `/security-logs?propertyId=${propertyId}` : "/security-logs",
  );
}

export function createSecurityLog(input: {
  propertyId: string;
  type: SecurityLogType;
  description: string;
}) {
  return api.post<SecurityLog>("/security-logs", input);
}

export function resolveSecurityLog(id: string) {
  return api.patch<SecurityLog>(`/security-logs/${id}/resolve`);
}
