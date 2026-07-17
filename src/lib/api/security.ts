import { api } from "./client";
import type { SecurityLog, SecurityLogType } from "./types";

export function listSecurityLogs() {
  return api.get<SecurityLog[]>("/security-logs");
}

export function createSecurityLog(input: { propertyId: string; type: SecurityLogType; description: string }) {
  return api.post<SecurityLog>("/security-logs", input);
}

export function resolveSecurityLog(id: string) {
  return api.patch<SecurityLog>(`/security-logs/${id}/resolve`);
}
