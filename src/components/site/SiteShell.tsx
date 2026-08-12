import type { ReactNode } from "react";
import { SiteHeader } from "./SiteHeader";
import { SiteFooter } from "./SiteFooter";

export function SiteShell({
  children,
  transparentHeader = false,
  portal = false,
}: {
  children: ReactNode;
  transparentHeader?: boolean;
  // The logged-in Guest Portal (/account/*) passes this — swaps the public
  // marketing nav for a "Back to Portal" affordance instead, since those
  // pages have no real tenantSlug route context for marketing links to
  // point at. See SiteHeader for the actual behavior.
  portal?: boolean;
}) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader transparent={transparentHeader} portal={portal} />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}
