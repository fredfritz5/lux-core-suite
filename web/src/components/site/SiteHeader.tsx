import { Link, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { usePropertyName } from "@/hooks/use-property-name";

// Relative to the current tenant's /{tenantSlug}/guest zone — prefixed with
// the real slug at render time, since every guest page shares this one
// header regardless of which tenant's site it's rendering.
//
// 2026-09 — pared down to just booking and support. The browse/marketing
// pages this nav used to link to (Rooms, Dining, Spa, Facilities,
// Experiences, Gallery) were removed: the guest site's job is booking a
// stay and, once checked in, the real self-service portal — not a
// property brochure. See account.* for the actual post-booking portal.
const nav = [
  { label: "Reserve", to: "/book" },
  { label: "FAQ", to: "/faq" },
  { label: "Contact", to: "/contact" },
] as const;

export function SiteHeader({ transparent = false }: { transparent?: boolean }) {
  const { tenantSlug } = useParams({ strict: false }) as { tenantSlug?: string };
  const guestHref: string = `/${tenantSlug}/guest`;
  const bookNowHref: string = `/${tenantSlug}/guest/book`;
  const navLinks: { label: string; href: string }[] = nav.map((n) => ({ label: n.label, href: `/${tenantSlug}/guest${n.to}` }));
  const propertyName = usePropertyName();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const solid = !transparent || scrolled;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-colors duration-500 ${
        solid
          ? "bg-background/90 backdrop-blur-md border-b border-hairline shadow-[0_1px_0_rgba(199,154,75,0.35)]"
          : "bg-transparent"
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
                solid ? "text-foreground/75 hover:text-primary" : "text-white/85 hover:text-[#E2C182]"
              }`}
              activeProps={{ className: "!text-[#C79A4B]" }}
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
            <Link to="/account" onClick={() => setOpen(false)} className="text-foreground text-sm tracking-[0.12em] uppercase">Guest Portal</Link>
            <Link to={bookNowHref} onClick={() => setOpen(false)} className="btn-primary self-start">Book Now</Link>
          </div>
        </div>
      )}
    </header>
  );
}