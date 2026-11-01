import { api } from "@/lib/api/client";

// Role templates — recommended permission bundles the Owner can add as an ordinary, editable role.
// Both calls are Owner-only on the server. Adding a template only CREATES a role; it grants nothing
// to anyone until the role is given to a login (which the grant ceiling still governs).

export type RoleTemplateArea =
  | "PLATFORM"
  | "MANAGEMENT"
  | "ACCOMMODATION"
  | "RESTAURANT"
  | "BAR"
  | "COFFEE_SHOP"
  | "SPA"
  | "GYM"
  | "CONFERENCE_EVENTS"
  | "LAUNDRY"
  | "POOL"
  | "TRANSPORT";

export interface RoleTemplate {
  key: string;
  name: string;
  area: RoleTemplateArea;
  businessUnitId: string | null;
  summary: string;
  /** Permission keys the role will get (only keys that exist today). */
  resources: string[];
  /** Keys the design names that the system does not have yet — the role is created without them. */
  pendingKeys: string[];
  readiness: "READY" | "PARTIAL";
  /** The role can take payments, refund, void, discount or settle. Shown as a warning. */
  grantsFinancialAuthority: boolean;
  /** The template's business unit (e.g. Restaurant) is active somewhere in this organization. */
  unitActive: boolean;
}

export function listRoleTemplates() {
  return api.get<RoleTemplate[]>("/role-templates");
}

export function applyRoleTemplate(templateKey: string) {
  return api.post<{ role: { key: string; name: string } }>(`/role-templates/${encodeURIComponent(templateKey)}/apply`, {});
}
