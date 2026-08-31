import type { ReactNode } from "react";
import { SiteHeader } from "./SiteHeader";
import { SiteFooter } from "./SiteFooter";

export function SiteShell({ children, transparentHeader = false }: { children: ReactNode; transparentHeader?: boolean }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <SiteHeader transparent={transparentHeader} />
      <main>{children}</main>
      <SiteFooter />
    </div>
  );
}