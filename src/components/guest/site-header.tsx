import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Menu, X, User } from "lucide-react";

const NAV = [
  { to: "/", label: "Home" },
  { to: "/rooms", label: "Rooms & Suites" },
  { to: "/dining", label: "Dining" },
  { to: "/experiences", label: "Experiences" },
  { to: "/spa", label: "Spa & Wellness" },
  { to: "/weddings", label: "Weddings & Events" },
  { to: "/gallery", label: "Gallery" },
  { to: "/contact", label: "Contact" },
] as const;

// The guest-facing header for one hotel's own site — propertyName comes
// from the same tenant-domain resolution every guest page already uses
// (getPublicSiteName), never hardcoded, since this exact component is
// shared by every tenant on the platform.
export function SiteHeader({ propertyName, transparent = false }: { propertyName: string; transparent?: boolean }) {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 40);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const solid = !transparent || scrolled;

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-500 ${
        solid ? "bg-background/85 backdrop-blur-xl border-b border-border/70" : "bg-transparent"
      }`}
    >
      <div className="container-luxe flex h-20 items-center justify-between">
        <Link to="/" className="flex items-center gap-2 min-w-0">
          <span
            className={`font-display text-2xl tracking-tight truncate ${solid ? "text-foreground" : "text-white"}`}
          >
            {propertyName}
          </span>
        </Link>

        <nav className="hidden lg:flex items-center gap-9">
          {NAV.slice(1, 7).map((n) => (
            <Link
              key={n.to}
              to={n.to}
              className={`link-underline text-[13px] tracking-[0.18em] uppercase font-medium ${
                solid ? "text-foreground/80 hover:text-foreground" : "text-white/85 hover:text-white"
              }`}
            >
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="hidden lg:flex items-center gap-5">
          <Link
            to="/account"
            className={`transition ${solid ? "text-foreground/70 hover:text-primary" : "text-white/80 hover:text-white"}`}
            aria-label="Guest portal"
          >
            <User className="h-5 w-5" />
          </Link>
          <Link to="/booking" className="btn-luxe !py-3 !px-6">
            Book Stay
          </Link>
        </div>

        <button
          className={`lg:hidden ${solid ? "text-foreground" : "text-white"}`}
          onClick={() => setOpen(true)}
          aria-label="Menu"
        >
          <Menu className="h-6 w-6" />
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 bg-background float-up">
          <div className="container-luxe flex h-20 items-center justify-between">
            <span className="font-display text-2xl truncate">{propertyName}</span>
            <button onClick={() => setOpen(false)} aria-label="Close">
              <X className="h-6 w-6" />
            </button>
          </div>
          <nav className="container-luxe mt-8 flex flex-col gap-6">
            {NAV.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                onClick={() => setOpen(false)}
                className="font-display text-4xl tracking-tight text-foreground"
              >
                {n.label}
              </Link>
            ))}
            <Link to="/account" onClick={() => setOpen(false)} className="font-display text-4xl tracking-tight text-foreground">
              My Account
            </Link>
            <Link to="/booking" onClick={() => setOpen(false)} className="btn-luxe mt-6 self-start">
              Book Your Stay
            </Link>
          </nav>
        </div>
      )}
    </header>
  );
}
