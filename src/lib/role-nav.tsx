import {
  BarChart3,
  BedDouble,
  Boxes,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarRange,
  ChefHat,
  ClipboardList,
  Coffee,
  ConciergeBell,
  CreditCard,
  Dumbbell,
  Gauge,
  IdCard,
  Inbox,
  Landmark,
  ListChecks,
  PackageSearch,
  PiggyBank,
  Radio,
  Receipt,
  Settings,
  ShieldAlert,
  Shirt,
  Sparkles,
  Truck,
  Users,
  UtensilsCrossed,
  Wallet,
  Wrench,
  Zap,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { UserRole } from "@/lib/api/types";
import { getMyPermissions, type Resource } from "@/lib/api/permissions";
import { getMyBusinessUnits, type NavContribution } from "@/lib/api/businessUnits";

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
type NavEntry = { label: string; to: string; icon: React.ReactNode; section: string; roles: UserRole[]; resource?: Resource };

// Maps a Business Unit's `icon` string (a plain string on the wire, since a
// backend module can't ship JSX) to the real lucide-react component. Only
// covers icons Accommodation actually uses today — a future unit
// contributing an icon not listed here needs one line added, same as
// importing any other icon into this file.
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
};

// The order sections appear in the sidebar. Static entries and
// business-unit-contributed entries are merged and grouped by this order
// (see getNavForRole) — a unit contributing to an existing section (e.g.
// Accommodation into "Operations"/"Property") lands its entries after that
// section's static ones, not interleaved at their old exact positions; a
// minor, acceptable reordering within the same visual grouping, not a
// change to which links exist or who can see them.
const SECTION_ORDER = ["Portfolio", "Operations", "Property", "Finance", "Insights", "Setup"];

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
  { label: "Portfolio Properties", to: "/dashboard/owner/properties", icon: <Building2 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Revenue", to: "/dashboard/owner/revenue", icon: <BarChart3 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Forecast", to: "/dashboard/owner/forecast", icon: <PiggyBank className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Portfolio Analytics", to: "/dashboard/owner/analytics", icon: <BarChart3 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Owner Staff", to: "/dashboard/owner/staff", icon: <Users className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },

  // Operations — the day-to-day, per-property work.
  { label: "Dashboard", to: "/dashboard", icon: <BarChart3 className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "ACCOUNTING", "AI_SERVICE"], resource: "reports" },
  { label: "Guest Requests", to: "/dashboard/guest-requests", icon: <Inbox className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "guest_requests_queue" },
  { label: "Housekeeping", to: "/dashboard/housekeeping", icon: <ClipboardList className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "HOUSEKEEPING"], resource: "housekeeping" },
  { label: "Kitchen", to: "/dashboard/kitchen", icon: <ChefHat className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "KITCHEN", "FRONT_DESK"], resource: "kitchen_orders" },
  { label: "Laundry", to: "/dashboard/laundry", icon: <Shirt className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "LAUNDRY", "FRONT_DESK"], resource: "laundry_request" },
  { label: "Security", to: "/dashboard/security", icon: <ShieldAlert className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "SECURITY"], resource: "security" },
  { label: "Maintenance", to: "/dashboard/maintenance", icon: <Wrench className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING", "SECURITY"], resource: "maintenance_report" },
  { label: "Lost & Found", to: "/dashboard/lost-found", icon: <PackageSearch className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING", "SECURITY"], resource: "lost_found_report" },
  { label: "Inventory", to: "/dashboard/inventory", icon: <Boxes className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "ACCOUNTING"], resource: "inventory_report" },
  { label: "Concierge", to: "/dashboard/concierge", icon: <ConciergeBell className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"], resource: "concierge" },
  { label: "Guests", to: "/dashboard/guests", icon: <Users className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"] },
  { label: "Staff", to: "/dashboard/staff", icon: <CalendarClock className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM"], resource: "staff" },

  // Property — setup and inventory, Owner/GM only.
  { label: "Facilities", to: "/dashboard/facilities", icon: <CalendarRange className="h-4 w-4" />, section: "Property", roles: ["OWNER", "GM"], resource: "facilities_manage" },

  // Finance
  { label: "Finance", to: "/dashboard/finance", icon: <Landmark className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "finance" },
  { label: "Payments", to: "/dashboard/payments", icon: <CreditCard className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "FRONT_DESK", "ACCOUNTING"], resource: "payments" },
  { label: "Suppliers", to: "/dashboard/suppliers", icon: <Truck className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "suppliers" },
  { label: "Accounting", to: "/dashboard/accounting", icon: <Wallet className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "accounting" },
  { label: "Invoices", to: "/dashboard/invoices", icon: <Receipt className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"] },
  { label: "Reports", to: "/dashboard/reports", icon: <ListChecks className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"], resource: "reports" },

  // Insights
  { label: "Analytics", to: "/dashboard/analytics", icon: <BarChart3 className="h-4 w-4" />, section: "Insights", roles: ["OWNER", "GM"] },

  // Setup
  { label: "Automation", to: "/dashboard/automation", icon: <Zap className="h-4 w-4" />, section: "Setup", roles: ["OWNER", "GM"], resource: "automation" },
  { label: "Settings", to: "/dashboard/settings", icon: <Settings className="h-4 w-4" />, section: "Setup", roles: ["OWNER", "GM"], resource: "settings" },
  { label: "Staff Permissions", to: "/dashboard/permissions", icon: <ShieldAlert className="h-4 w-4" />, section: "Setup", roles: ["OWNER"] },
];

// grantedResources comes from GET /my-permissions — for OWNER and
// AI_SERVICE that's every resource (they're never actually checked
// against the permission table), for everyone else it's whatever the
// Owner has currently configured. An entry with a resource key is shown
// only if that resource is granted; an entry with none falls back to the
// old static role check (Guests, Invoices, Analytics — pages with no
// backend permission of their own yet).
//
// unitNav is every installed+enabled Business Unit's own contributed nav
// (from GET /my-business-units) — filtered by the exact same
// resource-then-roles rule as the static NAV, then merged in and grouped
// by section alongside it. An organization with no Accommodation
// installed simply never has its entries pass this filter, since it has
// no BusinessUnitInstallation row for "accommodation" to have contributed
// them from in the first place.
export function getNavForRole(role: UserRole, grantedResources: ReadonlySet<string> = new Set(), unitNav: NavContribution[] = []) {
  const staticEntries = NAV.filter((entry) => (entry.resource ? grantedResources.has(entry.resource) : entry.roles.includes(role))).map(
    ({ label, to, icon, section }) => ({ label, to, icon, section }),
  );

  const unitEntries = unitNav
    .filter((entry) => (entry.resource ? grantedResources.has(entry.resource) : entry.roles.includes(role)))
    .map(({ label, to, icon, section }) => ({ label, to, icon: ICON_MAP[icon] ?? null, section }));

  return [...staticEntries, ...unitEntries].sort((a, b) => sectionRank(a.section) - sectionRank(b.section));
}

// The hook every page actually uses — fetches the signed-in user's own
// currently-granted resources and installed Business Units once each
// (react-query caches both) and folds them into getNavForRole. Replaces
// the old plain getNavForRole(role) call everywhere: nav visibility is
// live/configurable now, not a hardcoded mapping baked into the frontend
// bundle.
export function useNavForRole(role: UserRole) {
  const { data: permissionsData } = useQuery({ queryKey: ["my-permissions"], queryFn: getMyPermissions });
  const { data: businessUnitsData } = useQuery({ queryKey: ["my-business-units"], queryFn: getMyBusinessUnits });
  const granted = new Set<string>(permissionsData?.resources ?? []);
  const unitNav = (businessUnitsData ?? []).flatMap((unit) => unit.navigation);
  return getNavForRole(role, granted, unitNav);
}

// Kept for anywhere that genuinely needs "every role that can sign in as
// staff" rather than one specific role's view.
export const ALL_STAFF_ROLES = ALL_STAFF;
