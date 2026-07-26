import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Wand2 } from "lucide-react";
import { OpsShell, Panel } from "@/components/ops/OpsShell";
import { useRequireAuth } from "@/hooks/use-auth";
import { getNavForRole } from "@/lib/role-nav";
import { getMyTenant } from "@/lib/api/tenants";
import { WEBSITE_BUILDER_NAV, type WebsiteBuilderModuleKey } from "@/lib/website-builder-nav";
import { BrandIdentityModule } from "@/components/website-builder/BrandIdentityModule";
import { HomepageModule } from "@/components/website-builder/HomepageModule";
import { RoomsDisplayModule } from "@/components/website-builder/RoomsDisplayModule";
import { FacilitiesDisplayModule } from "@/components/website-builder/FacilitiesDisplayModule";
import { DiningModule } from "@/components/website-builder/DiningModule";
import { SpaModule } from "@/components/website-builder/SpaModule";
import { GalleryModule } from "@/components/website-builder/GalleryModule";
import { ExperiencesModule } from "@/components/website-builder/ExperiencesModule";
import { ContactModule } from "@/components/website-builder/ContactModule";
import { BookingSettingsModule } from "@/components/website-builder/BookingSettingsModule";
import { ThemeModule } from "@/components/website-builder/ThemeModule";
import { SeoModule } from "@/components/website-builder/SeoModule";
import { SocialLinksModule } from "@/components/website-builder/SocialLinksModule";
import { DomainModule } from "@/components/website-builder/DomainModule";
import { AdvancedModule } from "@/components/website-builder/AdvancedModule";

export const Route = createFileRoute("/dashboard/website")({
  head: () => ({ meta: [{ title: "Website Builder — Admin" }, { name: "robots", content: "noindex" }] }),
  component: WebsiteBuilderPage,
});

function WebsiteBuilderPage() {
  const { user, isLoading, isReady } = useRequireAuth(["OWNER"]);
  const tenant = useQuery({ queryKey: ["tenants", "me"], queryFn: getMyTenant, enabled: isReady });
  const [active, setActive] = useState<WebsiteBuilderModuleKey>("brand");

  if (isLoading || !isReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-subtle" />
      </div>
    );
  }

  const activeEntry = WEBSITE_BUILDER_NAV.find((m) => m.key === active)!;

  return (
    <OpsShell brand="Hospitality" role={`Property Admin · ${user!.email}`} items={getNavForRole(user!.role)}>
      <div className="flex items-center gap-3">
        <Wand2 className="h-5 w-5 text-primary" />
        <h1 className="font-sans text-2xl font-semibold tracking-tight">Website Builder</h1>
      </div>
      <p className="mt-2 text-sm text-subtle">
        Everything guests see on your public site — structured data, not raw HTML, so it always renders in
        the platform's own design.
      </p>

      <div className="mt-8 grid gap-6 lg:grid-cols-[220px_1fr] items-start">
        <nav className="border border-hairline bg-card">
          {WEBSITE_BUILDER_NAV.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setActive(m.key)}
              className={`flex w-full items-center gap-2.5 border-b border-hairline px-4 py-3 text-left text-sm last:border-b-0 transition ${
                m.key === active ? "bg-stone/60 text-foreground font-medium" : "text-subtle hover:bg-stone/30"
              }`}
            >
              {m.icon}
              <span className="flex-1">{m.label}</span>
              {!m.connected && <span className="h-1.5 w-1.5 rounded-full bg-subtle/40" title="Not yet connected" />}
            </button>
          ))}
        </nav>

        <Panel title={activeEntry.label}>
          <div className="p-6">
            {active === "brand" && <BrandIdentityModule />}
            {active === "homepage" && <HomepageModule />}
            {active === "rooms" && <RoomsDisplayModule />}
            {active === "facilities" && <FacilitiesDisplayModule />}
            {active === "dining" && <DiningModule />}
            {active === "spa" && <SpaModule />}
            {active === "gallery" && <GalleryModule />}
            {active === "experiences" && <ExperiencesModule />}
            {active === "contact" && <ContactModule />}
            {active === "booking" && <BookingSettingsModule />}
            {active === "theme" && <ThemeModule />}
            {active === "seo" && <SeoModule />}
            {active === "social" && <SocialLinksModule />}
            {active === "domain" &&
              (tenant.isLoading ? (
                <div className="grid h-32 place-items-center">
                  <Loader2 className="h-5 w-5 animate-spin text-subtle" />
                </div>
              ) : tenant.data ? (
                <DomainModule tenant={tenant.data} canEditDomain />
              ) : null)}
            {active === "advanced" && <AdvancedModule />}
          </div>
        </Panel>
      </div>
    </OpsShell>
  );
}
