import { createFileRoute, Outlet } from "@tanstack/react-router";
import { Activity, CreditCard, FileText, Flag, Gauge, Server, Shield, Users } from "lucide-react";
import { AppShell, type NavItem } from "@/components/hospitality/app-shell";

export const Route = createFileRoute("/super")({
  head: () => ({ meta: [{ title: "Platform Console — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: SuperLayout,
});

const nav: NavItem[] = [
  { to: "/super", label: "Overview", icon: Gauge, section: "Platform" },
  { to: "/super/tenants", label: "Tenants", icon: Users, section: "Platform", badge: "214" },
  { to: "/super/billing", label: "Billing", icon: CreditCard, section: "Platform" },
  { to: "/super/plans", label: "Plans", icon: FileText, section: "Platform" },
  { to: "/super/health", label: "System health", icon: Activity, section: "Reliability" },
  { to: "/super/infra", label: "Infrastructure", icon: Server, section: "Reliability" },
  { to: "/super/audit", label: "Audit logs", icon: Shield, section: "Security" },
  { to: "/super/flags", label: "Feature flags", icon: Flag, section: "Security" },
];

function SuperLayout() {
  return (
    <AppShell
      nav={nav}
      brandSubtitle="Platform · Internal only"
      atmosphere="corridor"
      userName="Alina Chen"
      userRole="Platform Engineer"
    >
      <Outlet />
    </AppShell>
  );
}
