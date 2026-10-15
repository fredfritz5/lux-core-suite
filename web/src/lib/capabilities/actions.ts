import { evaluateRequirement, type CapabilitySnapshot, type Requirement } from "./model";

// WP-8A2 — sensitive actions, each mapped to the capability the BACKEND
// enforces on the API call behind it. Pages show or enable a control only
// when canPerform(...) is true. Hiding a control is never the authorization:
// every one of these calls is still enforced server-side, and the page
// still shows the server's error message if it refuses (e.g. the grant
// ceiling's 403, a payment's 400/409).
export const ACTIONS = {
  // Reservations (POST/PATCH /reservations/* -> `reservations`)
  "reservation.manage": { anyOf: ["reservations"] },
  // POST /reservations/:id/pay/{cash,card,mpesa} -> `payments` (+ property, BU, state, amount checks)
  "reservation.collectPayment": { anyOf: ["payments"] },
  // POST /reservations/:id/charges -> `payments`
  "reservation.postCharge": { anyOf: ["payments"] },
  // PATCH /payments/:id/refund -> payments.refund OR the payment's own BU refund key
  // (`payments` alone is NOT refund authority since WP-8A1). No staff UI calls this
  // today; kept here so any future control uses the right rule.
  "payment.refundAccommodation": { anyOf: ["payments.refund", "accommodation.payments.refund"] },
  // POST/PATCH /guests -> guests.manage
  "guest.manage": { anyOf: ["guests.manage"] },
  // POST /staff, POST /staff/:id/grant-access -> `staff` (+ grant ceiling server-side)
  "staff.provision": { anyOf: ["staff"] },
  // PATCH /rooms/:id/assign -> housekeeping_assign
  "housekeeping.assign": { anyOf: ["housekeeping_assign"] },
  // PATCH /maintenance-tasks/:id/{assign,start,complete,cancel} -> maintenance_manage
  "maintenance.manage": { anyOf: ["maintenance_manage"] },
  // PATCH /lost-found-items/:id/{claim,dispose} -> lost_found_manage
  "lostFound.manage": { anyOf: ["lost_found_manage"] },
  // receive/adjust/create stock -> inventory_manage
  "inventory.manage": { anyOf: ["inventory_manage"] },
  // GET /reports/* -> reports
  "reports.view": { anyOf: ["reports"] },
  // POST /business-units/:id/install, PATCH config -> business_units_manage
  "businessUnits.install": { anyOf: ["business_units_manage"] },
  // PATCH /tenants/me/domain|facility-types, subscription plan -> settings
  "settings.edit": { anyOf: ["settings"] },
  // GET/PUT /role-permissions, POST /roles -> requireRole("OWNER")
  "permissions.administer": { derived: "platform.ownerAdministration" },
  // POST/DELETE /properties -> requireRole("OWNER")
  "branches.administer": { derived: "platform.ownerAdministration" },
} as const satisfies Record<string, Requirement>;

export type SensitiveAction = keyof typeof ACTIONS;

export function canPerform(snapshot: CapabilitySnapshot, action: SensitiveAction): boolean {
  return evaluateRequirement(snapshot, ACTIONS[action]).allowed;
}
