import {
  Armchair,
  BarChart3,
  BadgeDollarSign,
  BedDouble,
  ClipboardCheck,
  Bell,
  Banknote,
  Boxes,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarOff,
  CalendarRange,
  ChefHat,
  LayoutGrid,
  ClipboardList,
  Coffee,
  ConciergeBell,
  CreditCard,
  DoorOpen,
  Dumbbell,
  FileSpreadsheet,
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
  ScrollText,
  Zap,
} from "lucide-react";
import type { Resource } from "@/lib/api/permissions";
import type { BusinessUnitSummary, NavContribution } from "@/lib/api/businessUnits";
import { useAccessContext, useActiveBusinessUnits, useCapabilities } from "@/hooks/use-capabilities";
import { useRouterState } from "@tanstack/react-router";
import { isNavEntryVisible } from "@/lib/capabilities/nav";
import { hasDerived, type CapabilitySnapshot } from "@/lib/capabilities/model";
import type { AccessContext } from "@/lib/capabilities/route-registry";
import { arrangeBranchNav, isBranchMenuItem } from "@/lib/branch-nav";

// Single source of truth for every dashboard's sidebar.
//
// WP-8A2 — visibility is capability-based (lib/capabilities/nav.ts): an
// entry appears only when the route it links to is one the signed-in user
// can open right now (the central route registry's decision: effective
// permissions + business units active at the current branch), and, where
// the entry carries its own nav-level `resource`, that key is effective
// too. Role names no longer decide anything here — the `roles` arrays the
// old static entries carried are gone, and the ones Business Units still
// ship with their contributed nav are ignored. A custom role therefore
// sees exactly the links its grants support.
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
  Inbox: <Inbox className="h-4 w-4" />,
  PackageSearch: <PackageSearch className="h-4 w-4" />,
  PiggyBank: <PiggyBank className="h-4 w-4" />,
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

export const NAV: NavEntry[] = [
  // Portfolio — cross-property rollups, Owner only.
  { label: "Portfolio", to: "/dashboard/owner", icon: <Gauge className="h-4 w-4" />, section: "Portfolio" },
  // Labelled for what it is used for: switching into one branch's day-to-day operations.
  { label: "Enter a Branch", to: "/dashboard/owner/properties", icon: <Building2 className="h-4 w-4" />, section: "Portfolio" },
  { label: "Revenue", to: "/dashboard/owner/revenue", icon: <BarChart3 className="h-4 w-4" />, section: "Portfolio" },
  // P1-A (DEF-12) — "Forecast" is removed from navigation: the page is a static "Not built yet" placeholder with no data. The route stays registered (direct URL shows the placeholder honestly) until a real forecast exists (Phase 9).
  // The single Staff & Permissions workspace (staff, logins, roles, permission grid).
  { label: "Staff & Permissions", to: "/dashboard/owner/staff", icon: <Users className="h-4 w-4" />, section: "Portfolio" },
  // Phase 8 (2026-08-31) — mirrors Revenue/Staff's own pattern: a
  // read-only, cross-branch rollup an Owner reaches from Portfolio, not
  // a per-branch operational page (that's dashboard.inventory.tsx,
  // reached per-property under Operations below).
  { label: "Portfolio Inventory", to: "/dashboard/owner/inventory", icon: <Boxes className="h-4 w-4" />, section: "Portfolio" },
  { label: "Accommodation Portfolio", to: "/dashboard/owner/accommodation", icon: <BedDouble className="h-4 w-4" />, section: "Portfolio" },

  // AC-S3 — Help & Getting Started: short lessons, never a prerequisite. Shown only when the registry allows
  // /dashboard/help (any signed-in member of an Accommodation branch).
  { label: "Help & Getting Started", to: "/dashboard/help", icon: <ListChecks className="h-4 w-4" />, section: "Overview" },

  // P1-B — the branch management overview (every active unit). Shown only
  // when the registry allows /dashboard/manage (reports + staff).
  { label: "Management Overview", to: "/dashboard/manage", icon: <Gauge className="h-4 w-4" />, section: "Overview" },

  // Operations — the day-to-day, per-property work. Housekeeping,
  // Concierge, and Guests moved to Accommodation's own contributed nav
  // (accommodation.ts) — all three only mean something for an
  // organization that has guests staying in rooms, the same reasoning
  // that already moved Front Desk/Reservations/Rooms/OTA Channels out of
  // this static array. Dashboard/Portfolio Analytics/Analytics/Guest
  // Requests/Maintenance/Lost & Found moved there too (user feedback,
  // 2026-08-30) — same reasoning applied to entries that were missed the
  // first time: occupancy/ADR/RevPAR/booking-source metrics and guest-
  // room-adjacent request queues are just as meaningless for a
  // Spa-only/Restaurant-only organization with no Accommodation
  // installed as Front Desk or Housekeeping already were.
  // EPIC 1 gap-closure — the POS/order-taking screen moved into
  // Restaurant's own contributed nav group (see restaurant.ts's
  // navigation array) so it's entitlement/installation-gated and
  // actually discoverable from inside the Restaurant section, instead of
  // living here as a static platform-level entry with no connection to
  // whether Restaurant is even installed.
  { label: "Security", to: "/dashboard/security", icon: <ShieldAlert className="h-4 w-4" />, section: "Operations", resource: "security" },
  { label: "Inventory", to: "/dashboard/inventory", icon: <Boxes className="h-4 w-4" />, section: "Operations", resource: "inventory_report" },
  { label: "Staff", to: "/dashboard/staff", icon: <CalendarClock className="h-4 w-4" />, section: "Operations", resource: "staff" },
  { label: "Leave", to: "/dashboard/staff-leave", icon: <CalendarOff className="h-4 w-4" />, section: "Operations", resource: "staff" },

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
  // P1-C — property-oriented overview of the current branch.
  { label: "Property Overview", to: "/dashboard/property", icon: <MapPin className="h-4 w-4" />, section: "Branch" },
  { label: "Branches", to: "/dashboard/properties", icon: <Building2 className="h-4 w-4" />, section: "Branch", resource: "properties" },
  { label: "Prices", to: "/dashboard/accommodation/rates", icon: <BadgeDollarSign className="h-4 w-4" />, section: "Branch" },

  // Phase 3 - task-first workspaces. Each appears only where the person's effective access at THIS branch opens the page.
  { label: "Cashier", to: "/dashboard/cashier", icon: <Banknote className="h-4 w-4" />, section: "My work" },
  { label: "Approvals", to: "/dashboard/approvals", icon: <ClipboardCheck className="h-4 w-4" />, section: "My work" },
  { label: "My Rooms", to: "/dashboard/my-rooms", icon: <BedDouble className="h-4 w-4" />, section: "My work" },
  { label: "My Jobs", to: "/dashboard/my-jobs", icon: <Wrench className="h-4 w-4" />, section: "My work" },
  // Phase 4 - Restaurant task workspaces.
  { label: "Order Pad", to: "/dashboard/order-pad", icon: <ClipboardCheck className="h-4 w-4" />, section: "My work" },
  { label: "Kitchen Display", to: "/dashboard/kds", icon: <ChefHat className="h-4 w-4" />, section: "My work" },
  { label: "Tables & Floor", to: "/dashboard/floor", icon: <LayoutGrid className="h-4 w-4" />, section: "My work" },
  { label: "Restaurant Bills", to: "/dashboard/bills", icon: <Banknote className="h-4 w-4" />, section: "My work" },
  { label: "Restaurant Operations", to: "/dashboard/restaurant-ops", icon: <Gauge className="h-4 w-4" />, section: "My work" },
  // Phase 5 - Bar task workspaces.
  { label: "Bar Order Pad", to: "/dashboard/bar-pad", icon: <ClipboardCheck className="h-4 w-4" />, section: "My work" },
  { label: "Bartender Queue", to: "/dashboard/bar-display", icon: <ChefHat className="h-4 w-4" />, section: "My work" },
  { label: "Bar Bills", to: "/dashboard/bar-bills", icon: <Banknote className="h-4 w-4" />, section: "My work" },
  { label: "Bar Operations", to: "/dashboard/bar-ops", icon: <Gauge className="h-4 w-4" />, section: "My work" },
  { label: "Operating day", to: "/dashboard/operating-day", icon: <CalendarClock className="h-4 w-4" />, section: "My work" },
  { label: "My notifications", to: "/dashboard/notifications", icon: <Bell className="h-4 w-4" />, section: "My work" },

  // Finance
  { label: "Finance", to: "/dashboard/finance", icon: <Landmark className="h-4 w-4" />, section: "Finance", resource: "finance" },
  { label: "Master POS", to: "/dashboard/payments", icon: <CreditCard className="h-4 w-4" />, section: "Finance", resource: "payments" },
  { label: "Suppliers", to: "/dashboard/suppliers", icon: <Truck className="h-4 w-4" />, section: "Finance", resource: "suppliers" },
  { label: "Accounting", to: "/dashboard/accounting", icon: <Wallet className="h-4 w-4" />, section: "Finance", resource: "accounting" },
  { label: "Invoices", to: "/dashboard/invoices", icon: <Receipt className="h-4 w-4" />, section: "Finance" },
  { label: "Reports", to: "/dashboard/reports", icon: <ListChecks className="h-4 w-4" />, section: "Finance", resource: "reports" },

  // Management
  { label: "Subscription & Business Units", to: "/dashboard/subscription", icon: <Boxes className="h-4 w-4" />, section: "Management" },
  { label: "Automation", to: "/dashboard/automation", icon: <Zap className="h-4 w-4" />, section: "Management", resource: "automation" },
  { label: "Settings", to: "/dashboard/settings", icon: <Settings className="h-4 w-4" />, section: "Management", resource: "settings" },
  // Forwards to the Roles tab of Staff & Permissions (organization-wide).
  { label: "Staff & Permissions", to: "/dashboard/permissions", icon: <ShieldAlert className="h-4 w-4" />, section: "Management" },
  // WP-8B — read-only audit log; shown only to holders of `audit.view`.
  { label: "Audit Log", to: "/dashboard/audit", icon: <ScrollText className="h-4 w-4" />, section: "Management", resource: "audit.view" },
  // Import-I — Excel template download + upload validation/preview (no
  // records are created). Visibility follows the destination permission of
  // the only workbook available today (Accommodation -> "properties"); the
  // page itself asks the server which workbooks this user can actually use.
  {
    label: "Data Import",
    to: "/dashboard/data-import",
    icon: <FileSpreadsheet className="h-4 w-4" />,
    section: "Management",
    resource: "properties",
  },
];

// A Business-Unit-contributed item's parent — lets OpsShell collapse an
// entire unit's nav entries under one clickable dropdown header instead of
// listing every entry flat under "Operations." Static NAV entries have no
// group (rendered exactly as before); only unit-contributed entries do.
export type NavGroup = { id: string; label: string; icon: React.ReactNode };
export type RenderedNavItem = { label: string; to: string; icon: React.ReactNode; section: string; group?: NavGroup; secondary?: boolean };

// units is every installed+enabled Business Unit for the current property
// context (from GET /my-business-units) with its own contributed nav still
// attached — each unit's entries pass the same capability filter as the
// static NAV, then are tagged with that unit's id/name/icon as a `group`
// so OpsShell can render them as one collapsible dropdown instead of
// flattening every unit's pages into one long list. An organization with
// no Accommodation installed simply never has its entries listed, since it
// has no BusinessUnitInstallation row for "accommodation" to contribute
// them in the first place.
type RankedNavItem = RenderedNavItem & { order: number; index: number };

export function getNav(
  snapshot: CapabilitySnapshot,
  context: AccessContext,
  units: Pick<BusinessUnitSummary, "id" | "name" | "icon" | "navigation" | "order">[] = [],
): RenderedNavItem[] {
  const staticEntries: RankedNavItem[] = NAV.filter((entry) => isNavEntryVisible(entry, snapshot, context)).map((entry, index) => ({
    label: entry.label,
    to: entry.to,
    icon: entry.icon,
    section: entry.section,
    order: entry.order ?? 0,
    index,
  }));

  // Installed units are flattened in their own deliberate order (§ 20 —
  // Accommodation, Restaurant, Bar & Lounge, ...), not registry/install
  // order, so an org that installed Spa before Restaurant still sees
  // Restaurant's group above Spa's in the sidebar.
  const sortedUnits = [...units].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  let declarationIndex = staticEntries.length;
  const unitEntries: RankedNavItem[] = sortedUnits.flatMap((unit) => {
    const group: NavGroup = { id: unit.id, label: unit.name, icon: ICON_MAP[unit.icon] ?? null };
    return unit.navigation
      .filter((entry: NavContribution) => isNavEntryVisible({ to: entry.to, resource: entry.resource }, snapshot, context))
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

// The hook every dashboard page uses for its sidebar. Reads the signed-in
// user's capability snapshot (hooks/use-capabilities.ts) and the Business
// Units active at the CURRENT property context, so a multi-property org's
// sidebar reflects only what is installed at the branch currently
// selected. Takes no role: what the user may see is not a function of a
// role label. Must be called inside the /dashboard tree.
export function useNavForRole(): RenderedNavItem[] {
  const snapshot = useCapabilities();
  const context = useAccessContext();
  const { units } = useActiveBusinessUnits();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const items = getNav(snapshot, context, units ?? []);

  // Portfolio is a governance workspace. Business Unit and branch-operation
  // navigation must never leak into it, even if a branch was selected before
  // the Owner returned here. Conversely, once an Owner enters a branch, the
  // Portfolio section is replaced by the persistent Return to Portfolio
  // control in PropertySwitcher.
  const isPortfolioMode =
    pathname.startsWith("/dashboard/owner") ||
    (hasDerived(snapshot, "platform.portfolio") && !context.propertySelected);
  if (isPortfolioMode) {
    const portfolioPaths = new Set([
      "/dashboard/owner",
      "/dashboard/owner/properties",
      "/dashboard/owner/revenue",
      "/dashboard/owner/staff",
      "/dashboard/owner/inventory",
      "/dashboard/owner/accommodation",
      // Cross-property analytics is a portfolio page; opening it resets the property context to "all", so it
      // belongs here and not in a branch's menu.
      "/dashboard/owner/analytics",
      "/dashboard/help",
      "/dashboard/subscription",
      // "/dashboard/permissions" is not listed: in the portfolio it is the
      // Roles tab of Staff & Permissions, already in the Portfolio section.
      "/dashboard/settings",
    ]);
    const portfolioLabels: Record<string, string> = {
      "/dashboard/subscription": "Subscription & Billing",
      "/dashboard/settings": "Organization Settings",
    };
    return items
      .filter((item) => portfolioPaths.has(item.to))
      .map((item) => ({
        ...item,
        label: portfolioLabels[item.to] ?? item.label,
        section: item.to.startsWith("/dashboard/owner") || item.to === "/dashboard/help" ? "Portfolio" : "Organization",
      }));
  }

  // UX-4 — inside an Accommodation branch the menu is the daily destinations plus "More"; a business with no
  // Accommodation installed keeps the grouped menu of its own units.
  const branchItems = items.filter(isBranchMenuItem);
  const hasAccommodation = (units ?? []).some((u) => u.id === "accommodation");
  return hasAccommodation ? arrangeBranchNav(branchItems) : branchItems;
}
