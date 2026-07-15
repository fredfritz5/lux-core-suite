import { createFileRoute, Outlet } from "@tanstack/react-router";
import { Building2, Gauge, Globe2, LineChart, PiggyBank, Users } from "lucide-react";
import { AppShell, type NavItem } from "@/components/hospitality/app-shell";

export const Route = createFileRoute("/owner")({
  head: () => ({ meta: [{ title: "Owner Portfolio — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: OwnerLayout,
});

const nav: NavItem[] = [
  { to: "/owner", label: "Portfolio", icon: Gauge, section: "Overview" },
  { to: "/owner/properties", label: "Properties", icon: Building2, section: "Overview" },
  { to: "/owner/revenue", label: "Revenue", icon: LineChart, section: "Financial" },
  { to: "/owner/channels", label: "Channels", icon: Globe2, section: "Financial" },
  { to: "/owner/forecast", label: "Forecast", icon: PiggyBank, section: "Financial" },
  { to: "/owner/staff", label: "Staff", icon: Users, section: "People" },
];

function OwnerLayout() {
  return (
    <AppShell
      nav={nav}
      brandSubtitle="Lumière Collection · Owner"
      atmosphere="skyline"
      userName="Elise Doucet"
      userRole="Managing Partner"
    >
      <Outlet />
    </AppShell>
  );
}
