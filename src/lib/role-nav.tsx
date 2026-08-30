import {
  Armchair,
  BarChart3,
  BedDouble,
  Boxes,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarOff,
  CalendarRange,
  ChefHat,
  ClipboardList,
  Coffee,
  ConciergeBell,
  CreditCard,
  DoorOpen,
  Dumbbell,
  Gauge,
  IdCard,
  Inbox,
  Landmark,
  LayoutDashboard,
  ListChecks,
  MapPin,
  Martini,
  Package,
  PackageSearch,
  PiggyBank,
  Radio,
  Receipt,
  Route,
  Settings,
  ShieldAlert,
  Shirt,
  ShoppingBag,
  Sparkles,
  Tags,
  Truck,
  Users,
  UtensilsCrossed,
  Waves,
  Wallet,
  Wrench,
  Zap,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { UserRole } from "@/lib/api/types";
import { getMyPermissions, type Resource } from "@/lib/api/permissions";
import { getMyBusinessUnits, type BusinessUnitSummary, type NavContribution } from "@/lib/api/businessUnits";
import { usePropertyContext } from "@/hooks/use-property-context";

// Single source of truth for every role-shell's sidebar. Previously each
// dashboard (dashboard.*.tsx, dashboard.owner.*.tsx, dashboard.frontdesk.tsx,
// etc.) hardcoded its own tiny nav array, so a role authorized on ten pages
// only ever saw links to whichever one page it happened to be standing on —
// the sidebar never reflected everything that role could actually reach.
// Every entry here lists exactly the roles useRequireAuth() already allows on
// that route; getNavForRole() filters and groups by section so a role only
// ever sees links it's genuinely authorized to follow (a link the backend
// would reject just bounces the user back to /dashboard-login, which reads
// as "broken").
// resource, when set, means this entry's real visibility is governed by
// the Owner-configurable permission system (see lib/api/permissions.ts) —
// roles becomes just the fallback for OWNER (who never needs a granted
// resource, always sees everything) and for entries with no backend
// permission of their own yet (Guests, Invoices, Analytics — those stay
// purely role-gated, matching what they've always been). getNavForRole
// checks resource first when present, falling back to roles otherwise.
//
// Front Desk, Reservations, Rooms, Properties, and OTA Channels used to
// live in this static array — they've moved to the Accommodation Business
// Unit's own contributed nav (backend/src/modules/businessUnits/definitions/
// accommodation.ts) since they only make sense for an organization that
// rents out physical rooms, not every organization on the platform. See
// getNavForRole's unitNav parameter and useNavForRole below for the merge.
type NavEntry = {
  label: string;
  to: string;
  icon: React.ReactNode;
  section: string;
  roles: UserRole[];
  // A single resource (must be one of the fixed platform-level
  // RESOURCES), or (EPIC1 Phase 5 gap-closure) any-of a list of
  // dynamic, per-Business-Unit resource keys — for a static entry whose
  // backend route itself accepts several possible BU-contributed grants
  // (see recipeRoutes.ts/pricingRoutes.ts's own ANY_RECIPE_VIEW/
  // ANY_CATALOG_VIEW), so e.g. a Bar-only tenant with only
  // "bar.drinks.view" granted still sees a shared Combos/Recipes link
  // that a Restaurant-only tenant reaches via "restaurant.menu.view".
  // Untyped as `string[]` (not `Resource[]`) since per-BU resource keys
  // aren't part of the fixed RESOURCES union — same looseness
  // NavContribution.resource already has for BU-contributed entries,
  // just explicit here instead of only true by construction from JSON.
  resource?: Resource | string[];
  // Explicit, deliberate ordering within its section — mirrors
  // NavContribution's `order` (businessUnitContract.ts). Omitted (or
  // equal) falls back to declaration order as a stable tiebreaker.
  order?: number;
};

// Maps a Business Unit's `icon` string (a plain string on the wire, since a
// backend module can't ship JSX) to the real lucide-react component. A
// future unit contributing an icon not listed here needs one line added,
// same as importing any other icon into this file.
const ICON_MAP: Record<string, React.ReactNode> = {
  IdCard: <IdCard className="h-4 w-4" />,
  CalendarCheck: <CalendarCheck className="h-4 w-4" />,
  BedDouble: <BedDouble className="h-4 w-4" />,
  Building2: <Building2 className="h-4 w-4" />,
  Radio: <Radio className="h-4 w-4" />,
  Sparkles: <Sparkles className="h-4 w-4" />,
  UtensilsCrossed: <UtensilsCrossed className="h-4 w-4" />,
  Dumbbell: <Dumbbell className="h-4 w-4" />,
  CalendarRange: <CalendarRange className="h-4 w-4" />,
  Coffee: <Coffee className="h-4 w-4" />,
  LayoutDashboard: <LayoutDashboard className="h-4 w-4" />,
  DoorOpen: <DoorOpen className="h-4 w-4" />,
  Users: <Users className="h-4 w-4" />,
  Boxes: <Boxes className="h-4 w-4" />,
  Settings: <Settings className="h-4 w-4" />,
  CreditCard: <CreditCard className="h-4 w-4" />,
  Wrench: <Wrench className="h-4 w-4" />,
  Tags: <Tags className="h-4 w-4" />,
  ListChecks: <ListChecks className="h-4 w-4" />,
  Martini: <Martini className="h-4 w-4" />,
  Armchair: <Armchair className="h-4 w-4" />,
  Shirt: <Shirt className="h-4 w-4" />,
  Waves: <Waves className="h-4 w-4" />,
  Truck: <Truck className="h-4 w-4" />,
  Route: <Route className="h-4 w-4" />,
  MapPin: <MapPin className="h-4 w-4" />,
  Receipt: <Receipt className="h-4 w-4" />,
  ClipboardList: <ClipboardList className="h-4 w-4" />,
  ChefHat: <ChefHat className="h-4 w-4" />,
  Package: <Package className="h-4 w-4" />,
  ShoppingBag: <ShoppingBag className="h-4 w-4" />,
  BarChart3: <BarChart3 className="h-4 w-4" />,
  ConciergeBell: <ConciergeBell className="h-4 w-4" />,
};

// The order sections appear in the sidebar. Static entries and
// business-unit-contributed entries are merged and grouped by this order
// (see getNavForRole). Every Business Unit's own contributed nav (Restaurant,
// Spa, Accommodation's Front Desk/Reservations/Rooms/OTA Channels, etc.)
// lives in "Business Units" — Accommodation is deliberately not
// special-cased into "Branch"; it's simply one Business Unit among ten.
// "Branch" (internally still the Property model — Phase D2.5's
// customer-facing terminology, not a schema rename) keeps genuinely
// installation-independent platform concepts (Branches) that exist
// regardless of which Business Units are installed.
const SECTION_ORDER = ["Portfolio", "Overview", "Branch", "Business Units", "Operations", "Finance", "Insights", "Management"];

function sectionRank(section: string): number {
  const i = SECTION_ORDER.indexOf(section);
  return i === -1 ? SECTION_ORDER.length : i;
}

const ALL_STAFF: UserRole[] = [
  "OWNER",
  "GM",
  "FRONT_DESK",
  "HOUSEKEEPING",
  "KITCHEN",
  "LAUNDRY",
  "SECURITY",
  "ACCOUNTING",
  "AI_SERVICE",
];

const NAV: NavEntry[] = [
  // Portfolio — cross-property rollups, Owner only.
  { label: "Portfolio", to: "/dashboard/owner", icon: <Gauge className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Portfolio Branches", to: "/dashboard/owner/properties", icon: <Building2 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Revenue", to: "/dashboard/owner/revenue", icon: <BarChart3 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Forecast", to: "/dashboard/owner/forecast", icon: <PiggyBank className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Portfolio Analytics", to: "/dashboard/owner/analytics", icon: <BarChart3 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Owner Staff", to: "/dashboard/owner/staff", icon: <Users className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },

  // Overview — the one cross-cutting landing page, its own section so it
  // doesn't get lost among "Operations"'s per-department pages.
  { label: "Dashboard", to: "/dashboard", icon: <BarChart3 className="h-4 w-4" />, section: "Overview", roles: ["OWNER", "GM", "ACCOUNTING", "AI_SERVICE"], resource: "reports" },

  // Operations — the day-to-day, per-property work. Housekeeping,
  // Concierge, and Guests moved to Accommodation's own contributed nav
  // (accommodation.ts) — all three only mean something for an
  // organization that has guests staying in rooms, the same reasoning
  // that already moved Front Desk/Reservations/Rooms/OTA Channels out of
  // this static array.
  { label: "Guest Requests", to: "/dashboard/guest-requests", icon: <Inbox className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "guest_requests_queue" },
  // EPIC 1 gap-closure — the POS/order-taking screen moved into
  // Restaurant's own contributed nav group (see restaurant.ts's
  // navigation array) so it's entitlement/installation-gated and
  // actually discoverable from inside the Restaurant section, instead of
  // living here as a static platform-level entry with no connection to
  // whether Restaurant is even installed.
  { label: "Security", to: "/dashboard/security", icon: <ShieldAlert className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "SECURITY"], resource: "security" },
  { label: "Maintenance", to: "/dashboard/maintenance", icon: <Wrench className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING", "SECURITY"], resource: "maintenance_report" },
  { label: "Lost & Found", to: "/dashboard/lost-found", icon: <PackageSearch className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING", "SECURITY"], resource: "lost_found_report" },
  { label: "Inventory", to: "/dashboard/inventory", icon: <Boxes className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "ACCOUNTING"], resource: "inventory_report" },
  { label: "Staff", to: "/dashboard/staff", icon: <CalendarClock className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM"], resource: "staff" },
  { label: "Leave", to: "/dashboard/staff-leave", icon: <CalendarOff className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM"], resource: "staff" },

  // Property — setup and inventory, Owner/GM only. Properties itself is
  // platform-level (a physical location, not an Accommodation-specific
  // concept — see backend/src/modules/properties/propertyRoutes.ts), so
  // it lives here in the static nav rather than in Accommodation's own
  // contributed navigation, and is reachable regardless of which
  // Business Units an organization has installed.
  //
  // Facilities-migration Phase 3 — the "Facilities" link (the generic
  // cross-Business-Unit Facility model's admin page) is deliberately
  // removed from here, not just relabeled: every amenity/equipment
  // concept it used to hold now belongs on the relevant Business Unit's
  // own venue/room/area management (Conference venues, Spa treatment
  // rooms, Gym fitness areas, Pool areas, Restaurant dining areas), each
  // already reachable from that unit's own contributed nav group. The
  // Facility/FacilityBooking data and dashboard.facilities.tsx itself are
  // untouched (still directly reachable by URL) — this only stops
  // promoting a now-superseded admin surface in the sidebar.
  { label: "Branches", to: "/dashboard/properties", icon: <Building2 className="h-4 w-4" />, section: "Branch", roles: ["OWNER", "GM"], resource: "properties" },

  // EPIC1 Phase 5 gap-closure — Combo/RecipeIngredient are genuinely
  // shared, polymorphic infrastructure (see pricingRoutes.ts's and
  // recipeRoutes.ts's own comments): a Bar-only or Coffee-Shop-only
  // tenant can already build a combo or link a recipe out of its own
  // items (dashboard.restaurant.combos.tsx / dashboard.restaurant.recipes.tsx
  // were generalized to support all three), but both pages used to only
  // be reachable through Restaurant's own contributed nav group
  // (restaurant.ts), which made them invisible to a tenant with no
  // Restaurant installed at all. Moved here, resource-gated on any of
  // the three catalogs' view permissions, so they're reachable
  // regardless of which of Restaurant/Bar/Coffee Shop is installed.
  { label: "Combos & Packages", to: "/dashboard/restaurant/combos", icon: <Package className="h-4 w-4" />, section: "Branch", roles: ["OWNER", "GM"], resource: ["restaurant.menu.view", "bar.drinks.view", "coffeeShop.menu.view"] },
  { label: "Recipes", to: "/dashboard/restaurant/recipes", icon: <ClipboardList className="h-4 w-4" />, section: "Branch", roles: ["OWNER", "GM"], resource: ["restaurant.recipes.view", "bar.drinks.view", "coffeeShop.menu.view"] },

  // Finance
  { label: "Finance", to: "/dashboard/finance", icon: <Landmark className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "finance" },
  { label: "Master POS", to: "/dashboard/payments", icon: <CreditCard className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "FRONT_DESK", "ACCOUNTING"], resource: "payments" },
  { label: "Suppliers", to: "/dashboard/suppliers", icon: <Truck className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "suppliers" },
  { label: "Accounting", to: "/dashboard/accounting", icon: <Wallet className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
  { label: "Invoices", to: "/dashboard/invoices", icon: <Receipt className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"] },
  { label: "Reports", to: "/dashboard/reports", icon: <ListChecks className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },

  // Insights
  { label: "Analytics", to: "/dashboard/analytics", icon: <BarChart3 className="h-4 w-4" />, section: "Insights", roles: ["OWNER", "GM"] },

  // Management
  { label: "Subscription & Business Units", to: "/dashboard/subscription", icon: <Boxes className="h-4 w-4" />, section: "Management", roles: ["OWNER"] },
  { label: "Automation", to: "/dashboard/automation", icon: <Zap className="h-4 w-4" />, section: "Management", roles: ["OWNER", "GM"], resource: "automation" },
  { label: "Settings", to: "/dashboard/settings", icon: <Settings className="h-4 w-4" />, section: "Management", roles: ["OWNER", "GM"], resource: "settings" },
  { label: "Staff Permissions", to: "/dashboard/permissions", icon: <ShieldAlert className="h-4 w-4" />, section: "Management", roles: ["OWNER"] },
];

// A Business-Unit-contributed item's parent — lets OpsShell collapse an
// entire unit's nav entries under one clickable dropdown header instead of
// listing every entry flat under "Operations." Static NAV entries have no
// group (rendered exactly as before); only unit-contributed entries do.
export type NavGroup = { id: string; label: string; icon: React.ReactNode };
export type RenderedNavItem = { label: string; to: string; icon: React.ReactNode; section: string; group?: NavGroup };

// grantedResources comes from GET /my-permissions — for OWNER and
// AI_SERVICE that's every resource (they're never actually checked
// against the permission table), for everyone else it's whatever the
// Owner has currently configured. An entry with a resource key is shown
// only if that resource is granted; an entry with none falls back to the
// old static role check (Guests, Invoices, Analytics — pages with no
// backend permission of their own yet).
//
// units is every installed+enabled Business Unit (from GET
// /my-business-units) with its own contributed nav still attached — each
// unit's entries are filtered by the exact same resource-then-roles rule
// as the static NAV, then tagged with that unit's id/name/icon as a
// `group` so OpsShell can render them as one collapsible dropdown instead
// of flattening every unit's pages into one long list (Restaurant alone
// contributes 6 entries; a tenant with several units installed would
// otherwise bury "Operations" under dozens of flat links). An organization
// with no Accommodation installed simply never has its entries pass this
// filter, since it has no BusinessUnitInstallation row for "accommodation"
// to have contributed them from in the first place.
type RankedNavItem = RenderedNavItem & { order: number; index: number };

export function getNavForRole(
  role: UserRole,
  grantedResources: ReadonlySet<string> = new Set(),
  units: Pick<BusinessUnitSummary, "id" | "name" | "icon" | "navigation" | "order">[] = [],
): RenderedNavItem[] {
  const staticEntries: RankedNavItem[] = NAV.filter((entry) =>
    entry.resource
      ? Array.isArray(entry.resource)
        ? entry.resource.some((r) => grantedResources.has(r))
        : grantedResources.has(entry.resource)
      : entry.roles.includes(role),
  ).map((entry, index) => ({ label: entry.label, to: entry.to, icon: entry.icon, section: entry.section, order: entry.order ?? 0, index }));

  // Installed units are flattened in their own deliberate order (§ 20 —
  // Accommodation, Restaurant, Bar & Lounge, ...), not registry/install
  // order, so an org that installed Spa before Restaurant still sees
  // Restaurant's group above Spa's in the sidebar.
  const sortedUnits = [...units].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  let declarationIndex = staticEntries.length;
  const unitEntries: RankedNavItem[] = sortedUnits.flatMap((unit) => {
    const group: NavGroup = { id: unit.id, label: unit.name, icon: ICON_MAP[unit.icon] ?? null };
    return unit.navigation
      .filter((entry: NavContribution) => (entry.resource ? grantedResources.has(entry.resource) : entry.roles.includes(role)))
      .map((entry) => ({
        label: entry.label,
        to: entry.to,
        icon: ICON_MAP[entry.icon] ?? null,
        section: entry.section,
        group,
        order: entry.order ?? 0,
        index: declarationIndex++,
      }));
  });

  // Three-way stable sort: section (SECTION_ORDER), then each entry's own
  // explicit `order`, then declaration order as the final tiebreaker —
  // matches businessUnitContract.ts's NavContribution.order contract.
  return [...staticEntries, ...unitEntries]
    .sort((a, b) => sectionRank(a.section) - sectionRank(b.section) || a.order - b.order || a.index - b.index)
    .map(({ label, to, icon, section, group }) => ({ label, to, icon, section, group }));
}

// The hook every page actually uses — fetches the signed-in user's own
// currently-granted resources and installed Business Units once each
// (react-query caches both) and folds them into getNavForRole. Replaces
// the old plain getNavForRole(role) call everywhere: nav visibility is
// live/configurable now, not a hardcoded mapping baked into the frontend
// bundle.
//
// Reads the current Current Property Context (usePropertyContext, set by
// PropertyProvider wrapping /dashboard) so a multi-property org's sidebar
// reflects only what's installed at the property currently selected — "All
// properties" (filterPropertyId undefined) keeps today's tenant-wide-only
// behavior. Requires this hook to only be called from within the /dashboard
// tree, same as every other page already assumes.
export function useNavForRole(role: UserRole) {
  const { filterPropertyId } = usePropertyContext();
  const { data: permissionsData } = useQuery({ queryKey: ["my-permissions"], queryFn: getMyPermissions });
  const { data: businessUnitsData } = useQuery({
    queryKey: ["my-business-units", filterPropertyId ?? "all"],
    queryFn: () => getMyBusinessUnits(filterPropertyId),
  });
  const granted = new Set<string>(permissionsData?.resources ?? []);
  return getNavForRole(role, granted, businessUnitsData ?? []);
}

// Kept for anywhere that genuinely needs "every role that can sign in as
// staff" rather than one specific role's view.
export const ALL_STAFF_ROLES = ALL_STAFF;
