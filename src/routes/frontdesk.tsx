import { createFileRoute } from "@tanstack/react-router";
import { Loader2, LogOut } from "lucide-react";
import { Atmosphere } from "@/components/hospitality/atmosphere";
import { BrandLockup } from "@/components/hospitality/brand-mark";
import { FrontDeskConsole } from "@/components/hospitality/front-desk-console";
import { PropertySwitcher } from "@/components/hospitality/property-switcher";
import { useLogout, useRequireAuth } from "@/hooks/use-auth";
import { PropertyProvider } from "@/hooks/use-property-context";

// This is the standalone front-desk site (meant to be served at its own
// subdomain, e.g. frontdesk.hotel.com) — deliberately a much smaller shell
// than /admin: no sidebar, no Analytics/Reports/Settings, just the one
// screen front-desk staff actually need all day. It reuses the exact same
// FrontDeskConsole component as /admin/frontdesk, so there's one place
// that logic lives, not two copies drifting apart.
export const Route = createFileRoute("/frontdesk")({
  head: () => ({
    meta: [
      { title: "Front Desk — Hospitality Core" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: FrontDeskSite,
});

function FrontDeskSite() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER", "GM", "FRONT_DESK"]);
  const logout = useLogout();

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <PropertyProvider>
      <div className="relative min-h-dvh">
        <Atmosphere variant="corridor" intensity={0.15} />
        <div className="relative z-10">
          <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-white/5 bg-background/70 px-6 backdrop-blur-xl md:px-10">
            <BrandLockup subtitle="Front desk" />
            <div className="flex items-center gap-4">
              <PropertySwitcher />
              <span className="text-xs text-muted-foreground">{user!.email}</span>
              <button
                onClick={() => logout.mutate()}
                className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-white/5 hover:text-foreground"
                title="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </header>
          <FrontDeskConsole />
        </div>
      </div>
    </PropertyProvider>
  );
}
