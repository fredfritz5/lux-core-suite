import { api } from "./client";
import type { AutomationRule } from "./types";

export function listAutomationRules() {
  return api.get<AutomationRule[]>("/automation-rules");
}

export function createAutomationRule(input: {
  name: string;
  triggerEvent: string;
  notificationTitle: string;
  notificationBody: string;
}) {
  return api.post<AutomationRule>("/automation-rules", input);
}

export function setAutomationRuleEnabled(id: string, enabled: boolean) {
  return api.patch<AutomationRule>(`/automation-rules/${id}/enabled`, { enabled });
}

export function deleteAutomationRule(id: string) {
  return api.delete<void>(`/automation-rules/${id}`);
}
