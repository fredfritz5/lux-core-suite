// Role is data now (see modules/roles/), not a closed Postgres enum — this
// catalog's own literal object keys below (GM, FRONT_DESK, ...) are still
// exactly the 7 assignable system roles from roleCatalog.ts's
// ASSIGNABLE_SYSTEM_ROLE_KEYS, just not type-enforced against it, the same
// way they were never enforced against the old UserRole enum's literal
// values either (TS doesn't check object literal keys against an unrelated
// union like that).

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
  "automation",
  "business_units_manage",
  "channels",
  "concierge",
  "facilities_manage",
  "facilities_book",
  "finance",
  "guest_services",
  "guest_requests_queue",
  "housekeeping",
  "housekeeping_assign",
  "inventory_report",
  "inventory_manage",
  "kitchen_menu",
  "kitchen_orders",
  "kitchen_manage",
  "laundry_request",
  "laundry_manage",
  "lost_found_report",
  "lost_found_manage",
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
  // Dot-namespaced, deliberately — the first Business-Unit-owned resources
  // in the catalog (Restaurant, EPIC 2 Phase 1). Every prior resource above
  // is a flat platform-level concern; a "<unit>.<area>.<tier>" prefix gives
  // future Business Units (Spa, Gym, ...) an obvious, scannable namespace
  // in this same flat catalog instead of colliding with or extending the
  // old snake_case convention.
  "restaurant.dashboard.view",
  "restaurant.diningAreas.view",
  "restaurant.diningAreas.manage",
  "restaurant.tables.view",
  "restaurant.tables.manage",
  "restaurant.menu.view",
  "restaurant.menu.manage",
  "restaurant.recipes.view",
  "restaurant.recipes.manage",
  "restaurant.reservations.view",
  "restaurant.reservations.manage",
  "restaurant.promotions.view",
  "restaurant.promotions.manage",
  // EPIC 1 gap-closure — action-level POS permissions, additive
  // alternatives checked via requireAnyPermission alongside the existing
  // kitchen_manage/bar.orders.manage/coffeeShop.orders.manage gate on
  // void/discount/refund specifically (see kitchenRoutes.ts et al.), not
  // a replacement for it — every existing role's access is unchanged
  // unless an Owner deliberately grants one of these without also
  // granting the broader *.orders.manage/kitchen_manage resource.
  "restaurant.pos.void",
  "restaurant.pos.refund",
  "restaurant.pos.discount",
  "spa.dashboard.view",
  "spa.treatments.view",
  "spa.treatments.manage",
  "spa.treatmentRooms.view",
  "spa.treatmentRooms.manage",
  "spa.therapists.view",
  "spa.therapists.manage",
  "spa.packages.view",
  "spa.packages.manage",
  "spa.appointments.view",
  "spa.appointments.manage",
  // EPIC 1 gap-closure — retail product sales (oils, creams, gift sets),
  // distinct from treatment/package sales.
  "spa.retail.view",
  "spa.retail.manage",
  "gym.dashboard.view",
  "gym.plans.view",
  "gym.plans.manage",
  "gym.members.view",
  "gym.members.manage",
  "gym.trainers.view",
  "gym.trainers.manage",
  "gym.fitnessAreas.view",
  "gym.fitnessAreas.manage",
  "gym.equipment.view",
  "gym.equipment.manage",
  "conferenceEvents.dashboard.view",
  "conferenceEvents.venues.view",
  "conferenceEvents.venues.manage",
  "conferenceEvents.bookings.view",
  "conferenceEvents.bookings.manage",
  "coffeeShop.dashboard.view",
  "coffeeShop.counters.view",
  "coffeeShop.counters.manage",
  "coffeeShop.seatingAreas.view",
  "coffeeShop.seatingAreas.manage",
  "coffeeShop.menu.view",
  "coffeeShop.menu.manage",
  "coffeeShop.modifiers.view",
  "coffeeShop.modifiers.manage",
  "coffeeShop.orders.view",
  "coffeeShop.orders.manage",
  "coffeeShop.pos.void",
  "coffeeShop.pos.refund",
  "coffeeShop.pos.discount",
  "bar.dashboard.view",
  "bar.areas.view",
  "bar.areas.manage",
  "bar.seating.view",
  "bar.seating.manage",
  "bar.drinks.view",
  "bar.drinks.manage",
  "bar.modifiers.view",
  "bar.modifiers.manage",
  "bar.orders.view",
  "bar.orders.manage",
  "bar.pos.void",
  "bar.pos.refund",
  "bar.pos.discount",
  "laundryServices.dashboard.view",
  "laundryServices.services.view",
  "laundryServices.services.manage",
  "poolRecreation.dashboard.view",
  "poolRecreation.areas.view",
  "poolRecreation.areas.manage",
  "poolRecreation.activities.view",
  "poolRecreation.activities.manage",
  "poolRecreation.instructors.view",
  "poolRecreation.instructors.manage",
  "poolRecreation.rentals.view",
  "poolRecreation.rentals.manage",
  "poolRecreation.bookings.view",
  "poolRecreation.bookings.manage",
  "transportation.dashboard.view",
  "transportation.vehicles.view",
  "transportation.vehicles.manage",
  "transportation.drivers.view",
  "transportation.drivers.manage",
  "transportation.services.view",
  "transportation.services.manage",
  "transportation.locations.view",
  "transportation.locations.manage",
  "transportation.bookings.view",
  "transportation.bookings.manage",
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
// maintenance_report/maintenance_manage, lost_found_report/
// lost_found_manage, and inventory_report/inventory_manage are the
// exceptions to "matches pre-existing behavior" — all brand-new modules
// with no prior requireRole(...) calls to match, so these defaults are
// fresh product calls. The report/manage split repeats the same shape
// each time: whoever actually touches the thing day to day (front desk
// hearing about a broken fixture from a guest, housekeeping/kitchen/
// laundry logging what they used) gets the low bar; committing the
// tenant to something — assigning a repair, resolving a claim, ordering
// more stock — stays with GM/Owner (and, module by module, whichever
// other role actually owns that commitment: Front Desk for Lost & Found
// since a guest asks at the front desk, Accounting for Inventory since
// they already manage Suppliers and purchase orders). automation is GM/
// Owner-only outright (no report-tier at all) — configuring a rule that
// fires a tenant-wide notification is a decision-maker action, the same
// bar as Properties/OTA Channels/Settings, not something to log day to
// day the way a maintenance issue or a lost phone charger is.
export const DEFAULT_ROLE_RESOURCES: Record<string, Resource[]> = {
  // GM is the one role that already matched OWNER on every single route
  // in the codebase before this system existed — every resource, no
  // exceptions (settings/domain management is the one thing only OWNER
  // could do, and still can).
  GM: [
    "accounting",
    "automation",
    "channels",
    "concierge",
    "facilities_manage",
    "facilities_book",
    "finance",
    "guest_services",
    "guest_requests_queue",
    "housekeeping",
    "housekeeping_assign",
    "inventory_report",
    "inventory_manage",
    "kitchen_menu",
    "kitchen_orders",
    "kitchen_manage",
    "laundry_request",
    "laundry_manage",
    "lost_found_report",
    "lost_found_manage",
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
    "restaurant.dashboard.view",
    "restaurant.diningAreas.view",
    "restaurant.diningAreas.manage",
    "restaurant.tables.view",
    "restaurant.tables.manage",
    "restaurant.menu.view",
    "restaurant.menu.manage",
    "restaurant.recipes.view",
    "restaurant.recipes.manage",
    "restaurant.reservations.view",
    "restaurant.reservations.manage",
    "restaurant.promotions.view",
    "restaurant.promotions.manage",
    "restaurant.pos.void",
    "restaurant.pos.refund",
    "restaurant.pos.discount",
    "spa.dashboard.view",
    "spa.treatments.view",
    "spa.treatments.manage",
    "spa.treatmentRooms.view",
    "spa.treatmentRooms.manage",
    "spa.therapists.view",
    "spa.therapists.manage",
    "spa.packages.view",
    "spa.packages.manage",
    "spa.appointments.view",
    "spa.appointments.manage",
    "spa.retail.view",
    "spa.retail.manage",
    "gym.dashboard.view",
    "gym.plans.view",
    "gym.plans.manage",
    "gym.members.view",
    "gym.members.manage",
    "gym.trainers.view",
    "gym.trainers.manage",
    "gym.fitnessAreas.view",
    "gym.fitnessAreas.manage",
    "gym.equipment.view",
    "gym.equipment.manage",
    "conferenceEvents.dashboard.view",
    "conferenceEvents.venues.view",
    "conferenceEvents.venues.manage",
    "conferenceEvents.bookings.view",
    "conferenceEvents.bookings.manage",
    "coffeeShop.dashboard.view",
    "coffeeShop.counters.view",
    "coffeeShop.counters.manage",
    "coffeeShop.seatingAreas.view",
    "coffeeShop.seatingAreas.manage",
    "coffeeShop.menu.view",
    "coffeeShop.menu.manage",
    "coffeeShop.modifiers.view",
    "coffeeShop.modifiers.manage",
    "coffeeShop.orders.view",
    "coffeeShop.orders.manage",
    "coffeeShop.pos.void",
    "coffeeShop.pos.refund",
    "coffeeShop.pos.discount",
    "bar.dashboard.view",
    "bar.areas.view",
    "bar.areas.manage",
    "bar.seating.view",
    "bar.seating.manage",
    "bar.drinks.view",
    "bar.drinks.manage",
    "bar.modifiers.view",
    "bar.modifiers.manage",
    "bar.orders.view",
    "bar.orders.manage",
    "bar.pos.void",
    "bar.pos.refund",
    "bar.pos.discount",
    "laundryServices.dashboard.view",
    "laundryServices.services.view",
    "laundryServices.services.manage",
    "poolRecreation.dashboard.view",
    "poolRecreation.areas.view",
    "poolRecreation.areas.manage",
    "poolRecreation.activities.view",
    "poolRecreation.activities.manage",
    "poolRecreation.instructors.view",
    "poolRecreation.instructors.manage",
    "poolRecreation.rentals.view",
    "poolRecreation.rentals.manage",
    "poolRecreation.bookings.view",
    "poolRecreation.bookings.manage",
    "transportation.dashboard.view",
    "transportation.vehicles.view",
    "transportation.vehicles.manage",
    "transportation.drivers.view",
    "transportation.drivers.manage",
    "transportation.services.view",
    "transportation.services.manage",
    "transportation.locations.view",
    "transportation.locations.manage",
    "transportation.bookings.view",
    "transportation.bookings.manage",
  ],
  FRONT_DESK: ["concierge", "facilities_book", "guest_services", "guest_requests_queue", "kitchen_orders", "laundry_request", "lost_found_report", "lost_found_manage", "maintenance_report", "payments", "reservations", "restaurant.tables.view", "restaurant.reservations.view", "restaurant.reservations.manage", "security_create"],
  HOUSEKEEPING: ["guest_services", "housekeeping", "inventory_report", "laundry_request", "lost_found_report", "maintenance_report"],
  KITCHEN: ["inventory_report", "kitchen_orders", "kitchen_manage", "restaurant.tables.view", "restaurant.recipes.view"],
  LAUNDRY: ["inventory_report", "laundry_request", "laundry_manage"],
  SECURITY: ["security", "security_create", "lost_found_report", "maintenance_report"],
  ACCOUNTING: ["accounting", "finance", "inventory_report", "inventory_manage", "payments", "reports", "suppliers"],
};
