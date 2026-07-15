import { createFileRoute, Outlet } from "@tanstack/react-router";
import {
  Bed,
  Building2,
  CalendarDays,
  ClipboardList,
  CreditCard,
  Gauge,
  LineChart,
  ListChecks,
  Settings2,
  Sparkles,
  UserCircle2,
  Users,
} from "lucide-react";
import { AppShell, type NavItem } from "@/components/hospitality/app-shell";
import { PrimaryButton } from "@/components/hospitality/primary-button";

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
  { to: "/admin/reservations", label: "Reservations", icon: CalendarDays, section: "Operations", badge: "18" },
  { to: "/admin/rooms", label: "Rooms", icon: Bed, section: "Operations" },
  { to: "/admin/housekeeping", label: "Housekeeping", icon: Sparkles, section: "Operations" },
  { to: "/admin/frontdesk", label: "Front Desk", icon: UserCircle2, section: "Operations" },
  { to: "/admin/guests", label: "Guests", icon: Users, section: "Operations" },
  { to: "/admin/payments", label: "Payments", icon: CreditCard, section: "Finance" },
  { to: "/admin/invoices", label: "Invoices", icon: ClipboardList, section: "Finance" },
  { to: "/admin/analytics", label: "Analytics", icon: LineChart, section: "Insights" },
  { to: "/admin/reports", label: "Reports", icon: ListChecks, section: "Insights" },
  { to: "/admin/property", label: "Property", icon: Building2, section: "Setup" },
  { to: "/admin/settings", label: "Settings", icon: Settings2, section: "Setup" },
];

function AdminLayout() {
  return (
    <AppShell
      nav={nav}
      brandSubtitle="Lumière Grand · Paris"
      atmosphere="corridor"
      userName="Julien Devereaux"
      userRole="General Manager"
      topBarRight={
        <div className="hidden items-center gap-6 md:flex">
          <div className="text-right">
            <div className="text-xs font-medium text-foreground">Monday, 24 Oct</div>
            <div className="text-[10px] uppercase tracking-widest text-muted-foreground">
              08:42 · Shift AM
            </div>
          </div>
          <PrimaryButton variant="emerald" size="sm">
            New booking
          </PrimaryButton>
        </div>
      }
    >
      <Outlet />
    </AppShell>
  );
}
