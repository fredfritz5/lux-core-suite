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
  "housekeeping.rooms.work",
  "housekeeping.rooms.inspect",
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
  "maintenance.tasks.work",
  "cashier.session.open",
  "cashier.session.close",
  "cashier.session.view",
  "cashier.session.supervise",
  "cashier.session.review",
  "approvals.policy.manage",
  "operatingDay.view",
  "operatingDay.close",
  "operatingDay.manage",
  "receipts.view",
  "receipts.issue",
  "receipts.reprint",
  "roomCharge.post",
  "roomCharge.reverse",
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
  "restaurant.orders.take",
  "restaurant.orders.settle",
  "kitchen.orders.progress",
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
  "gym.classes.view",
  "gym.classes.manage",
  "gym.attendance.view",
  "gym.attendance.manage",
  "gym.personalTraining.view",
  "gym.personalTraining.manage",
  "gym.retail.view",
  "gym.retail.manage",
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
  "coffeeShop.orders.take",
  "coffeeShop.orders.settle",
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
  "bar.orders.take",
  "bar.orders.settle",
  // Phase 5 - the Bar equivalent of the Restaurant's narrow keys: takeOwn = a waiter who takes and follows only the orders they took;
  // progress = the bartender's preparation queue (start / serve). Both are implied by the existing bar.orders.take, so no
  // existing role loses or gains anything; a NEW role holding only one of them is genuinely narrow.
  "bar.orders.takeOwn",
  "bar.orders.progress",
  "bar.pos.void",
  "bar.pos.refund",
  "bar.pos.discount",
  "laundryServices.dashboard.view",
  "laundryServices.services.view",
  "laundryServices.services.manage",
  "laundryServices.orders.view",
  "laundryServices.orders.manage",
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
  // WP-8A1 (backend authorization hardening) — the minimum action-level
  // keys needed to close PF-09 (reservation/guest reads open to every
  // authenticated staff member) and PF-11 (broad `payments` = universal
  // refund authority). Deliberately not the full 24-key WP-8D set — only
  // what an existing route now actually enforces. See
  // LEGACY_IMPLIED_RESOURCES below for how existing tenants (whose
  // RolePermission rows were seeded before these keys existed) receive
  // them without an Owner having to opt in first.
  "accommodation.reservations.view",
  "accommodation.payments.refund",
  "guests.view",
  "guests.manage",
  "payments.refund",
  // WP-8B — read the audit log (GET /audit-logs). Scope is still decided
  // server-side: a branch-restricted holder sees only their own branch's
  // records; tenant-wide history is the Owner's (bypass). Deliberately NOT
  // in LEGACY_IMPLIED_RESOURCES: no existing role gains it silently — an
  // existing tenant's Owner grants it explicitly.
  "audit.view",
  // P2 Package 1 (A1/A2/A3a) — Accommodation configuration and occupancy
  // keys (Doc A §10.2). Each is implied by the legacy key that already
  // gated the equivalent power (see LEGACY_IMPLIED_RESOURCES), so no
  // existing role gains or loses anything; a custom role can now be granted
  // one of these narrowly instead of the broad legacy key.
  "accommodation.models.configure",
  "accommodation.inventory.manage",
  "accommodation.availability.view",
  "accommodation.holds.manage",
  "accommodation.blocks.manage",
  "accommodation.rates.view",
  "accommodation.rates.manage",
] as const;

export type Resource = (typeof RESOURCES)[number];

// WP-8A1 — the single place a legacy (pre-WP-8A1) grant implies one of
// the new action-level keys above (roadmap D-P04(b): "this mapping lives
// in one function in permissionService.ts, not at call sites").
//
// Why this is needed at all: seedDefaultPermissionsForTenant only seeds a
// tenant that has ZERO RolePermission rows, so every existing tenant's
// roles hold exactly the keys they held before this change. Without an
// implication, adding requirePermission("accommodation.reservations.view")
// would lock every existing tenant's Front Desk/GM/Accounting out of the
// reservation list the moment this deploys.
//
// Why this does NOT restore the vulnerability: each entry is a list of
// alternative requirement SETS — the new key is implied only when the
// role holds EVERY key in at least one set. The sets are chosen so that
// exactly the roles with a legitimate operational need gain the key, and
// the roles the audit found over-privileged do not:
//   - reservation/guest reads: implied by `reservations` (Front Desk, GM)
//     or `payments` (Accounting/cashiers — collecting a payment, the
//     invoices page and the Master POS all need to look up the stay).
//     HOUSEKEEPING/KITCHEN/LAUNDRY/SECURITY hold neither, so they lose
//     the PII read they had only by omission (PF-09a/b).
//   - guest edits: implied by `reservations` only (guest-record owner).
//   - cross-BU refund execution (`payments.refund`): implied only by
//     `payments` AND `accounting` together — a finance/management
//     combination GM and ACCOUNTING hold by default and FRONT_DESK does
//     not. This is the PF-11 fix for existing tenants: Front Desk's
//     `payments` alone no longer refunds anything (see
//     paymentService.assertRefundAuthorized), with no Owner action needed.
//   - `accommodation.payments.refund` has NO legacy implication on
//     purpose — it is only ever an explicit grant.
// A role that holds the new key explicitly is unaffected by this table.
export const LEGACY_IMPLIED_RESOURCES: Partial<Record<Resource, Resource[][]>> = {
  "accommodation.reservations.view": [["reservations"], ["payments"]],
  "guests.view": [["reservations"], ["payments"]],
  "guests.manage": [["reservations"]],
  "payments.refund": [["payments", "accounting"]],
  // P2 Package 1 — configuration of models/eligibility and inventory was
  // always `properties` (room and room-type CRUD); availability is read by
  // reservations staff and housekeeping (guest-free); holds are a
  // reservations power; blocks are a maintenance-manager or property-
  // configuration power. None of these is a new authority for any role.
  "accommodation.models.configure": [["properties"]],
  "accommodation.inventory.manage": [["properties"]],
  "accommodation.availability.view": [["reservations"], ["housekeeping"]],
  "accommodation.holds.manage": [["reservations"]],
  "accommodation.blocks.manage": [["maintenance_manage"], ["properties"]],
  // Pricing reads were already part of making reservations. Managing new
  // rate plans replaces the existing properties-gated Room Type price edit.
  "accommodation.rates.view": [["reservations"]],
  "accommodation.rates.manage": [["properties"]],

  // ---- Phase 1(b): granular order / work keys -------------------------------
  // Every key below SPLITS a power that an older, broader key already carried.
  // Each is implied by exactly the older key(s) whose routes previously gated
  // that power, so no existing role gains or loses anything. Narrow roles (the
  // Waiter, Bartender, Barista and Room Attendant templates) are built from the
  // new keys alone and therefore do NOT receive the broader powers.
  //
  // Restaurant / kitchen: kitchen_orders used to cover create + hold + resume;
  // kitchen_manage covered everything else (items, status, pay, split, merge,
  // assign, transfer, promo, void, discount).
  "restaurant.orders.take": [["kitchen_orders"], ["kitchen_manage"]],
  "restaurant.orders.settle": [["kitchen_manage"]],
  "kitchen.orders.progress": [["kitchen_manage"]],
  // Bar / Coffee: *.orders.manage covered take + settle + supervise.
  "bar.orders.take": [["bar.orders.manage"]],
  "bar.orders.settle": [["bar.orders.manage"]],
  "bar.orders.takeOwn": [["bar.orders.take"], ["bar.orders.manage"]],
  "bar.orders.progress": [["bar.orders.take"], ["bar.orders.manage"]],
  "coffeeShop.orders.take": [["coffeeShop.orders.manage"]],
  "coffeeShop.orders.settle": [["coffeeShop.orders.manage"]],
  // Housekeeping: `housekeeping` covered cleaning AND inspecting any room.
  "housekeeping.rooms.work": [["housekeeping"]],
  "housekeeping.rooms.inspect": [["housekeeping"], ["housekeeping_assign"]],
  // Maintenance: own-task progress was gated by maintenance_report in WP-8C.
  "maintenance.tasks.work": [["maintenance_report"], ["maintenance_manage"]],

  // ---- P2-01: cashier sessions ----------------------------------------------
  // Opening/closing ONE'S OWN session moves no money, so anyone who already collects payments may do it (the outlet's
  // own collection key is ALSO required per Business Unit by the service). Seeing other cashiers' sessions and reviewing
  // discrepancies are accountability functions of the roles that already hold refund authority (GM, Accounting).
  // closing SOMEONE ELSE'S session (supervise) is implied by NOTHING: it must be granted explicitly (Owner already has it).
  "cashier.session.open": [["payments"], ["restaurant.orders.settle"], ["bar.orders.settle"], ["coffeeShop.orders.settle"]],
  "cashier.session.close": [["payments"], ["restaurant.orders.settle"], ["bar.orders.settle"], ["coffeeShop.orders.settle"]],
  // ---- Business date: SEEING the property's operating date is for anyone who takes payments or runs a drawer (it is an
  // indicator, not a power). ADVANCING it (operatingDay.close) and configuring the timezone / starting the calendar
  // (operatingDay.manage) are implied by NOTHING: closing one's own cashier session never closes the property's day.
  "operatingDay.view": [["payments"], ["restaurant.orders.settle"], ["bar.orders.settle"], ["coffeeShop.orders.settle"], ["cashier.session.view"], ["operatingDay.close"], ["operatingDay.manage"]],
  "cashier.session.view": [["payments.refund"]],
  "cashier.session.review": [["payments.refund"]],
};

// Effective = explicit grants ∪ every key whose requirement set is fully
// held. One pass is enough: no implied key appears inside another
// requirement set, so implications never chain.
export function expandEffectiveResources(granted: Iterable<string>): Set<string> {
  const effective = new Set(granted);
  for (const [implied, requirementSets] of Object.entries(LEGACY_IMPLIED_RESOURCES) as [Resource, Resource[][]][]) {
    if (effective.has(implied)) continue;
    if (requirementSets.some((set) => set.every((key) => effective.has(key)))) effective.add(implied);
  }
  return effective;
}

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
    "gym.classes.view",
    "gym.classes.manage",
    "gym.attendance.view",
    "gym.attendance.manage",
    "gym.personalTraining.view",
    "gym.personalTraining.manage",
    "gym.retail.view",
    "gym.retail.manage",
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
    "laundryServices.orders.view",
    "laundryServices.orders.manage",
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
    // WP-8A1 — explicit for new tenants (existing tenants receive the same
    // effective authority through LEGACY_IMPLIED_RESOURCES).
    "accommodation.reservations.view",
    "accommodation.payments.refund",
    "guests.view",
    "guests.manage",
    "payments.refund",
    // WP-8B — new tenants only (seeded defaults); existing tenants' GMs need
    // an explicit Owner grant (no legacy implication).
    "audit.view",
    // P2 Package 1 — explicit for new tenants (existing tenants' GMs hold
    // the same effective authority through LEGACY_IMPLIED_RESOURCES).
    "accommodation.models.configure",
    "accommodation.inventory.manage",
    "accommodation.availability.view",
    "accommodation.holds.manage",
    "accommodation.blocks.manage",
    "accommodation.rates.view",
    "accommodation.rates.manage",
  ],
  // WP-8A1 — FRONT_DESK keeps `payments` (receive payments, post
  // incidental charges) but receives NO refund key: refunds are executed
  // by a manager or finance role until an approval workflow exists (D-A04).
  FRONT_DESK: ["accommodation.reservations.view", "accommodation.rates.view", "concierge", "facilities_book", "guest_services", "guest_requests_queue", "guests.view", "guests.manage", "kitchen_orders", "laundry_request", "lost_found_report", "lost_found_manage", "maintenance_report", "payments", "reservations", "restaurant.tables.view", "restaurant.reservations.view", "restaurant.reservations.manage", "security_create"],
  HOUSEKEEPING: ["guest_services", "housekeeping", "inventory_report", "laundry_request", "lost_found_report", "maintenance_report"],
  KITCHEN: ["inventory_report", "kitchen_orders", "kitchen_manage", "restaurant.tables.view", "restaurant.recipes.view"],
  LAUNDRY: ["inventory_report", "laundry_request", "laundry_manage"],
  SECURITY: ["security", "security_create", "lost_found_report", "maintenance_report"],
  ACCOUNTING: ["accommodation.reservations.view", "accommodation.rates.view", "accounting", "finance", "guests.view", "inventory_report", "inventory_manage", "payments", "payments.refund", "reports", "suppliers"],
};
