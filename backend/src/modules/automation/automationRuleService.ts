import { withTenant } from "../../shared/db/tenantContext.js";

export async function listAutomationRules(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.automationRule.findMany({ orderBy: { createdAt: "desc" } }));
}

// What the event subscriber actually queries on every incoming event —
// narrowed to exactly the rules that could fire, not the whole table.
export async function listActiveRulesForEvent(tenantId: string, triggerEvent: string) {
  return withTenant(tenantId, (tx) => tx.automationRule.findMany({ where: { triggerEvent, enabled: true } }));
}

export async function createAutomationRule(
  tenantId: string,
  input: { name: string; triggerEvent: string; notificationTitle: string; notificationBody: string },
) {
  return withTenant(tenantId, (tx) => tx.automationRule.create({ data: { tenantId, ...input } }));
}

export async function setAutomationRuleEnabled(tenantId: string, ruleId: string, enabled: boolean) {
  return withTenant(tenantId, (tx) => tx.automationRule.update({ where: { id: ruleId }, data: { enabled } }));
}

export async function deleteAutomationRule(tenantId: string, ruleId: string) {
  return withTenant(tenantId, (tx) => tx.automationRule.delete({ where: { id: ruleId } }));
}

// The one place a rule's configured message meets a real event's payload.
// {fieldName} tokens are replaced from the payload when present; a token
// with no matching key is left as literal text rather than throwing —
// a rule author's typo shouldn't crash the whole notification, it should
// just visibly not substitute, which is easy to notice and fix.
export function renderTemplate(template: string, payload: Record<string, unknown>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = payload[key];
    return value === undefined || value === null ? match : String(value);
  });
}
