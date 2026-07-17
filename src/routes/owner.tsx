import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Building2, Gauge, Globe2, Loader2, PiggyBank, Users } from "lucide-react";
import { AppShell, type NavItem } from "@/components/hospitality/app-shell";
import { NotificationBell } from "@/components/hospitality/notification-bell";
import { useRequireAuth } from "@/hooks/use-auth";
import { listProperties } from "@/lib/api/tenants";
import { roleLabel } from "@/lib/format";

export const Route = createFileRoute("/owner")({
  head: () => ({ meta: [{ title: "Owner Portfolio — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: OwnerLayout,
});

const nav: NavItem[] = [
  { to: "/owner", label: "Portfolio", icon: Gauge, section: "Overview" },
  { to: "/owner/properties", label: "Properties", icon: Building2, section: "Overview" },
  { to: "/owner/channels", label: "Channels", icon: Globe2, section: "Financial" },
  { to: "/owner/forecast", label: "Forecast", icon: PiggyBank, section: "Financial" },
  { to: "/owner/staff", label: "Staff", icon: Users, section: "People" },
];

function OwnerLayout() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const properties = useQuery({ queryKey: ["properties"], queryFn: listProperties, enabled: isReady });

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const brandSubtitle =
    (properties.data?.length ?? 0) > 1
      ? `${properties.data!.length} properties`
      : (properties.data?.[0]?.name ?? "Hospitality Core");

  return (
    <AppShell
      nav={nav}
      brandSubtitle={brandSubtitle}
      atmosphere="skyline"
      userName={user!.email}
      userRole={roleLabel(user!.role)}
      notificationBell={<NotificationBell />}
    >
      <Outlet />
    </AppShell>
  );
}
