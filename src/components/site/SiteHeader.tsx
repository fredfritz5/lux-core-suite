import { Link, useParams, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, Loader2, Menu, X } from "lucide-react";
import { usePropertyName } from "@/hooks/use-property-name";
import { useGuestLogout } from "@/hooks/use-guest-auth";
import { getPreviewTenantSlug } from "@/lib/api/client";

// Relative to the current tenant's /{tenantSlug}/guest zone — prefixed with
// the real slug at render time, since every guest page shares this one
// header regardless of which tenant's site it's rendering.
// Spa deliberately has no entry of its own — it's one of the facility
// types shown as a section within Facilities, not a standalone page.
const nav = [
  { label: "Rooms", to: "/rooms" },
  { label: "Dining", to: "/dining" },
  { label: "Facilities", to: "/facilities" },
  { label: "Experiences", to: "/experiences" },
  { label: "Gallery", to: "/gallery" },
  { label: "Contact", to: "/contact" },
] as const;

export function SiteHeader({
  transparent = false,
  portal = false,
}: {
  transparent?: boolean;
  portal?: boolean;
}) {
  // Route params only resolve on /$tenantSlug/guest/* — on /account/* (the
  // logged-in portal) there's no tenantSlug segment in the URL at all, so
  // this falls back to the slug $tenantSlug.guest.tsx's beforeLoad already
  // persists to sessionStorage the moment a guest first visits the
  // marketing site (see getPreviewTenantSlug). Without this fallback, every
  // link below silently became "/undefined/guest/..." whenever this shared
  // header rendered on an /account page.
  const { tenantSlug: routeTenantSlug } = useParams({ strict: false }) as { tenantSlug?: string };
  const tenantSlug = routeTenantSlug ?? getPreviewTenantSlug() ?? undefined;
  const guestHref: string = `/${tenantSlug}/guest`;
  const bookNowHref: string = `/${tenantSlug}/guest/book`;
  const navLinks: { label: string; href: string }[] = nav.map((n) => ({
    label: n.label,
    href: `/${tenantSlug}/guest${n.to}`,
  }));
  const propertyName = usePropertyName();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const logout = useGuestLogout();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const solid = !transparent || scrolled;

  // The logged-in Guest Portal (/account/*) shares this component but has
  // no reason to show the marketing site's Rooms/Dining/Spa/... nav — those
  // links need a real tenantSlug context this page doesn't reliably have,
  // and a guest already inside their portal wants a way back to it, not a
  // way to browse the public site. Nothing extra renders on /account itself
  // (the portal home already has its own sign-out), only on its sub-pages.
  if (portal) {
    const isPortalHome = pathname === "/account";
    return (
      <header className="fixed inset-x-0 top-0 z-50 bg-background/85 backdrop-blur-md border-b border-hairline">
        <div className="container-page flex h-16 items-center justify-between">
          <Link
            to="/account"
            className="font-display text-xl tracking-tight truncate max-w-[220px] text-foreground"
          >
            {propertyName}
          </Link>
          {!isPortalHome && (
            <div className="flex items-center gap-3">
              <Link to="/account" className="btn-ghost text-xs px-3 py-2">
                <ArrowLeft className="h-3.5 w-3.5" /> Back to Portal
              </Link>
              <button
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
                className="btn-ghost text-xs px-3 py-2 disabled:opacity-50"
              >
                {logout.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Sign out"}
              </button>
            </div>
          )}
        </div>
      </header>
    );
  }

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-colors duration-500 ${
        solid ? "bg-background/85 backdrop-blur-md border-b border-hairline" : "bg-transparent"
      }`}
    >
      <div className="container-page flex h-20 items-center justify-between">
        <Link to={guestHref} className="flex items-center gap-2">
          <span
            className={`font-display text-2xl tracking-tight truncate max-w-[220px] ${
              solid ? "text-foreground" : "text-white"
            }`}
          >
            {propertyName}
          </span>
        </Link>

        <nav className="hidden lg:flex items-center gap-9">
          {navLinks.map((n) => (
            <Link
              key={n.href}
              to={n.href}
              className={`link-underline text-[13px] tracking-[0.12em] uppercase font-medium ${
                solid
                  ? "text-foreground/80 hover:text-foreground"
                  : "text-white/90 hover:text-white"
              }`}
              activeProps={{ className: "text-primary" }}
            >
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="hidden lg:flex items-center gap-4">
          <Link
            to="/account"
            className={`text-[13px] tracking-[0.12em] uppercase font-medium link-underline ${
              solid ? "text-foreground" : "text-white"
            }`}
          >
            Guest Portal
          </Link>
          <Link to={bookNowHref} className="btn-primary">
            Book Now
          </Link>
        </div>

        <button
          onClick={() => setOpen((v) => !v)}
          className={`lg:hidden p-2 ${solid ? "text-foreground" : "text-white"}`}
          aria-label="Menu"
        >
          {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {open && (
        <div className="lg:hidden bg-background border-t border-hairline">
          <div className="container-page py-6 flex flex-col gap-5">
            {navLinks.map((n) => (
              <Link
                key={n.href}
                to={n.href}
                onClick={() => setOpen(false)}
                className="text-foreground text-sm tracking-[0.12em] uppercase"
              >
                {n.label}
              </Link>
            ))}
            <div className="hairline my-2" />
            <Link
              to="/account"
              onClick={() => setOpen(false)}
              className="text-foreground text-sm tracking-[0.12em] uppercase"
            >
              Guest Portal
            </Link>
            <Link
              to={bookNowHref}
              onClick={() => setOpen(false)}
              className="btn-primary self-start"
            >
              Book Now
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
