import { Link, useRouterState } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import { Bell, Search } from "lucide-react";
import { type ReactNode } from "react";
import { Atmosphere } from "./atmosphere";
import { BrandLockup } from "./brand-mark";
import { cn } from "@/lib/utils";
import type { UserRole } from "@/lib/api/types";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  section?: string;
  badge?: string;
  // Omit to show to every authenticated role in this zone. Set when the
  // backend itself restricts the page's data to specific roles — showing
  // the link to someone who'll just get a 403 is worse than not showing it.
  roles?: UserRole[];
}

export function AppShell({
  nav,
  brandSubtitle,
  atmosphere = "lobby",
  userName,
  userRole,
  topBarRight,
  notificationBell,
  children,
}: {
  nav: NavItem[];
  brandSubtitle?: string;
  atmosphere?: "lobby" | "corridor" | "skyline";
  userName: string;
  userRole: string;
  notificationBell?: ReactNode;
  topBarRight?: ReactNode;
  children: ReactNode;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const groups = groupNav(nav);

  return (
    <div className="flex min-h-dvh text-foreground">
      <Atmosphere variant={atmosphere} intensity={0.06} />

      {/* Sidebar — deep slate, deliberately dark against the rest of the
          app's warm-white surfaces: the one place this accent gets a real,
          structural job instead of a barely-visible thin border. */}
      <aside className="relative z-10 hidden w-64 shrink-0 flex-col bg-secondary/97 backdrop-blur-xl md:flex">
        <div className="flex h-16 items-center border-b border-white/10 px-6">
          <BrandLockup subtitle={brandSubtitle} dark />
        </div>
        <nav className="flex-1 space-y-6 px-4 py-6">
          {groups.map((g) => (
            <div key={g.name} className="space-y-0.5">
              {g.name !== "_" && (
                <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40">
                  {g.name}
                </div>
              )}
              {g.items.map((item) => {
                const active =
                  pathname === item.to ||
                  (item.to !== "/" && pathname.startsWith(item.to + "/")) ||
                  (item.to !== "/" && pathname === item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                      active
                        ? "bg-primary/20 text-white ring-1 ring-primary/40"
                        : "text-white/60 hover:bg-white/10 hover:text-white",
                    )}
                  >
                    <item.icon
                      className={cn(
                        "h-4 w-4 shrink-0",
                        active ? "text-primary" : "text-white/50 group-hover:text-white",
                      )}
                    />
                    <span className="flex-1 font-medium">{item.label}</span>
                    {item.badge && (
                      <span className="rounded-full bg-primary/25 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3 rounded-md px-2 py-2">
            <div className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-xs font-medium ring-1 ring-white/15 text-white">
              {userName
                .split(" ")
                .map((s) => s[0])
                .slice(0, 2)
                .join("")}
            </div>
            <div className="flex-1 overflow-hidden">
              <div className="truncate text-xs font-medium text-white">{userName}</div>
              <div className="truncate text-[10px] uppercase tracking-wider text-white/50">
                {userRole}
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main */}
      <main className="relative z-10 flex min-h-dvh flex-1 flex-col overflow-hidden">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-white/85 px-6 backdrop-blur-xl md:px-8">
          <div className="relative w-full max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search guests, rooms, folios…"
              className="w-full rounded-lg border-0 bg-muted py-1.5 pl-9 pr-16 text-sm ring-1 ring-border placeholder:text-muted-foreground focus:bg-white focus:outline-none focus:ring-primary/40"
            />
            <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-white px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground md:inline">
              ⌘K
            </kbd>
          </div>
          <div className="flex items-center gap-4">
            {topBarRight}
            {notificationBell ?? (
              <button className="relative rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                <Bell className="h-4 w-4" />
              </button>
            )}
          </div>
        </header>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </main>
    </div>
  );
}

function groupNav(nav: NavItem[]) {
  const map = new Map<string, NavItem[]>();
  for (const item of nav) {
    const key = item.section ?? "_";
    const arr = map.get(key) ?? [];
    arr.push(item);
    map.set(key, arr);
  }
  return Array.from(map.entries()).map(([name, items]) => ({ name, items }));
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start justify-between gap-4 pb-8 md:flex-row md:items-end">
      <div className="animate-fade-up">
        {eyebrow && <div className="text-eyebrow">{eyebrow}</div>}
        <h1 className="mt-1 font-display text-3xl font-medium tracking-tight text-foreground text-balance">
          {title}
        </h1>
        {description && (
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}
