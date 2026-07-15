import { createFileRoute, Link, Outlet, useRouterState } from "@tanstack/react-router";
import { BrandLockup } from "@/components/hospitality/brand-mark";
import { Atmosphere } from "@/components/hospitality/atmosphere";
import { PrimaryButton } from "@/components/hospitality/primary-button";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/book")({
  component: BookLayout,
});

function BookLayout() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const links = [
    { to: "/book", label: "Stays" },
    { to: "/book/experiences", label: "Experiences" },
    { to: "/book/dining", label: "Dining" },
    { to: "/book/spa", label: "Spa" },
    { to: "/book/journal", label: "Journal" },
  ];
  return (
    <div className="relative min-h-dvh">
      <Atmosphere variant="skyline" intensity={0.15} />
      <div className="relative z-10">
        <header className="sticky top-0 z-30 border-b border-white/5 bg-background/70 backdrop-blur-xl">
          <div className="mx-auto flex max-w-[1400px] items-center justify-between px-6 py-4 md:px-10">
            <Link to="/book">
              <BrandLockup subtitle="Paris · Bali · Dubai" />
            </Link>
            <nav className="hidden items-center gap-8 text-xs uppercase tracking-widest text-muted-foreground lg:flex">
              {links.map((l) => (
                <Link
                  key={l.to}
                  to={l.to}
                  className={cn(
                    "transition-colors hover:text-foreground",
                    pathname === l.to && "text-foreground",
                  )}
                >
                  {l.label}
                </Link>
              ))}
            </nav>
            <div className="flex items-center gap-3">
              <button className="text-xs uppercase tracking-widest text-muted-foreground hover:text-foreground">
                Sign in
              </button>
              <PrimaryButton variant="gold" size="sm">Reserve</PrimaryButton>
            </div>
          </div>
        </header>
        <Outlet />
        <footer className="mt-24 border-t border-white/5 bg-background/60">
          <div className="mx-auto grid max-w-[1400px] gap-10 px-6 py-16 md:grid-cols-4 md:px-10">
            <div>
              <BrandLockup />
              <p className="mt-4 max-w-xs text-xs leading-relaxed text-muted-foreground">
                Independently owned, quietly modern. A small collection of hotels and villas across four
                cities and two islands.
              </p>
            </div>
            {[
              { title: "Stays", items: ["Paris", "Istanbul", "Bali Villas", "Dubai Marina", "Nice"] },
              { title: "Company", items: ["Story", "Careers", "Press", "Sustainability"] },
              { title: "Guest care", items: ["Concierge", "Loyalty", "Contact", "Accessibility"] },
            ].map((c) => (
              <div key={c.title}>
                <div className="text-eyebrow">{c.title}</div>
                <ul className="mt-4 space-y-2 text-xs text-muted-foreground">
                  {c.items.map((i) => (
                    <li key={i} className="hover:text-foreground">
                      <a href="#">{i}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="border-t border-white/5">
            <div className="mx-auto flex max-w-[1400px] items-center justify-between px-6 py-6 text-[10px] uppercase tracking-widest text-muted-foreground md:px-10">
              <span>© 2026 Lumière Collection · Powered by Hospitality Core</span>
              <Link to="/" className="hover:text-foreground">Back to platform</Link>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
