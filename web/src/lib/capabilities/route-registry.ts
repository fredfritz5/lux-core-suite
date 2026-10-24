import { evaluateRequirement, type CapabilitySnapshot, type Requirement } from "./model";

// WP-8A2 — the route-to-capability registry. Replaces the ~146 hardcoded
// `useRequireAuth(["OWNER", "GM", ...])` role lists that used to live in
// each dashboard.*.tsx file.
//
// How each entry was derived: from the backend gate on the page's PRIMARY
// API (the call the page cannot function without), read from the route
// definitions themselves — e.g. /dashboard/bar/areas lists GET /bar/areas,
// which the backend gates with requirePermission("bar.areas.view") behind
// gateRouter("bar"). Secondary calls on a page (a staff picker, a media
// uploader) keep their own backend gate and are hidden/disabled at the
// action level where it matters; the page is not refused just because a
// side panel is unavailable.
//
// Business units: `businessUnits` lists the units of which at least one
// must be ACTIVE + entitled for the current property context (exactly what
// GET /my-business-units returns, which mirrors the backend's
// requireBusinessUnit). It is set where the backend gates the primary API
// by installation, and on every /dashboard/<unit>/... page, whose content
// is that unit's own. Platform-level pages whose backend is not BU-gated
// (Maintenance, Lost & Found, Guest Requests, Guests, Security, Kitchen
// POS, Staff, Inventory, Finance, ...) do NOT require a unit here, so a
// Restaurant-only or Spa-only tenant keeps them.
//
// An unregistered /dashboard path is DENIED (fail closed). A test
// (web/tests/capabilities/route-registry.test.ts) proves every route file
// under src/routes is registered.

export type WorkspaceKind =
  | "portfolio"
  | "management"
  | "front-office"
  | "reservations"
  | "housekeeping"
  | "maintenance"
  | "food-beverage"
  | "unit-operations"
  | "finance"
  | "security"
  | "workforce"
  | "inventory"
  | "service";

export interface RouteRule {
  path: string;
  label: string;
  requirement: Requirement;
  // Any-of: the page needs at least one of these units active in context.
  businessUnits?: readonly string[];
  // Pages that are a sensible place to LAND after login (see landing.ts).
  workspace?: WorkspaceKind;
  operatingModel?: string;
}

const any = (...keys: string[]): Requirement => ({ anyOf: keys });
const all = (...keys: string[]): Requirement => ({ allOf: keys });
const AUTHENTICATED: Requirement = {};

// Business-unit sub-pages share one shape: finance/inventory/reports/staff/
// settings pages reuse the platform keys their panels call
// (accounting, inventory_report, reports, staff, business_units_manage).
function unitPages(
  unitId: string,
  base: string,
  label: string,
  pages: { sub: string; label: string; requirement: Requirement; workspace?: WorkspaceKind }[],
): RouteRule[] {
  const shared: { sub: string; label: string; requirement: Requirement; workspace?: WorkspaceKind }[] = [
    { sub: "finance", label: "Finance", requirement: any("accounting") },
    { sub: "inventory", label: "Inventory", requirement: any("inventory_report") },
    { sub: "reports", label: "Reports", requirement: any("reports") },
    { sub: "staff", label: "Staff", requirement: any("staff") },
    { sub: "settings", label: "Settings", requirement: any("business_units_manage") },
  ];
  return [...pages, ...shared].map((p) => ({
    path: p.sub ? `${base}/${p.sub}` : base,
    label: `${label} · ${p.label}`,
    requirement: p.requirement,
    businessUnits: [unitId],
    workspace: p.workspace,
  }));
}

export const ROUTE_RULES: readonly RouteRule[] = [
  // ---------------- authenticated-only utility pages ----------------
  { path: "/dashboard/access-unavailable", label: "Access unavailable", requirement: AUTHENTICATED },
  { path: "/dashboard/branches", label: "My Branches", requirement: AUTHENTICATED },
  // The page asks the server which workbooks this user may use
  // (imports are filtered per workbook by destination permission).
  { path: "/dashboard/data-import", label: "Data Import", requirement: AUTHENTICATED },

  // ---------------- Owner portfolio (cross-property scope) ----------------
  { path: "/dashboard/owner", label: "Portfolio", requirement: { derived: "platform.portfolio" }, workspace: "portfolio" },
  { path: "/dashboard/owner/analytics", label: "Portfolio Analytics", requirement: { derived: "platform.portfolio" } },
  { path: "/dashboard/owner/forecast", label: "Forecast", requirement: { derived: "platform.portfolio" } },
  { path: "/dashboard/owner/inventory", label: "Portfolio Inventory", requirement: { derived: "platform.portfolio" } },
  { path: "/dashboard/owner/properties", label: "Portfolio Branches", requirement: { derived: "platform.portfolio" } },
  { path: "/dashboard/owner/revenue", label: "Revenue", requirement: { derived: "platform.portfolio" } },
  { path: "/dashboard/owner/staff", label: "Staff & Permissions", requirement: { derived: "platform.portfolio" } },
  { path: "/dashboard/owner/accommodation", label: "Accommodation Portfolio", requirement: { derived: "platform.portfolio" } },

  // ---------------- Branch management (P1) — NOT Business-Unit-gated ----------------
  // P1-B — the cross-unit management overview for one branch. Its primary
  // APIs are GET /reports/management-summary (`reports`) and the workforce
  // reads (`staff`); neither is unit-gated, so a Restaurant-only or
  // Spa-only branch gets it too. Sections inside check their own keys.
  { path: "/dashboard/manage", label: "Management Overview", requirement: all("reports", "staff"), workspace: "management" },
  // P1-C — the property-oriented Branch Manager workspace. Every section
  // checks its own key (staff / reports / properties / maintenance_report
  // / security); the page is useful with any one of the first three.
  // Branch scope is the server's (attachPropertyContext), never this page's.
  { path: "/dashboard/property", label: "Property Overview", requirement: any("staff", "reports", "properties") },

  // ---------------- Owner administration (backend requireRole("OWNER")) ----------------
  { path: "/dashboard/permissions", label: "Staff & Permissions (roles)", requirement: { derived: "platform.ownerAdministration" } },

  // ---------------- Accommodation (backend gateRouter("accommodation")) ----------------
  // GET /reports/dashboard (reports) + rooms/reservations behind the Accommodation gate.
  { path: "/dashboard", label: "Dashboard", requirement: any("reports"), businessUnits: ["accommodation"], workspace: "management", operatingModel: "HOTEL_LODGE" },
  // Check-in/out, walk-ins, registration, portal: POST/PATCH /reservations/* -> `reservations`.
  { path: "/dashboard/frontdesk", label: "Front Desk", requirement: any("reservations"), businessUnits: ["accommodation"], workspace: "front-office", operatingModel: "HOTEL_LODGE" },
  // GET /reservations -> accommodation.reservations.view; actions on the page check `reservations`.
  { path: "/dashboard/reservations", label: "Reservations", requirement: any("accommodation.reservations.view"), businessUnits: ["accommodation"], workspace: "reservations", operatingModel: "HOTEL_LODGE" },
  // GET /rooms has no resource key (PF-09c); writes need `properties`. Opened to the
  // room-operational capabilities the backend uses around rooms rather than to anyone.
  {
    path: "/dashboard/rooms",
    label: "Rooms",
    requirement: any("properties", "reservations", "accommodation.reservations.view", "housekeeping", "housekeeping_assign"),
    businessUnits: ["accommodation"],
  },
  {
    path: "/dashboard/accommodation/units",
    label: "Accommodation Units",
    requirement: any("properties", "reservations", "accommodation.reservations.view", "housekeeping", "housekeeping_assign"),
    businessUnits: ["accommodation"],
  },
  { path: "/dashboard/accommodation", label: "Accommodation Overview", requirement: any("properties", "reservations", "accommodation.reservations.view", "housekeeping", "housekeeping_assign", "maintenance_report", "reports"), businessUnits: ["accommodation"], workspace: "unit-operations" },
  { path: "/dashboard/accommodation/hotel", label: "Hotel & Lodge", requirement: any("properties", "reservations", "accommodation.reservations.view", "housekeeping", "housekeeping_assign", "reports"), businessUnits: ["accommodation"], workspace: "unit-operations", operatingModel: "HOTEL_LODGE" },
  { path: "/dashboard/accommodation/short-stay", label: "Short-Stay Rental", requirement: any("properties", "reservations", "accommodation.reservations.view", "housekeeping", "housekeeping_assign"), businessUnits: ["accommodation"], workspace: "unit-operations", operatingModel: "SHORT_STAY_RENTAL" },
  { path: "/dashboard/accommodation/serviced-apartment", label: "Serviced Apartment", requirement: any("properties", "reservations", "accommodation.reservations.view", "housekeeping", "housekeeping_assign"), businessUnits: ["accommodation"], workspace: "unit-operations", operatingModel: "SERVICED_APARTMENT" },
  { path: "/dashboard/accommodation/extended-stay", label: "Extended Stay", requirement: any("properties", "reservations", "accommodation.reservations.view", "housekeeping", "housekeeping_assign"), businessUnits: ["accommodation"], workspace: "unit-operations", operatingModel: "EXTENDED_STAY" },
  { path: "/dashboard/accommodation/residential", label: "Residential Rental", requirement: any("properties", "accommodation.inventory.manage", "accommodation.availability.view"), businessUnits: ["accommodation"], workspace: "unit-operations", operatingModel: "RESIDENTIAL_RENTAL" },
  { path: "/dashboard/accommodation/unit-types", label: "Unit Types", requirement: any("properties", "accommodation.inventory.manage", "accommodation.reservations.view"), businessUnits: ["accommodation"] },
  { path: "/dashboard/accommodation/eligibility", label: "Model Eligibility", requirement: any("properties", "accommodation.inventory.manage", "accommodation.reservations.view", "housekeeping"), businessUnits: ["accommodation"] },
  // Room status transitions (housekeeping), assignment (housekeeping_assign).
  { path: "/dashboard/housekeeping", label: "Housekeeping", requirement: any("housekeeping", "housekeeping_assign"), businessUnits: ["accommodation"], workspace: "housekeeping" },
  { path: "/dashboard/channels", label: "OTA Channels", requirement: any("channels"), businessUnits: ["accommodation"], operatingModel: "HOTEL_LODGE" },
  // Lists reservations (accommodation.reservations.view) and payments (payments).
  { path: "/dashboard/invoices", label: "Invoices", requirement: all("payments", "accommodation.reservations.view"), businessUnits: ["accommodation"], operatingModel: "HOTEL_LODGE" },
  { path: "/dashboard/accommodation/finance", label: "Accommodation · Finance", requirement: any("accounting"), businessUnits: ["accommodation"] },
  { path: "/dashboard/accommodation/inventory", label: "Accommodation · Inventory", requirement: any("inventory_report"), businessUnits: ["accommodation"] },
  { path: "/dashboard/accommodation/reports", label: "Accommodation · Reports", requirement: any("reports"), businessUnits: ["accommodation"] },
  { path: "/dashboard/accommodation/staff", label: "Accommodation · Staff", requirement: any("staff"), businessUnits: ["accommodation"] },
  // Legacy setup URL redirects into the Owner portfolio. The live setup
  // workspace is platform-level because it spans Accommodation branches.
  { path: "/dashboard/accommodation/setup", label: "Accommodation Setup", requirement: { derived: "platform.ownerAdministration" } },
  // UX-3 — the guided setup. Owner-only (it includes choosing the accommodation type, which is Owner-only
  // authority) and per branch, so a business with one property opens it directly and a multi-property
  // Owner is asked to pick the property.
  { path: "/dashboard/setup", label: "Setup guide", requirement: { derived: "platform.ownerAdministration" }, businessUnits: ["accommodation"] },
  { path: "/dashboard/accommodation/buildings", label: "Buildings & Locations", requirement: any("properties", "accommodation.inventory.manage", "accommodation.availability.view"), businessUnits: ["accommodation"] },
  { path: "/dashboard/accommodation/rates", label: "Pricing & Rate Plans", requirement: any("accommodation.rates.view", "accommodation.rates.manage"), businessUnits: ["accommodation"] },

  // ---------------- Platform-level guest-facing operations (backend NOT BU-gated) ----------------
  { path: "/dashboard/guests", label: "Guests", requirement: any("guests.view"), workspace: "service" },
  { path: "/dashboard/guest-requests", label: "Guest Requests", requirement: any("guest_requests_queue"), workspace: "service" },
  // GuestServiceRequestsPanel -> /guest-service-requests (guest_services). The nav entry
  // additionally carries the nav-only `concierge` key (PF-08), see nav.ts.
  { path: "/dashboard/concierge", label: "Concierge", requirement: any("guest_services"), workspace: "service" },
  { path: "/dashboard/maintenance", label: "Maintenance", requirement: any("maintenance_report"), workspace: "maintenance" },
  { path: "/dashboard/lost-found", label: "Lost & Found", requirement: any("lost_found_report"), workspace: "service" },
  // GET /reports/dashboard (reports); not BU-gated server-side.
  { path: "/dashboard/analytics", label: "Analytics", requirement: any("reports") },

  // ---------------- Platform-level operations / management ----------------
  { path: "/dashboard/security", label: "Security", requirement: any("security"), workspace: "security" },
  { path: "/dashboard/inventory", label: "Inventory", requirement: any("inventory_report"), workspace: "inventory" },
  { path: "/dashboard/staff", label: "Staff", requirement: any("staff"), workspace: "workforce" },
  { path: "/dashboard/staff-leave", label: "Leave", requirement: any("staff") },
  { path: "/dashboard/properties", label: "Branches", requirement: any("properties") },
  // Kitchen orders / POS: POST /kitchen-orders (kitchen_orders), board actions (kitchen_manage).
  // Platform kitchen router, not BU-gated server-side.
  { path: "/dashboard/kitchen", label: "Orders (POS)", requirement: any("kitchen_orders", "kitchen_manage"), workspace: "food-beverage" },
  { path: "/dashboard/facilities", label: "Facilities", requirement: any("facilities_manage") },
  { path: "/dashboard/automation", label: "Automation", requirement: any("automation") },
  // Domain/facility types need `settings`; the staff list needs `staff`.
  { path: "/dashboard/settings", label: "Settings", requirement: any("settings", "staff") },
  // Plan changes need `settings`; unit installs need `business_units_manage`.
  { path: "/dashboard/subscription", label: "Subscription & Business Units", requirement: any("settings", "business_units_manage") },

  // ---------------- Finance ----------------
  { path: "/dashboard/finance", label: "Finance", requirement: any("accounting"), workspace: "finance" },
  { path: "/dashboard/payments", label: "Master POS", requirement: any("payments"), workspace: "finance" },
  { path: "/dashboard/suppliers", label: "Suppliers", requirement: any("suppliers") },
  { path: "/dashboard/accounting", label: "Accounting", requirement: any("accounting"), workspace: "finance" },
  { path: "/dashboard/reports", label: "Reports", requirement: any("reports"), workspace: "finance" },
  // WP-8B — GET /audit-logs requires `audit.view` (scope decided server-side).
  { path: "/dashboard/audit", label: "Audit Log", requirement: any("audit.view") },

  // ---------------- Restaurant ----------------
  ...unitPages("restaurant", "/dashboard/restaurant", "Restaurant", [
    { sub: "", label: "Dashboard", requirement: any("restaurant.dashboard.view"), workspace: "food-beverage" },
    { sub: "tables", label: "Tables", requirement: any("restaurant.tables.view") },
    { sub: "dining-areas", label: "Dining Areas", requirement: any("restaurant.diningAreas.view") },
    { sub: "menu", label: "Menu", requirement: any("restaurant.menu.view") },
    { sub: "menu-categories", label: "Categories", requirement: any("restaurant.menu.view") },
    { sub: "reservations", label: "Reservations", requirement: any("restaurant.reservations.view"), workspace: "food-beverage" },
    { sub: "promotions", label: "Promotions", requirement: any("restaurant.promotions.view") },
  ]),
  // Shared by Restaurant, Bar and Coffee Shop (backend ANY_RECIPE_VIEW).
  {
    path: "/dashboard/restaurant/recipes",
    label: "Recipes",
    requirement: any("restaurant.recipes.view", "bar.drinks.view", "coffeeShop.menu.view"),
    businessUnits: ["restaurant", "bar", "coffee_shop"],
  },

  // ---------------- Bar & Lounge ----------------
  ...unitPages("bar", "/dashboard/bar", "Bar & Lounge", [
    { sub: "", label: "Dashboard", requirement: any("bar.dashboard.view"), workspace: "food-beverage" },
    { sub: "orders", label: "Orders", requirement: any("bar.orders.view"), workspace: "food-beverage" },
    { sub: "areas", label: "Areas", requirement: any("bar.areas.view") },
    { sub: "seating", label: "Seating", requirement: any("bar.seating.view") },
    { sub: "drinks", label: "Drinks", requirement: any("bar.drinks.view") },
    { sub: "drink-categories", label: "Drink Categories", requirement: any("bar.drinks.view") },
    { sub: "modifiers", label: "Modifiers", requirement: any("bar.modifiers.view") },
  ]),

  // ---------------- Coffee Shop ----------------
  ...unitPages("coffee_shop", "/dashboard/coffee-shop", "Coffee Shop", [
    { sub: "", label: "Dashboard", requirement: any("coffeeShop.dashboard.view"), workspace: "food-beverage" },
    { sub: "orders", label: "Orders", requirement: any("coffeeShop.orders.view"), workspace: "food-beverage" },
    { sub: "counters", label: "Counters", requirement: any("coffeeShop.counters.view") },
    { sub: "seating-areas", label: "Seating Areas", requirement: any("coffeeShop.seatingAreas.view") },
    { sub: "menu", label: "Menu", requirement: any("coffeeShop.menu.view") },
    { sub: "menu-categories", label: "Categories", requirement: any("coffeeShop.menu.view") },
    { sub: "modifiers", label: "Modifiers", requirement: any("coffeeShop.modifiers.view") },
  ]),

  // ---------------- Spa ----------------
  ...unitPages("spa", "/dashboard/spa", "Spa", [
    { sub: "", label: "Dashboard", requirement: any("spa.dashboard.view"), workspace: "unit-operations" },
    { sub: "appointments", label: "Appointments", requirement: any("spa.appointments.view"), workspace: "unit-operations" },
    { sub: "treatments", label: "Treatments", requirement: any("spa.treatments.view") },
    { sub: "treatment-categories", label: "Treatment Categories", requirement: any("spa.treatments.view") },
    { sub: "treatment-rooms", label: "Treatment Rooms", requirement: any("spa.treatmentRooms.view") },
    { sub: "therapists", label: "Therapists", requirement: any("spa.therapists.view") },
    { sub: "packages", label: "Packages", requirement: any("spa.packages.view") },
    { sub: "retail-sales", label: "Retail Sales", requirement: any("spa.retail.view") },
  ]),

  // ---------------- Gym ----------------
  ...unitPages("gym", "/dashboard/gym", "Gym", [
    { sub: "", label: "Dashboard", requirement: any("gym.dashboard.view"), workspace: "unit-operations" },
    { sub: "membership-plans", label: "Membership Plans", requirement: any("gym.plans.view") },
    { sub: "members", label: "Members", requirement: any("gym.members.view"), workspace: "unit-operations" },
    { sub: "trainers", label: "Trainers", requirement: any("gym.trainers.view") },
    { sub: "fitness-areas", label: "Fitness Areas", requirement: any("gym.fitnessAreas.view") },
    { sub: "equipment", label: "Equipment", requirement: any("gym.equipment.view") },
    { sub: "classes", label: "Classes", requirement: any("gym.classes.view") },
    { sub: "attendance", label: "Attendance", requirement: any("gym.attendance.view"), workspace: "unit-operations" },
    { sub: "personal-training", label: "Personal Training", requirement: any("gym.personalTraining.view") },
    { sub: "retail-sales", label: "Retail Sales", requirement: any("gym.retail.view") },
  ]),

  // ---------------- Conference & Events ----------------
  ...unitPages("conference_events", "/dashboard/conference-events", "Conference & Events", [
    { sub: "", label: "Dashboard", requirement: any("conferenceEvents.dashboard.view"), workspace: "unit-operations" },
    { sub: "venues", label: "Venues", requirement: any("conferenceEvents.venues.view") },
    { sub: "bookings", label: "Bookings", requirement: any("conferenceEvents.bookings.view"), workspace: "unit-operations" },
  ]),

  // ---------------- Laundry Services ----------------
  ...unitPages("laundry_services", "/dashboard/laundry-services", "Laundry Services", [
    { sub: "", label: "Dashboard", requirement: any("laundryServices.dashboard.view"), workspace: "unit-operations" },
    { sub: "orders", label: "Orders", requirement: any("laundryServices.orders.view"), workspace: "unit-operations" },
    { sub: "services", label: "Services", requirement: any("laundryServices.services.view") },
    { sub: "categories", label: "Service Categories", requirement: any("laundryServices.services.view") },
  ]),

  // ---------------- Pool & Recreation ----------------
  ...unitPages("pool_recreation", "/dashboard/pool-recreation", "Pool & Recreation", [
    { sub: "", label: "Dashboard", requirement: any("poolRecreation.dashboard.view"), workspace: "unit-operations" },
    { sub: "areas", label: "Pools", requirement: any("poolRecreation.areas.view") },
    { sub: "activity-categories", label: "Activity Categories", requirement: any("poolRecreation.activities.view") },
    { sub: "activities", label: "Activities", requirement: any("poolRecreation.activities.view") },
    { sub: "instructors", label: "Instructors", requirement: any("poolRecreation.instructors.view") },
    { sub: "rentals", label: "Rentals", requirement: any("poolRecreation.rentals.view") },
    { sub: "bookings", label: "Bookings", requirement: any("poolRecreation.bookings.view"), workspace: "unit-operations" },
  ]),

  // ---------------- Transportation ----------------
  ...unitPages("transportation", "/dashboard/transportation", "Transportation", [
    { sub: "", label: "Dashboard", requirement: any("transportation.dashboard.view"), workspace: "unit-operations" },
    { sub: "vehicles", label: "Vehicles", requirement: any("transportation.vehicles.view") },
    { sub: "drivers", label: "Drivers", requirement: any("transportation.drivers.view") },
    { sub: "service-categories", label: "Service Categories", requirement: any("transportation.services.view") },
    { sub: "services", label: "Services", requirement: any("transportation.services.view") },
    { sub: "locations", label: "Locations", requirement: any("transportation.locations.view") },
    { sub: "bookings", label: "Bookings", requirement: any("transportation.bookings.view"), workspace: "unit-operations" },
  ]),
];

const RULES_BY_PATH = new Map<string, RouteRule>(ROUTE_RULES.map((r) => [r.path, r]));

export function normalizePath(pathname: string): string {
  const withoutQuery = pathname.split(/[?#]/)[0] ?? "";
  const trimmed = withoutQuery.length > 1 ? withoutQuery.replace(/\/+$/, "") : withoutQuery;
  return trimmed || "/";
}

export function findRouteRule(pathname: string): RouteRule | undefined {
  return RULES_BY_PATH.get(normalizePath(pathname));
}

// The context a route decision needs beyond the user's permissions.
export interface AccessContext {
  // Active + entitled units for the CURRENT property context (from
  // GET /my-business-units?propertyId=...). null = still loading / unknown.
  activeUnits: ReadonlySet<string> | null;
  // A concrete branch is selected (false = "All properties" portfolio
  // scope, or no branch resolved yet).
  propertySelected: boolean;
  // The user could pick a specific branch to unlock a branch-installed unit
  // (multi-branch tenant + portfolio scope).
  canSelectBranch: boolean;
  // Effective model set for a concrete Accommodation branch. null means
  // the authorized branch configuration is still loading.
  activeAccommodationModels?: ReadonlySet<string> | null;
  accommodationModelsError?: boolean;
}

export type RouteAccess =
  | { state: "loading" }
  | { state: "allowed"; rule: RouteRule }
  | { state: "error" }
  | { state: "unauthenticated" }
  | { state: "denied"; reason: "unregistered"; rule?: undefined }
  | { state: "denied"; reason: "permission"; rule: RouteRule; missing: string[] }
  | { state: "denied"; reason: "select-branch"; rule: RouteRule; units: readonly string[] }
  | { state: "denied"; reason: "business-unit"; rule: RouteRule; units: readonly string[] }
  | { state: "denied"; reason: "operating-model"; rule: RouteRule; model: string };

// The single decision every dashboard page, the nav and the landing
// resolver share. Order: authentication -> registration -> permission ->
// business-unit installation/entitlement for the current property context.
// Fails closed at every step.
export function evaluateRouteAccess(pathname: string, snapshot: CapabilitySnapshot, context: AccessContext): RouteAccess {
  if (snapshot.status === "unauthenticated") return { state: "unauthenticated" };
  if (snapshot.status === "error") return { state: "error" };
  if (snapshot.status === "loading") return { state: "loading" };

  const rule = findRouteRule(pathname);
  if (!rule) return { state: "denied", reason: "unregistered" };

  const result = evaluateRequirement(snapshot, rule.requirement);
  if (!result.allowed) {
    return { state: "denied", reason: "permission", rule, missing: result.missingDerived ? [result.missingDerived] : result.missing };
  }

  if (rule.businessUnits && rule.businessUnits.length > 0) {
    if (context.activeUnits === null) return { state: "loading" };
    const active = context.activeUnits;
    if (!rule.businessUnits.some((u) => active.has(u))) {
      // An Owner viewing "All properties" in a tenant whose unit is
      // installed per branch gets the backend's "not installed" 403 on
      // these routes (OPS-06). Say what actually helps: pick a branch.
      if (!context.propertySelected && context.canSelectBranch) {
        return { state: "denied", reason: "select-branch", rule, units: rule.businessUnits };
      }
      return { state: "denied", reason: "business-unit", rule, units: rule.businessUnits };
    }
  }

  if (rule.operatingModel) {
    // A model-gated page can only be evaluated against ONE branch's models,
    // and those models can't be loaded without a selected property. A
    // portfolio-scope user (bypass) with no branch selected therefore gets the
    // select-branch answer — not "loading", which never ends. This used to
    // test canSelectBranch (more than one property), so an Owner with exactly
    // one property sat on "Checking access" forever at /dashboard (the blank
    // page). RouteAccessGate selects the only property automatically; with
    // several it shows the choose-a-branch prompt.
    if (!context.propertySelected && (context.canSelectBranch || snapshot.bypass)) return { state: "denied", reason: "select-branch", rule, units: rule.businessUnits ?? ["accommodation"] };
    if (context.accommodationModelsError) return { state: "error" };
    if (context.activeAccommodationModels === null || context.activeAccommodationModels === undefined) return { state: "loading" };
    if (!context.activeAccommodationModels.has(rule.operatingModel)) return { state: "denied", reason: "operating-model", rule, model: rule.operatingModel };
  }

  return { state: "allowed", rule };
}
