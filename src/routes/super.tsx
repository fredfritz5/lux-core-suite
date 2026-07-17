import { createFileRoute, Outlet } from "@tanstack/react-router";
import { CreditCard, Gauge, LogOut } from "lucide-react";
import { Loader2 } from "lucide-react";
import { AppShell, type NavItem } from "@/components/hospitality/app-shell";
import { useRequireSuperAuth, useSuperLogout } from "@/hooks/use-super-auth";

export const Route = createFileRoute("/super")({
  head: () => ({ meta: [{ title: "Platform Console — Hospitality Core" }, { name: "robots", content: "noindex" }] }),
  component: SuperLayout,
});

// Trimmed down from the original design's nav to what's actually real:
// tenant list/health (built) and billing (an honest placeholder — no
// billing model has been decided yet). System health/Infrastructure/Audit
// logs/Feature flags were dropped rather than left as more fake pages —
// none of that has any real backing or was actually asked for.
const nav: NavItem[] = [
  { to: "/super", label: "Tenants", icon: Gauge, section: "Platform" },
  { to: "/super/billing", label: "Billing", icon: CreditCard, section: "Platform" },
];

function SuperLayout() {
  const { superAdmin, isLoading, isReady } = useRequireSuperAuth();
  const logout = useSuperLogout();

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <AppShell
      nav={nav}
      brandSubtitle="Platform · Internal only"
      atmosphere="corridor"
      userName={superAdmin!.email}
      userRole="Super Admin"
      topBarRight={
        <button
          onClick={() => logout.mutate()}
          className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
          title="Sign out"
        >
          <LogOut className="h-4 w-4" />
        </button>
      }
    >
      <Outlet />
    </AppShell>
  );
}
