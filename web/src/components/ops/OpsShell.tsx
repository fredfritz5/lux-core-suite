import { Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useRef, type ReactNode, type UIEvent } from "react";
import { LogOut } from "lucide-react";
import { NotificationBell } from "./NotificationBell";
import { HeaderSearch } from "./HeaderSearch";
import { useNavForRole } from "@/lib/role-nav";
import type { UserRole } from "@/lib/api/types";

type Item = { label: string; to: string; icon: ReactNode; section?: string };

const NAV_SCROLL_KEY = "hc_nav_scroll_top";

// Every dashboard page renders its own complete OpsShell instance (see
// dashboard.tsx for why), so the sidebar <nav> is a brand-new DOM element
// on every navigation — TanStack Router's scrollRestoration tracks the
// window, not this nested scrollable element, so without this it silently
// resets to the top on every single page change, forcing a rescroll to
// reach anything further down the list. sessionStorage (not component
// state) is what survives across that remount.
function useRestoredNavScroll() {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const saved = sessionStorage.getItem(NAV_SCROLL_KEY);
    if (saved && ref.current) ref.current.scrollTop = Number(saved);
  }, []);

  const onScroll = (e: UIEvent<HTMLElement>) => {
    sessionStorage.setItem(NAV_SCROLL_KEY, String(e.currentTarget.scrollTop));
  };

  return { ref, onScroll };
}

export function OpsShell({
  brand,
  role,
  items,
  navRole,
  children,
  accent = "primary",
  onSignOut,
  search = true,
  notifications = true,
}: {
  brand: string;
  role: string;
  items: Item[];
  navRole?: UserRole;
  children: ReactNode;
  accent?: "primary" | "ink";
  onSignOut?: () => void;
  // Search and notifications are both tenant/hotel-operations concepts —
  // Super Admin's console has neither (it manages tenants, not a single
  // hotel's reservations), so it opts out of both.
  search?: boolean;
  notifications?: boolean;
}) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const permissionAwareItems = useNavForRole(navRole);
  const visibleItems = navRole ? permissionAwareItems : items;
  const isDark = accent === "ink";
  const navScroll = useRestoredNavScroll();

  return (
    <div
      className={`min-h-screen ${isDark ? "bg-ink text-white" : "bg-background text-foreground"}`}
    >
      <div className="grid lg:grid-cols-[260px_1fr] min-h-screen">
        <aside
          className={`hidden lg:flex flex-col border-r ${
            isDark ? "border-white/10 bg-ink" : "border-hairline bg-card"
          }`}
        >
          <div className="p-8">
            <Link to="/" className="font-sans text-lg font-semibold tracking-tight">
              {brand}
              <span className="text-primary">.</span>Core
            </Link>
            <div
              className={`mt-1 text-[11px] tracking-[0.2em] uppercase ${isDark ? "text-white/50" : "text-subtle"}`}
            >
              {role}
            </div>
          </div>
          <nav
            ref={navScroll.ref}
            onScroll={navScroll.onScroll}
            className="px-4 flex-1 space-y-1 overflow-y-auto"
          >
            {visibleItems.map((it, i) => {
              const active = path === it.to;
              const newSection = it.section && it.section !== visibleItems[i - 1]?.section;
              return (
                <div key={it.label}>
                  {newSection && (
                    <div
                      className={`px-4 pb-1 text-[10px] tracking-[0.2em] uppercase ${
                        i === 0 ? "" : "mt-4"
                      } ${isDark ? "text-white/40" : "text-subtle/70"}`}
                    >
                      {it.section}
                    </div>
                  )}
                  <Link
                    to={it.to}
                    className={`flex items-center gap-3 px-4 py-2.5 rounded-sm text-sm transition ${
                      active
                        ? isDark
                          ? "bg-white/10 text-white"
                          : "bg-stone text-foreground"
                        : isDark
                          ? "text-white/70 hover:bg-white/5"
                          : "text-subtle hover:bg-stone/60 hover:text-foreground"
                    }`}
                  >
                    <span className={active ? "text-primary" : ""}>{it.icon}</span>
                    <span>{it.label}</span>
                  </Link>
                </div>
              );
            })}
          </nav>
          <div className={`p-6 border-t ${isDark ? "border-white/10" : "border-hairline"}`}>
            {onSignOut ? (
              <button
                onClick={onSignOut}
                className="flex items-center gap-2 text-sm text-subtle hover:text-foreground"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </button>
            ) : (
              <Link
                to="/dashboard-login"
                className="flex items-center gap-2 text-sm text-subtle hover:text-foreground"
              >
                <LogOut className="h-4 w-4" /> Sign out
              </Link>
            )}
          </div>
        </aside>

        <div className="flex flex-col min-w-0">
          <header
            className={`h-16 flex items-center gap-4 px-6 lg:px-10 border-b ${isDark ? "border-white/10" : "border-hairline"}`}
          >
            {search && <HeaderSearch dark={isDark} />}
            {!search && <div className="flex-1" />}
            {notifications && <NotificationBell dark={isDark} />}
            <div
              className={`h-10 w-10 grid place-items-center rounded-full ${isDark ? "bg-white/10" : "bg-stone"} font-sans font-semibold`}
            >
              {role.trim().charAt(0).toUpperCase() || "A"}
            </div>
          </header>
          <main className="p-6 lg:p-10 flex-1">{children}</main>
        </div>
      </div>
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "default" | "primary" | "dark";
}) {
  // A restrained neutral card for every tone — the metric earns attention
  // through a thin accent border and colored value, not a solid block of
  // fill color. A whole card painted primary/ink reads far "bigger" than
  // the same footprint with a quiet border, even at identical padding.
  const accentBorder =
    tone === "primary"
      ? "border-l-2 border-l-primary"
      : tone === "dark"
        ? "border-l-2 border-l-ink"
        : "";
  const valueColor =
    tone === "primary" ? "text-primary" : tone === "dark" ? "text-ink" : "text-foreground";
  return (
    <div className={`bg-card border border-hairline p-4 ${accentBorder}`}>
      <div className="text-[11px] tracking-[0.2em] uppercase text-subtle">{label}</div>
      <div className={`mt-1.5 font-sans text-2xl font-semibold tabular-nums ${valueColor}`}>
        {value}
      </div>
      {sub && <div className="mt-1 text-xs text-subtle">{sub}</div>}
    </div>
  );
}

export function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="bg-card border border-hairline">
      <header className="flex items-center justify-between p-6 border-b border-hairline">
        <h2 className="font-sans text-base font-semibold tracking-tight">{title}</h2>
        {action}
      </header>
      <div>{children}</div>
    </section>
  );
}
