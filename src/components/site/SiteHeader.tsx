import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { usePropertyName } from "@/hooks/use-property-name";

const nav = [
  { label: "Rooms", to: "/rooms" },
  { label: "Dining", to: "/dining" },
  { label: "Spa", to: "/spa" },
  { label: "Facilities", to: "/facilities" },
  { label: "Experiences", to: "/experiences" },
  { label: "Gallery", to: "/gallery" },
  { label: "Contact", to: "/contact" },
] as const;

export function SiteHeader({ transparent = false }: { transparent?: boolean }) {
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
          ? "bg-background/85 backdrop-blur-md border-b border-hairline"
          : "bg-transparent"
      }`}
    >
      <div className="container-page flex h-20 items-center justify-between">
        <Link to="/" className="flex items-center gap-2">
          <span
            className={`font-display text-2xl tracking-tight truncate max-w-[220px] ${
              solid ? "text-foreground" : "text-white"
            }`}
          >
            {propertyName}
          </span>
        </Link>

        <nav className="hidden lg:flex items-center gap-9">
          {nav.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              className={`link-underline text-[13px] tracking-[0.12em] uppercase font-medium ${
                solid ? "text-foreground/80 hover:text-foreground" : "text-white/90 hover:text-white"
              }`}
              activeProps={{ className: "text-primary" }}
            >
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="hidden lg:flex items-center gap-4">
          <Link
            to="/guest"
            className={`text-[13px] tracking-[0.12em] uppercase font-medium link-underline ${
              solid ? "text-foreground" : "text-white"
            }`}
          >
            Guest
          </Link>
          <Link to="/book" className="btn-primary">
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
            {nav.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                onClick={() => setOpen(false)}
                className="text-foreground text-sm tracking-[0.12em] uppercase"
              >
                {n.label}
              </Link>
            ))}
            <div className="hairline my-2" />
            <Link to="/guest" onClick={() => setOpen(false)} className="text-foreground text-sm tracking-[0.12em] uppercase">Guest Portal</Link>
            <Link to="/staff" onClick={() => setOpen(false)} className="text-foreground text-sm tracking-[0.12em] uppercase">Staff Login</Link>
            <Link to="/book" onClick={() => setOpen(false)} className="btn-primary self-start">Book Now</Link>
          </div>
        </div>
      )}
    </header>
  );
}