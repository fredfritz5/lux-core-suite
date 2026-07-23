import {
  BarChart3,
  BedDouble,
  Building2,
  CalendarCheck,
  CalendarRange,
  ChefHat,
  ClipboardList,
  CreditCard,
  FileText,
  Gauge,
  IdCard,
  ListChecks,
  PiggyBank,
  Radio,
  Receipt,
  Settings,
  ShieldAlert,
  Shirt,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import type { UserRole } from "@/lib/api/types";

// Single source of truth for every role-shell's sidebar. Previously each
// dashboard (admin.*.tsx, owner.*.tsx, admin.frontdesk.tsx, etc.) hardcoded
// its own tiny nav array, so a role authorized on ten pages only ever saw
// links to whichever one page it happened to be standing on — the sidebar
// never reflected everything that role could actually reach. Every entry
// here lists exactly the roles useRequireAuth() already allows on that
// route; getNavForRole() filters and groups by section so a role only ever
// sees links it's genuinely authorized to follow (a link the backend would
// reject just bounces the user back to /staff, which reads as "broken").
type NavEntry = { label: string; to: string; icon: React.ReactNode; section: string; roles: UserRole[] };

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
  { label: "Portfolio", to: "/owner", icon: <Gauge className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Portfolio Properties", to: "/owner/properties", icon: <Building2 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Revenue", to: "/owner/revenue", icon: <BarChart3 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Forecast", to: "/owner/forecast", icon: <PiggyBank className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Portfolio Analytics", to: "/owner/analytics", icon: <BarChart3 className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },
  { label: "Owner Staff", to: "/owner/staff", icon: <Users className="h-4 w-4" />, section: "Portfolio", roles: ["OWNER"] },

  // Operations — the day-to-day, per-property work.
  { label: "Dashboard", to: "/admin", icon: <BarChart3 className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "ACCOUNTING", "AI_SERVICE"] },
  { label: "Front Desk", to: "/admin/frontdesk", icon: <IdCard className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"] },
  { label: "Reservations", to: "/admin/reservations", icon: <CalendarCheck className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"] },
  { label: "Rooms", to: "/admin/rooms", icon: <BedDouble className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK", "HOUSEKEEPING"] },
  { label: "Housekeeping", to: "/admin/housekeeping", icon: <ClipboardList className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "HOUSEKEEPING"] },
  { label: "Kitchen", to: "/admin/kitchen", icon: <ChefHat className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "KITCHEN", "FRONT_DESK"] },
  { label: "Laundry", to: "/admin/laundry", icon: <Shirt className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "LAUNDRY", "FRONT_DESK"] },
  { label: "Security", to: "/admin/security", icon: <ShieldAlert className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "SECURITY"] },
  { label: "Guests", to: "/admin/guests", icon: <Users className="h-4 w-4" />, section: "Operations", roles: ["OWNER", "GM", "FRONT_DESK"] },

  // Property — setup and inventory, Owner/GM only.
  { label: "Properties", to: "/admin/properties", icon: <Building2 className="h-4 w-4" />, section: "Property", roles: ["OWNER", "GM"] },
  { label: "Facilities", to: "/admin/facilities", icon: <CalendarRange className="h-4 w-4" />, section: "Property", roles: ["OWNER", "GM"] },
  { label: "OTA Channels", to: "/admin/channels", icon: <Radio className="h-4 w-4" />, section: "Property", roles: ["OWNER", "GM"] },
  { label: "Content", to: "/admin/content", icon: <FileText className="h-4 w-4" />, section: "Property", roles: ["OWNER", "GM"] },

  // Finance
  { label: "Payments", to: "/admin/payments", icon: <CreditCard className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "FRONT_DESK", "ACCOUNTING"] },
  { label: "Suppliers", to: "/admin/suppliers", icon: <Truck className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"] },
  { label: "Accounting", to: "/admin/accounting", icon: <Wallet className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"] },
  { label: "Invoices", to: "/admin/invoices", icon: <Receipt className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"] },
  { label: "Reports", to: "/admin/reports", icon: <ListChecks className="h-4 w-4" />, section: "Finance", roles: ["OWNER", "GM", "ACCOUNTING"] },

  // Insights
  { label: "Analytics", to: "/admin/analytics", icon: <BarChart3 className="h-4 w-4" />, section: "Insights", roles: ["OWNER", "GM"] },

  // Setup
  { label: "Settings", to: "/admin/settings", icon: <Settings className="h-4 w-4" />, section: "Setup", roles: ["OWNER", "GM"] },
];

export function getNavForRole(role: UserRole) {
  return NAV.filter((entry) => entry.roles.includes(role)).map(({ label, to, icon, section }) => ({ label, to, icon, section }));
}

// Kept for anywhere that genuinely needs "every role that can sign in as
// staff" rather than one specific role's view.
export const ALL_STAFF_ROLES = ALL_STAFF;
