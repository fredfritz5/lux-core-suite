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
  ConciergeBell,
  CreditCard,
  Gauge,
  Globe,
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
  Truck,
  Users,
  Wallet,
  Wrench,
  Zap,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import type { UserRole } from "@/lib/api/types";
import { getMyPermissions, type Resource } from "@/lib/api/permissions";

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
// permission of their own yet (Rooms, Guests, Invoices, Analytics — those
// stay purely role-gated, matching what they've always been). getNavForRole
// checks resource first when present, falling back to roles otherwise.
type NavEntry = {
  label: string;
  to: string;
  icon: React.ReactNode;
  section: string;
  roles: UserRole[];
  resource?: Resource;
};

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
  {
    label: "Portfolio",
    to: "/dashboard/owner",
    icon: <Gauge className="h-4 w-4" />,
    section: "Portfolio",
    roles: ["OWNER"],
  },
  {
    label: "Portfolio Properties",
    to: "/dashboard/owner/properties",
    icon: <Building2 className="h-4 w-4" />,
    section: "Portfolio",
    roles: ["OWNER"],
  },
  {
    label: "Revenue",
    to: "/dashboard/owner/revenue",
    icon: <BarChart3 className="h-4 w-4" />,
    section: "Portfolio",
    roles: ["OWNER"],
  },
  {
    label: "Forecast",
    to: "/dashboard/owner/forecast",
    icon: <PiggyBank className="h-4 w-4" />,
    section: "Portfolio",
    roles: ["OWNER"],
  },
  {
    label: "Portfolio Analytics",
    to: "/dashboard/owner/analytics",
    icon: <BarChart3 className="h-4 w-4" />,
    section: "Portfolio",
    roles: ["OWNER"],
  },
  {
    label: "Owner Staff",
    to: "/dashboard/owner/staff",
    icon: <Users className="h-4 w-4" />,
    section: "Portfolio",
    roles: ["OWNER"],
  },

  // Operations — the day-to-day, per-property work.
  {
    label: "Dashboard",
    to: "/dashboard",
    icon: <BarChart3 className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "ACCOUNTING", "AI_SERVICE"],
    resource: "reports",
  },
  {
    label: "Front Desk",
    to: "/dashboard/frontdesk",
    icon: <IdCard className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK"],
    resource: "reservations",
  },
  {
    label: "Reservations",
    to: "/dashboard/reservations",
    icon: <CalendarCheck className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK"],
    resource: "reservations",
  },
  {
    label: "Guest Requests",
    to: "/dashboard/guest-requests",
    icon: <Inbox className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK"],
    resource: "guest_requests_queue",
  },
  {
    label: "Rooms",
    to: "/dashboard/rooms",
    icon: <BedDouble className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING"],
  },
  {
    label: "Housekeeping",
    to: "/dashboard/housekeeping",
    icon: <ClipboardList className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "HOUSEKEEPING"],
    resource: "housekeeping",
  },
  {
    label: "Kitchen",
    to: "/dashboard/kitchen",
    icon: <ChefHat className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "KITCHEN", "FRONT_DESK"],
    resource: "kitchen_orders",
  },
  {
    label: "Laundry",
    to: "/dashboard/laundry",
    icon: <Shirt className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "LAUNDRY", "FRONT_DESK"],
    resource: "laundry_request",
  },
  {
    label: "Security",
    to: "/dashboard/security",
    icon: <ShieldAlert className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "SECURITY"],
    resource: "security",
  },
  {
    label: "Maintenance",
    to: "/dashboard/maintenance",
    icon: <Wrench className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING", "SECURITY"],
    resource: "maintenance_report",
  },
  {
    label: "Lost & Found",
    to: "/dashboard/lost-found",
    icon: <PackageSearch className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING", "SECURITY"],
    resource: "lost_found_report",
  },
  {
    label: "Inventory",
    to: "/dashboard/inventory",
    icon: <Boxes className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "ACCOUNTING"],
    resource: "inventory_report",
  },
  {
    label: "Concierge",
    to: "/dashboard/concierge",
    icon: <ConciergeBell className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK"],
    resource: "concierge",
  },
  {
    label: "Guests",
    to: "/dashboard/guests",
    icon: <Users className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK"],
  },
  {
    label: "Staff",
    to: "/dashboard/staff",
    icon: <CalendarClock className="h-4 w-4" />,
    section: "Operations",
    roles: ["OWNER", "GM"],
    resource: "staff",
  },

  // Property — setup and inventory, Owner/GM only.
  {
    label: "Properties",
    to: "/dashboard/properties",
    icon: <Building2 className="h-4 w-4" />,
    section: "Property",
    roles: ["OWNER", "GM"],
    resource: "properties",
  },
  {
    label: "Facilities",
    to: "/dashboard/facilities",
    icon: <CalendarRange className="h-4 w-4" />,
    section: "Property",
    roles: ["OWNER", "GM"],
    resource: "facilities_manage",
  },
  {
    label: "OTA Channels",
    to: "/dashboard/channels",
    icon: <Radio className="h-4 w-4" />,
    section: "Property",
    roles: ["OWNER", "GM"],
    resource: "channels",
  },

  // Finance
  {
    label: "Finance",
    to: "/dashboard/finance",
    icon: <Landmark className="h-4 w-4" />,
    section: "Finance",
    roles: ["OWNER", "GM", "ACCOUNTING"],
    resource: "finance",
  },
  {
    label: "Payments",
    to: "/dashboard/payments",
    icon: <CreditCard className="h-4 w-4" />,
    section: "Finance",
    roles: ["OWNER", "GM", "FRONT_DESK", "ACCOUNTING"],
    resource: "payments",
  },
  {
    label: "Suppliers",
    to: "/dashboard/suppliers",
    icon: <Truck className="h-4 w-4" />,
    section: "Finance",
    roles: ["OWNER", "GM", "ACCOUNTING"],
    resource: "suppliers",
  },
  {
    label: "Accounting",
    to: "/dashboard/accounting",
    icon: <Wallet className="h-4 w-4" />,
    section: "Finance",
    roles: ["OWNER", "GM", "ACCOUNTING"],
    resource: "accounting",
  },
  {
    label: "Invoices",
    to: "/dashboard/invoices",
    icon: <Receipt className="h-4 w-4" />,
    section: "Finance",
    roles: ["OWNER", "GM", "ACCOUNTING"],
  },
  {
    label: "Reports",
    to: "/dashboard/reports",
    icon: <ListChecks className="h-4 w-4" />,
    section: "Finance",
    roles: ["OWNER", "GM", "ACCOUNTING"],
    resource: "reports",
  },

  // Insights
  {
    label: "Analytics",
    to: "/dashboard/analytics",
    icon: <BarChart3 className="h-4 w-4" />,
    section: "Insights",
    roles: ["OWNER", "GM"],
  },

  // Setup
  {
    label: "Website Content",
    to: "/dashboard/website",
    icon: <Globe className="h-4 w-4" />,
    section: "Setup",
    roles: ["OWNER", "GM"],
    resource: "settings",
  },
  {
    label: "Automation",
    to: "/dashboard/automation",
    icon: <Zap className="h-4 w-4" />,
    section: "Setup",
    roles: ["OWNER", "GM"],
    resource: "automation",
  },
  {
    label: "Settings",
    to: "/dashboard/settings",
    icon: <Settings className="h-4 w-4" />,
    section: "Setup",
    roles: ["OWNER", "GM"],
    resource: "settings",
  },
  {
    label: "Staff Permissions",
    to: "/dashboard/permissions",
    icon: <ShieldAlert className="h-4 w-4" />,
    section: "Setup",
    roles: ["OWNER"],
  },
];

// grantedResources comes from GET /my-permissions — for OWNER and
// AI_SERVICE that's every resource (they're never actually checked
// against the permission table), for everyone else it's whatever the
// Owner has currently configured. An entry with a resource key is shown
// only if that resource is granted; an entry with none falls back to the
// old static role check (Rooms, Guests, Invoices, Analytics — pages with
// no backend permission of their own yet).
export function getNavForRole(role: UserRole, grantedResources: ReadonlySet<string> = new Set()) {
  return NAV.filter((entry) =>
    entry.resource ? grantedResources.has(entry.resource) : entry.roles.includes(role),
  ).map(({ label, to, icon, section }) => ({ label, to, icon, section }));
}

// The hook every page actually uses — fetches the signed-in user's own
// currently-granted resources once (react-query caches it) and folds
// them into getNavForRole. Replaces the old plain getNavForRole(role)
// call everywhere: nav visibility is live/configurable now, not a
// hardcoded mapping baked into the frontend bundle.
export function useNavForRole(role?: UserRole) {
  const { data } = useQuery({
    queryKey: ["my-permissions"],
    queryFn: getMyPermissions,
    enabled: Boolean(role),
  });
  const granted = new Set<string>(data?.resources ?? []);
  return role ? getNavForRole(role, granted) : [];
}

// Kept for anywhere that genuinely needs "every role that can sign in as
// staff" rather than one specific role's view.
export const ALL_STAFF_ROLES = ALL_STAFF;
