import type { UserRole } from "@prisma/client";

// One resource key per genuinely distinct access boundary that already
// exists in code today. Mostly 1:1 with a dashboard page, but split
// further wherever a module's own routes already draw a finer line —
// e.g. facilities_manage (create/delete a facility) vs facilities_book
// (book one) are different today: Front Desk can book a facility but
// never create or delete one. Collapsing those into one "facilities"
// resource would have accidentally handed Front Desk facility-management
// rights they don't have — this catalog is deliberately as granular as
// the current requireRole(...) calls are, no more and no less.
export const RESOURCES = [
  "accounting",
  "channels",
  "facilities_manage",
  "facilities_book",
  "guest_services",
  "housekeeping",
  "housekeeping_assign",
  "kitchen_menu",
  "kitchen_orders",
  "kitchen_manage",
  "laundry_request",
  "laundry_manage",
  "maintenance_report",
  "maintenance_manage",
  "media",
  "payments",
  "properties",
  "reports",
  "reservations",
  "security",
  "security_create",
  "settings",
  "staff",
  "staff_activity",
  "suppliers",
] as const;

export type Resource = (typeof RESOURCES)[number];

// Seeded to match exactly what each role could already do in code before
// this system existed — this migration changes zero real behavior on its
// own. An Owner has to actually open the Staff Permissions page and
// uncheck something for anyone's access to change. One real fix folded
// in here rather than left as a separate bug: ACCOUNTING was missing from
// payments/reports here even though the dashboard nav already showed
// those links to ACCOUNTING staff — the nav and the backend had drifted
// apart; this seed reunites them.
//
// maintenance_report/maintenance_manage are the one exception to "matches
// pre-existing behavior" — Maintenance is a brand-new module with no prior
// requireRole(...) calls to match, so these defaults are a fresh product
// call: whoever's actually likely to notice a broken fixture (front desk
// hearing about it from a guest, housekeeping while cleaning, security on
// patrol) can report one; only GM/Owner can assign, schedule, or resolve.
export const DEFAULT_ROLE_RESOURCES: Record<Exclude<UserRole, "OWNER" | "AI_SERVICE">, Resource[]> = {
  // GM is the one role that already matched OWNER on every single route
  // in the codebase before this system existed — every resource, no
  // exceptions (settings/domain management is the one thing only OWNER
  // could do, and still can).
  GM: [
    "accounting",
    "channels",
    "facilities_manage",
    "facilities_book",
    "guest_services",
    "housekeeping",
    "housekeeping_assign",
    "kitchen_menu",
    "kitchen_orders",
    "kitchen_manage",
    "laundry_request",
    "laundry_manage",
    "maintenance_report",
    "maintenance_manage",
    "media",
    "payments",
    "properties",
    "reports",
    "reservations",
    "security",
    "security_create",
    "staff",
    "staff_activity",
    "suppliers",
  ],
  FRONT_DESK: ["facilities_book", "guest_services", "kitchen_orders", "laundry_request", "maintenance_report", "payments", "reservations", "security_create"],
  HOUSEKEEPING: ["guest_services", "housekeeping", "laundry_request", "maintenance_report"],
  KITCHEN: ["kitchen_orders", "kitchen_manage"],
  LAUNDRY: ["laundry_request", "laundry_manage"],
  SECURITY: ["security", "security_create", "maintenance_report"],
  ACCOUNTING: ["accounting", "payments", "reports", "suppliers"],
};
