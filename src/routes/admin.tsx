import { createFileRoute, Outlet, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Bed,
  Building2,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  Compass,
  CreditCard,
  ExternalLink,
  Gauge,
  Link2,
  LineChart,
  ListChecks,
  Loader2,
  LogOut,
  Settings2,
  ShieldCheck,
  Shirt,
  Sparkles,
  Truck,
  UserCircle2,
  Users,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";
import { AppShell, type NavItem } from "@/components/hospitality/app-shell";
import { NotificationBell } from "@/components/hospitality/notification-bell";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLogout, useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider } from "@/hooks/use-property-context";
import { PropertySwitcher } from "@/components/hospitality/property-switcher";
import { getMyTenant, listProperties } from "@/lib/api/tenants";
import { roleLabel } from "@/lib/format";
import { getFrontDeskUrl } from "@/lib/site-urls";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Operations — Hospitality Core" },
      { name: "description", content: "Hotel operations command center." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminLayout,
});

const nav: NavItem[] = [
  { to: "/admin", label: "Dashboard", icon: Gauge, section: "Operations" },
  // Property lives right under Dashboard, ahead of Reservations/Rooms —
  // it's the actual first step (property → room types → rooms) everything
  // else depends on, not an afterthought under "Setup".
  { to: "/admin/property", label: "Property", icon: Building2, section: "Operations" },
  { to: "/admin/reservations", label: "Reservations", icon: CalendarDays, section: "Operations" },
  { to: "/admin/rooms", label: "Rooms", icon: Bed, section: "Operations" },
  { to: "/admin/housekeeping", label: "Housekeeping", icon: Sparkles, section: "Operations" },
  { to: "/admin/frontdesk", label: "Front Desk", icon: UserCircle2, section: "Operations" },
  { to: "/admin/guests", label: "Guests", icon: Users, section: "Operations" },
  {
    to: "/admin/facilities",
    label: "Facilities",
    icon: CalendarRange,
    section: "Operations",
    roles: ["OWNER", "GM", "FRONT_DESK"],
  },
  {
    to: "/admin/kitchen",
    label: "Kitchen",
    icon: UtensilsCrossed,
    section: "Departments",
    roles: ["OWNER", "GM", "KITCHEN", "FRONT_DESK"],
  },
  {
    to: "/admin/laundry",
    label: "Laundry",
    icon: Shirt,
    section: "Departments",
    roles: ["OWNER", "GM", "LAUNDRY", "HOUSEKEEPING", "FRONT_DESK"],
  },
  {
    to: "/admin/security",
    label: "Security",
    icon: ShieldCheck,
    section: "Departments",
    roles: ["OWNER", "GM", "SECURITY", "FRONT_DESK"],
  },
  { to: "/admin/payments", label: "Payments", icon: CreditCard, section: "Finance" },
  { to: "/admin/invoices", label: "Invoices", icon: ClipboardList, section: "Finance" },
  {
    to: "/admin/suppliers",
    label: "Suppliers",
    icon: Truck,
    section: "Finance",
    roles: ["OWNER", "GM", "ACCOUNTING"],
  },
  {
    to: "/admin/accounting",
    label: "Accounting",
    icon: Wallet,
    section: "Finance",
    roles: ["OWNER", "GM", "ACCOUNTING"],
  },
  // Analytics and Settings call backend endpoints restricted to OWNER/GM
  // (GET /reports/dashboard, GET /staff) — hidden from other roles so
  // front-desk/housekeeping staff never land on a page that just 403s.
  { to: "/admin/analytics", label: "Analytics", icon: LineChart, section: "Insights", roles: ["OWNER", "GM"] },
  { to: "/admin/reports", label: "Reports", icon: ListChecks, section: "Insights" },
  {
    to: "/admin/channels",
    label: "OTA Channels",
    icon: Link2,
    section: "Setup",
    roles: ["OWNER", "GM"],
  },
  { to: "/admin/settings", label: "Settings", icon: Settings2, section: "Setup", roles: ["OWNER", "GM"] },
];

function AdminLayout() {
  const { user, isLoading, isReady } = useRequireAuth([
    "OWNER",
    "GM",
    "FRONT_DESK",
    "HOUSEKEEPING",
    "KITCHEN",
    "LAUNDRY",
    "SECURITY",
    "ACCOUNTING",
    "AI_SERVICE",
  ]);
  const logout = useLogout();
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });
  const tenant = useQuery({ queryKey: ["tenant", "me"], queryFn: getMyTenant, enabled: isReady });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const brandSubtitle = properties.data?.[0]?.name ?? "Hospitality Core";
  const visibleNav = nav.filter((item) => !item.roles || item.roles.includes(user!.role));

  return (
    <PropertyProvider>
      <AppShell
      nav={visibleNav}
      brandSubtitle={brandSubtitle}
      atmosphere="corridor"
      userName={user!.email}
      userRole={roleLabel(user!.role)}
      notificationBell={<NotificationBell />}
      topBarRight={
        <div className="hidden items-center gap-4 md:flex">
          <PropertySwitcher />
          <div className="text-right">
            <div className="text-xs font-medium text-foreground">
              {new Date().toLocaleDateString(undefined, {
                weekday: "long",
                month: "short",
                day: "numeric",
              })}
            </div>
            <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
              {new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
            </div>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <PrimaryButton variant="ghost" size="sm">
                <Compass className="h-3.5 w-3.5" /> View sites
              </PrimaryButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {tenant.data?.domain ? (
                <DropdownMenuItem onClick={() => window.open(`https://${tenant.data!.domain}`, "_blank")}>
                  <ExternalLink className="mr-2 h-3.5 w-3.5" /> Guest booking site
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem asChild>
                  <Link to="/admin/property">
                    <ExternalLink className="mr-2 h-3.5 w-3.5" /> Connect your domain to go live
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => window.open(getFrontDeskUrl() ?? "/frontdesk", "_blank")}>
                <ExternalLink className="mr-2 h-3.5 w-3.5" /> Front desk
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Link to="/admin/reservations">
            <PrimaryButton variant="emerald" size="sm">
              New booking
            </PrimaryButton>
          </Link>
          <button
            onClick={() => logout.mutate()}
            className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      }
      >
        <Outlet />
      </AppShell>
    </PropertyProvider>
  );
}
