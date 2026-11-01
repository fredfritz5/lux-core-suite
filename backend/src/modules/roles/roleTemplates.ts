import { DEFAULT_ROLE_RESOURCES, RESOURCES, type Resource } from "../permissions/permissionCatalog.js";
import { businessUnitForPermissionResource, setRoleResources } from "../permissions/permissionService.js";
import { createCustomRole, RoleAlreadyExistsError } from "./roleService.js";
import { isBusinessUnitActiveAnywhere } from "../businessUnits/businessUnitService.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";

// WP-8C — role TEMPLATES. Recommended permission bundles an Owner applies to
// create an ordinary, editable custom Role. They are not identities: the
// application never branches on a template key, and applying one grants
// authority to NOBODY (a Role with no holders is inert until someone is
// assigned it, subject to the grant ceiling).
//
// The names and intended authority come verbatim from
// HOSPITALITY_CORE_ROLE_AND_WORKSPACE_MATRIX.md §5 ("38 proposed templates",
// field 8). A template lists the keys it WANTS; at read time they are
// split into `resources` (keys that exist in the catalogue today) and
// `pendingKeys` (keys the Matrix names but the catalogue does not have yet,
// e.g. `restaurant.orders.take`). A template with pending keys is PARTIAL:
// it applies with the existing keys only and says what is still missing —
// it never substitutes a broader existing key to "make up" for a missing one
// (that would silently hand out payment/void power).

export type TemplateArea =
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

interface TemplateDef {
  key: string;
  name: string;
  area: TemplateArea;
  /** Business unit the role is limited to, or null for a shared / organization-wide role. */
  businessUnitId: string | null;
  wants: string[];
  summary: string;
  /** false for the two platform-tier templates: they belong to the SaaS operator, not a tenant. */
  tenantApplicable?: boolean;
}

const unitKeys = (unit: string): string[] => (RESOURCES as readonly string[]).filter((r) => businessUnitForPermissionResource(r) === unit);
const gm = (): string[] => (DEFAULT_ROLE_RESOURCES.GM ?? []) as string[];
const frontDesk = (): string[] => (DEFAULT_ROLE_RESOURCES.FRONT_DESK ?? []) as string[];

const DEFS: TemplateDef[] = [
  // ---- Matrix §5.1 Platform, management and shared-service roles
  { key: "TENANT_ADMINISTRATOR", name: "Tenant Administrator", area: "MANAGEMENT", businessUnitId: null, wants: ["staff", "staff.access.manage", "role.manage"], summary: "Access administration on the Owner's behalf; no finance." },
  { key: "AREA_MANAGER", name: "Area Manager", area: "MANAGEMENT", businessUnitId: null, wants: [...gm(), "operatingDay.close"], summary: "Oversees several branches (assign this role per branch)." },
  { key: "FINANCE_MANAGER", name: "Finance Manager", area: "MANAGEMENT", businessUnitId: null, wants: ["accounting", "finance", "payments.refund", "reports", "audit.view", "approval.decide"], summary: "Financial control, approvals, reconciliation." },
  { key: "OUTLET_CASHIER", name: "Outlet Cashier", area: "MANAGEMENT", businessUnitId: null, wants: ["payments", "payments.receive", "cashier.session.open", "cashier.session.close"], summary: "Takes payments for assigned outlets; closes the till." },
  { key: "STOREKEEPER", name: "Storekeeper", area: "MANAGEMENT", businessUnitId: null, wants: ["inventory_report", "inventory_manage", "suppliers"], summary: "Receives, issues and counts stock." },
  { key: "HR_ADMINISTRATOR", name: "HR Administrator", area: "MANAGEMENT", businessUnitId: null, wants: ["staff", "staff.schedule"], summary: "Staff records, rosters and leave." },
  { key: "PLATFORM_SUPPORT", name: "Platform Support", area: "PLATFORM", businessUnitId: null, wants: [], summary: "Platform-tier role for the SaaS operator.", tenantApplicable: false },
  { key: "PLATFORM_BILLING_ADMIN", name: "Platform Billing Admin", area: "PLATFORM", businessUnitId: null, wants: [], summary: "Platform-tier role for the SaaS operator.", tenantApplicable: false },
  // ---- §5.2 Accommodation (and shared maintenance)
  { key: "FRONT_OFFICE_MANAGER", name: "Front Office Manager", area: "ACCOMMODATION", businessUnitId: "accommodation", wants: ["reservations", "accommodation.reservations.view", "accommodation.payments.refund", "accommodation.folio.adjust.approve", "checkout.override", "stay.roomMove"], summary: "Runs the front office; approver." },
  { key: "RESERVATIONS_AGENT", name: "Reservations Agent", area: "ACCOMMODATION", businessUnitId: "accommodation", wants: ["accommodation.reservations.view", "accommodation.availability.view", "reservations"], summary: "Sells and manages bookings. Uses the one existing bookings permission, which also covers check-in and check-out (there is no narrower key yet); no cash or refunds." },
  { key: "FRONT_OFFICE_CASHIER", name: "Front Office Cashier", area: "ACCOMMODATION", businessUnitId: "accommodation", wants: ["payments", "payments.receive", "accommodation.folio.view"], summary: "Receives payments against folios; balances the shift." },
  { key: "NIGHT_AUDITOR", name: "Night Auditor", area: "ACCOMMODATION", businessUnitId: null, wants: [...frontDesk(), "reports", "nightAudit.run", "operatingDay.close"], summary: "Overnight cover; closes the business day." },
  { key: "HOUSEKEEPING_SUPERVISOR", name: "Housekeeping Supervisor", area: "ACCOMMODATION", businessUnitId: "accommodation", wants: ["housekeeping", "housekeeping_assign", "housekeeping.rooms.inspect", "rooms.returnToService", "maintenance_report", "inventory_report", "lost_found_report"], summary: "Assigns, inspects and releases rooms." },
  { key: "MAINTENANCE_SUPERVISOR", name: "Maintenance Supervisor", area: "ACCOMMODATION", businessUnitId: null, wants: ["maintenance_manage", "maintenance_report", "inventory_report", "rooms.returnToService"], summary: "Triages, assigns and accepts repairs." },
  { key: "MAINTENANCE_TECHNICIAN", name: "Maintenance Technician", area: "ACCOMMODATION", businessUnitId: null, wants: ["maintenance_report", "maintenance.tasks.work"], summary: "Performs repairs on tasks assigned to them (own-work endpoints, key maintenance.tasks.work)." },
  // ---- §5.3 Restaurant
  { key: "RESTAURANT_MANAGER", name: "Restaurant Manager", area: "RESTAURANT", businessUnitId: "restaurant", wants: [...unitKeys("restaurant"), "reports"], summary: "Outlet P&L, menu, staffing." },
  { key: "RESTAURANT_SUPERVISOR", name: "Restaurant Supervisor", area: "RESTAURANT", businessUnitId: "restaurant", wants: ["kitchen_orders", "restaurant.pos.void", "restaurant.pos.discount", "restaurant.tables.view"], summary: "Floor control in a shift; approves voids and discounts." },
  { key: "WAITER", name: "Waiter", area: "RESTAURANT", businessUnitId: "restaurant", wants: ["restaurant.orders.take", "restaurant.tables.view"], summary: "Takes orders and serves, on their OWN orders (Phase 1(b) narrow key; no settle, void, discount or refund). Assigned-table views come with the Waiter interface." },
  { key: "HOST", name: "Host", area: "RESTAURANT", businessUnitId: "restaurant", wants: ["restaurant.reservations.view", "restaurant.reservations.manage", "restaurant.tables.view", "restaurant.tables.seat"], summary: "Reservations, seating and waitlist." },
  { key: "KITCHEN_SUPERVISOR", name: "Kitchen Supervisor", area: "RESTAURANT", businessUnitId: "restaurant", wants: ["kitchen_menu", "kitchen_orders", "restaurant.recipes.view", "kitchen.orders.progress"], summary: "Kitchen pass, 86 items, station staffing." },
  // ---- §5.4 Bar & Lounge, Coffee Shop
  { key: "BAR_MANAGER", name: "Bar Manager", area: "BAR", businessUnitId: "bar", wants: unitKeys("bar"), summary: "Bar P&L, drink list, stock." },
  { key: "BARTENDER", name: "Bartender", area: "BAR", businessUnitId: "bar", wants: ["bar.orders.view", "bar.orders.take", "bar.orders.settle"], summary: "Pours, runs tabs and takes payment; no void, discount or supervision (Phase 1(b) split)." },
  // Phase 5 - opt-in, narrow Bar templates (the BARTENDER template above is unchanged and keeps its broad historical grants).
  { key: "BAR_WAITER", name: "Bar Waiter", area: "BAR", businessUnitId: "bar", wants: ["bar.orders.takeOwn", "bar.drinks.view", "bar.modifiers.view", "bar.seating.view"], summary: "Takes and follows only their OWN Bar orders and tabs; cannot prepare for others, settle, void, discount or refund." },
  { key: "BAR_PREP", name: "Bartender (preparation only)", area: "BAR", businessUnitId: "bar", wants: ["bar.orders.progress"], summary: "Sees the preparation queue (no guest or money information) and marks drinks preparing / served; no cash, refund or cashier authority." },
  { key: "BAR_CASHIER", name: "Bar Cashier", area: "BAR", businessUnitId: "bar", wants: ["bar.orders.view", "bar.orders.settle"], summary: "Finds open Bar bills and collects payment through a cashier session; no order taking, void, discount or refund." },
  { key: "COFFEE_SHOP_SUPERVISOR", name: "Coffee Shop Supervisor", area: "COFFEE_SHOP", businessUnitId: "coffee_shop", wants: unitKeys("coffee_shop"), summary: "Counter operations and stock." },
  { key: "BARISTA", name: "Barista", area: "COFFEE_SHOP", businessUnitId: "coffee_shop", wants: ["coffeeShop.orders.view", "coffeeShop.orders.take", "coffeeShop.orders.settle"], summary: "Takes counter orders, prepares and takes payment; no void, discount or supervision (Phase 1(b) split)." },
  // ---- §5.5 Spa & Wellness, Gym & Fitness
  { key: "SPA_MANAGER", name: "Spa Manager", area: "SPA", businessUnitId: "spa", wants: unitKeys("spa"), summary: "Spa P&L, menu, therapists." },
  { key: "SPA_RECEPTIONIST", name: "Spa Receptionist", area: "SPA", businessUnitId: "spa", wants: ["spa.appointments.view", "spa.appointments.manage", "spa.packages.view", "spa.packages.manage", "spa.retail.view", "spa.retail.manage"], summary: "Bookings, check-in, payments, packages." },
  { key: "THERAPIST", name: "Therapist", area: "SPA", businessUnitId: "spa", wants: ["spa.appointments.view", "spa.appointments.work"], summary: "Delivers treatments; needs an own-appointments key (today only appointments.manage, which also takes payment)." },
  { key: "GYM_MANAGER", name: "Gym Manager", area: "GYM", businessUnitId: "gym", wants: unitKeys("gym"), summary: "Gym P&L, plans, classes." },
  { key: "GYM_RECEPTION", name: "Gym Reception", area: "GYM", businessUnitId: "gym", wants: ["gym.members.view", "gym.members.manage", "gym.attendance.view", "gym.attendance.manage", "gym.classes.view", "gym.classes.manage"], summary: "Memberships, check-in, sales." },
  { key: "TRAINER", name: "Trainer", area: "GYM", businessUnitId: "gym", wants: ["gym.classes.view", "gym.attendance.view", "gym.sessions.work"], summary: "Classes and PT sessions; needs an own-sessions key." },
  // ---- §5.6 Conference & Events, Laundry, Pool & Recreation, Transport
  { key: "EVENTS_MANAGER", name: "Events Manager", area: "CONFERENCE_EVENTS", businessUnitId: "conference_events", wants: unitKeys("conference_events"), summary: "Event sales, pricing, approvals." },
  { key: "EVENTS_COORDINATOR", name: "Events Coordinator", area: "CONFERENCE_EVENTS", businessUnitId: "conference_events", wants: ["conferenceEvents.bookings.view", "conferenceEvents.bookings.manage", "conferenceEvents.venues.view"], summary: "Plans and runs events." },
  { key: "LAUNDRY_SUPERVISOR", name: "Laundry Supervisor", area: "LAUNDRY", businessUnitId: "laundry_services", wants: unitKeys("laundry_services"), summary: "Laundry production and quality." },
  { key: "POOL_SUPERVISOR", name: "Pool Supervisor", area: "POOL", businessUnitId: "pool_recreation", wants: unitKeys("pool_recreation"), summary: "Pool operations and safety." },
  { key: "POOL_ATTENDANT", name: "Pool Attendant", area: "POOL", businessUnitId: "pool_recreation", wants: ["poolRecreation.bookings.view", "poolRecreation.bookings.manage"], summary: "Towels, rentals, bookings." },
  { key: "ACTIVITY_INSTRUCTOR", name: "Activity Instructor", area: "POOL", businessUnitId: "pool_recreation", wants: ["poolRecreation.activities.view", "poolRecreation.activities.work"], summary: "Runs activities; needs an own-activity key." },
  { key: "TRANSPORT_DISPATCHER", name: "Transport Dispatcher", area: "TRANSPORT", businessUnitId: "transportation", wants: ["transportation.bookings.view", "transportation.bookings.manage", "transportation.vehicles.view", "transportation.vehicles.manage", "transportation.drivers.view"], summary: "Schedules trips; assigns vehicles and drivers." },
  { key: "DRIVER", name: "Driver", area: "TRANSPORT", businessUnitId: "transportation", wants: ["transportation.bookings.view", "transportation.trips.work"], summary: "Drives assigned trips; needs an own-trips key." },
];

const FINANCIAL = /(^payments|\.refund$|\.pos\.(void|refund|discount)$|^finance$|^accounting$|\.settle$|\.payments\.)/;

export interface RoleTemplate {
  key: string;
  name: string;
  area: TemplateArea;
  businessUnitId: string | null;
  summary: string;
  /** Keys that exist in today's catalogue — what applying the template grants. */
  resources: Resource[];
  /** Keys the Matrix names that the catalogue does not have yet. */
  pendingKeys: string[];
  /** PARTIAL = applies with existing keys only; the pending keys must be added in a later package. */
  readiness: "READY" | "PARTIAL";
  /** true when the granted keys include payment, refund, void, discount or settlement authority. */
  grantsFinancialAuthority: boolean;
  tenantApplicable: boolean;
}

function materialize(def: TemplateDef): RoleTemplate {
  const known = new Set<string>(RESOURCES);
  const wanted = [...new Set(def.wants)];
  const resources = wanted.filter((k) => known.has(k)) as Resource[];
  const pendingKeys = wanted.filter((k) => !known.has(k));
  return {
    key: def.key,
    name: def.name,
    area: def.area,
    businessUnitId: def.businessUnitId,
    summary: def.summary,
    resources,
    pendingKeys,
    readiness: pendingKeys.length > 0 ? "PARTIAL" : "READY",
    grantsFinancialAuthority: resources.some((r) => FINANCIAL.test(r)),
    tenantApplicable: def.tenantApplicable !== false,
  };
}

export const ROLE_TEMPLATES: readonly RoleTemplate[] = DEFS.map(materialize);

export function getRoleTemplate(key: string): RoleTemplate | undefined {
  return ROLE_TEMPLATES.find((t) => t.key === key);
}

export class TemplateNotFoundError extends Error {}
export class TemplateNotApplicableError extends Error {}
export class TemplateUnitNotInstalledError extends Error {
  constructor(unit: string) {
    super(`The ${unit} business unit isn't active for this organization, so this template can't be applied yet.`);
  }
}

// Templates the tenant can sensibly use: platform-tier ones excluded, and each
// flagged with whether its business unit is active anywhere in the organization.
export async function listTemplatesForTenant(tenantId: string) {
  const out = [];
  for (const t of ROLE_TEMPLATES) {
    if (!t.tenantApplicable) continue;
    const unitActive = t.businessUnitId ? await isBusinessUnitActiveAnywhere(tenantId, t.businessUnitId) : true;
    out.push({ ...t, unitActive });
  }
  return out;
}

// Creates an ordinary custom Role from a template. Unit templates become
// BUSINESS_UNIT-scoped roles, so the unit limit is enforced by the same
// resolver as any other role. Nothing is granted to any person.
export async function applyRoleTemplate(
  tenantId: string,
  templateKey: string,
  opts: { roleKey?: string; name?: string } = {},
) {
  const template = getRoleTemplate(templateKey);
  if (!template) throw new TemplateNotFoundError(templateKey);
  if (!template.tenantApplicable) throw new TemplateNotApplicableError(templateKey);
  if (template.businessUnitId && !(await isBusinessUnitActiveAnywhere(tenantId, template.businessUnitId))) {
    throw new TemplateUnitNotInstalledError(template.businessUnitId);
  }
  const roleKey = opts.roleKey ?? template.key;
  const name = opts.name ?? template.name;
  // createCustomRole throws RoleAlreadyExistsError on a clash: an existing role is never overwritten.
  const role = await createCustomRole(tenantId, {
    key: roleKey,
    name,
    scope: template.businessUnitId ? "BUSINESS_UNIT" : "ORGANIZATION",
    businessUnitId: template.businessUnitId ?? undefined,
  });
  await setRoleResources(tenantId, role.key, template.resources);
  await withTenant(tenantId, (tx) =>
    recordAuditEvent(tx, tenantId, {
      action: "role.template.applied",
      resourceType: "role",
      resourceId: role.key,
      propertyId: null,
      businessUnitId: template.businessUnitId,
      metadata: { template: template.key, grantedKeys: template.resources.length, pendingKeys: template.pendingKeys, readiness: template.readiness, grantsFinancialAuthority: template.grantsFinancialAuthority },
    }),
  );
  return { role, template: { key: template.key, readiness: template.readiness, pendingKeys: template.pendingKeys, grantsFinancialAuthority: template.grantsFinancialAuthority } };
}

export { RoleAlreadyExistsError };
