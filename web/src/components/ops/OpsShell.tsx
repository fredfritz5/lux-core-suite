import { Link, useRouterState } from "@tanstack/react-router";
import { Fragment, useEffect, useRef, useState, type ReactNode, type UIEvent } from "react";
import { Building2, ChevronDown, LogOut, Menu } from "lucide-react";
import { NotificationBell } from "./NotificationBell";
import { HeaderSearch } from "./HeaderSearch";
import { PropertySwitcher } from "./PropertySwitcher";
import { accountInitial } from "@/lib/account-initial";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";

export type BreadcrumbEntry = { label: string; to?: string };

type NavGroup = { id: string; label: string; icon: ReactNode };
type Item = { label: string; to: string; icon: ReactNode; section?: string; group?: NavGroup; secondary?: boolean };

const NAV_SCROLL_KEY = "hc_nav_scroll_top";
const NAV_GROUP_KEY_PREFIX = "hc_nav_group_";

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

// Each Business-Unit group's expand/collapse state, keyed by unit id.
// sessionStorage (not component state) is what survives OpsShell's
// per-page remount — same reasoning as useRestoredNavScroll above. Defaults
// to expanded the first time a group is seen whose active page is inside
// it (so navigating straight to e.g. /dashboard/restaurant/menu doesn't
// land on a collapsed group hiding the very page you're on); collapsed
// otherwise, and every later render just respects whatever the user last
// chose for that group.
function useNavGroupExpanded(groupId: string, defaultExpanded: boolean) {
  const storageKey = NAV_GROUP_KEY_PREFIX + groupId;
  const [expanded, setExpanded] = useState(() => {
    const saved = typeof window === "undefined" ? null : sessionStorage.getItem(storageKey);
    return saved === null ? defaultExpanded : saved === "1";
  });
  const toggle = () => {
    setExpanded((prev) => {
      const next = !prev;
      sessionStorage.setItem(storageKey, next ? "1" : "0");
      return next;
    });
  };
  return { expanded, toggle };
}

export function OpsShell({
  brand,
  role,
  items,
  children,
  accent = "primary",
  onSignOut,
  search = true,
  notifications = true,
  propertySwitcher = false,
  breadcrumbs,
}: {
  brand: string;
  role: string;
  items: Item[];
  children: ReactNode;
  accent?: "primary" | "ink";
  onSignOut?: () => void;
  // Search and notifications are both tenant/hotel-operations concepts —
  // Super Admin's console has neither (it manages tenants, not a single
  // hotel's reservations), so it opts out of both.
  search?: boolean;
  notifications?: boolean;
  // Opt-in, default off — PropertySwitcher calls usePropertyContext(),
  // which throws outside PropertyProvider. Every /dashboard page is
  // wrapped (dashboard.tsx, Phase C) so it's safe there; Super Admin's
  // platform.*.tsx pages render OpsShell outside that tree with their own
  // static SUPER_NAV, so they must never turn this on.
  propertySwitcher?: boolean;
  // Optional trail rendered above the page's own <h1> — establishes the
  // pattern (Phase C wires it into one representative flow) rather than
  // retrofitting it onto every one of the ~92 dashboard pages at once.
  breadcrumbs?: BreadcrumbEntry[];
}) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isDark = accent === "ink";
  const navScroll = useRestoredNavScroll();

  const brandMark = (
    <Link to="/" className="flex items-center gap-3" aria-label="Razzo Stay home">
      {brand === "Hospitality" ? (
        <>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground"><Building2 className="h-4 w-4" /></span>
          <span className="min-w-0 leading-tight">
            <span className="block font-display text-[17px] tracking-wide text-sidebar-foreground">RAZZO STAY</span>
            <span className="block text-[9px] font-semibold uppercase tracking-[0.14em] text-sidebar-primary">Hospitality Platform</span>
          </span>
        </>
      ) : (
        <span className="font-display text-xl tracking-wide text-sidebar-foreground">{brand}<span className="text-sidebar-primary">.</span>Core</span>
      )}
    </Link>
  );

  const signOutLink = onSignOut ? (
    <Button onClick={onSignOut} variant="ghost" className="w-full justify-start text-sidebar-foreground/70 hover:bg-white/10 hover:text-sidebar-foreground">
      <LogOut className="h-4 w-4" /> Sign out
    </Button>
  ) : (
    <Link to="/dashboard-login" className="flex items-center gap-2 text-sm text-sidebar-foreground/70 hover:text-sidebar-foreground">
      <LogOut className="h-4 w-4" /> Sign out
    </Link>
  );



  return (
    <div className={`min-h-screen ${isDark ? "bg-ink text-white" : "bg-background text-foreground"}`}>
      <div className="grid min-h-screen lg:grid-cols-[268px_minmax(0,1fr)]">
        {/* lg:sticky + lg:h-screen keep the sidebar pinned to the viewport
            independent of how far the main content scrolls — every
            dashboard page renders its own OpsShell instance (see
            dashboard.tsx), so without this the aside had no bounded height
            of its own and just scrolled away with the rest of the document,
            then visibly snapped back into view on every navigation. */}
        <aside
          className={`hidden lg:flex lg:sticky lg:top-0 lg:h-screen flex-col border-r ${
            isDark ? "border-white/10 bg-ink" : "border-sidebar-border bg-sidebar"
          }`}
        >
          <div className="border-b border-sidebar-border px-6 py-5">
            {brandMark}
            {/* wraps instead of truncating: the signed-in email is part of this label and used to be cut with an ellipsis */}
            <div title={role} className={`mt-4 break-all rounded-md px-3 py-2 text-[11px] font-medium uppercase leading-snug tracking-[0.1em] ${isDark ? "bg-white/5 text-white/60" : "bg-white/5 text-sidebar-foreground/60"}`}>{role}</div>
          </div>
          <nav ref={navScroll.ref} onScroll={navScroll.onScroll} className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
            <NavBody items={items} path={path} isDark={isDark} />
          </nav>
          <div className={`p-6 border-t ${isDark ? "border-white/10" : "border-sidebar-border"}`}>{signOutLink}</div>
        </aside>


        <div className="flex flex-col min-w-0">
          <header
            className={`sticky top-0 z-30 flex h-16 items-center gap-3 border-b px-4 sm:px-6 lg:px-8 ${
              isDark ? "border-white/10" : "border-hairline bg-card shadow-[var(--shadow-sm)]"
            }`}
          >
            {/* Mobile/tablet nav — the aside above is `hidden` below lg,
                so this is the only way to reach any other page on a phone
                without it, staff on a phone had literally no navigation at
                all. Uncontrolled Sheet: OpsShell fully remounts on every
                navigation (same reasoning as the sticky-aside comment
                above), so clicking a Link inside it closes the drawer for
                free — no open-state wiring needed. */}
            <Sheet>
              <SheetTrigger
                className={`shrink-0 -ml-1 grid h-9 w-9 place-items-center rounded-sm lg:hidden ${
                  isDark ? "text-white/80 hover:bg-white/10" : "text-subtle hover:bg-stone/60"
                }`}
                aria-label="Open navigation menu"
              >
                <Menu className="h-5 w-5" />
              </SheetTrigger>
              <SheetContent
                side="left"
                className={`flex w-72 flex-col gap-0 p-0 ${isDark ? "bg-ink text-white" : "bg-sidebar text-sidebar-foreground"}`}
              >
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <div className="p-8">
                  {brandMark}
                  <div className={`mt-1 text-[11px] tracking-[0.1em] uppercase ${isDark ? "text-white/50" : "text-sidebar-foreground/60"}`}>{role}</div>
                </div>
                <nav className="flex-1 space-y-1 overflow-y-auto px-4">
                  <NavBody items={items} path={path} isDark={isDark} />
                </nav>
                <div className={`border-t p-6 ${isDark ? "border-white/10" : "border-sidebar-border"}`}>{signOutLink}</div>

              </SheetContent>
            </Sheet>
            {search && <div className="min-w-0 flex-1"><HeaderSearch dark={isDark} /></div>}
            {!search && !propertySwitcher && <div className="flex-1" />}
            {propertySwitcher && (
              <div className="hidden flex-1 justify-end sm:flex">
                <PropertySwitcher />
              </div>
            )}
            {notifications && <NotificationBell dark={isDark} />}
            <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm ring-1 ring-inset ${isDark ? "bg-white/10 text-white ring-white/10" : "bg-primary-soft text-primary ring-primary/10"} font-sans font-semibold`} title={role}>
              {accountInitial(role)}
            </div>
          </header>
          {/* UX-1 — the desktop switcher above is hidden below the sm
              breakpoint; without this bar there was no way to see or change
              the current branch on a phone. */}
          {propertySwitcher && (
            <div className="flex justify-end border-b border-hairline bg-card px-4 py-2 empty:hidden sm:hidden">
              <PropertySwitcher />
            </div>
          )}
          <main className="container-page flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            {breadcrumbs && breadcrumbs.length > 0 && (
              <Breadcrumb className="mb-4">
                <BreadcrumbList>
                  {breadcrumbs.map((crumb, i) => (
                    <Fragment key={crumb.label}>
                      {i > 0 && <BreadcrumbSeparator />}
                      <BreadcrumbItem>
                        {crumb.to ? (
                          <BreadcrumbLink asChild>
                            <Link to={crumb.to}>{crumb.label}</Link>
                          </BreadcrumbLink>
                        ) : (
                          <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                        )}
                      </BreadcrumbItem>
                    </Fragment>
                  ))}
                </BreadcrumbList>
              </Breadcrumb>
            )}
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}

// UX-4 — the daily destinations, then the rest under a "More" disclosure. "More" opens by itself when the page
// you are on lives inside it, so the active page is never hidden; later toggles are remembered for the session.
// A menu with no secondary entries (other roles' shells, business units without Accommodation) renders exactly as before.
function NavBody({ items, path, isDark }: { items: Item[]; path: string; isDark: boolean }) {
  const primary = items.filter((it) => !it.secondary);
  const secondary = items.filter((it) => it.secondary);
  const activeInMore = secondary.some((it) => it.to === path);
  const { expanded, toggle } = useNavGroupExpanded("more", activeInMore);
  const open = expanded || activeInMore;
  return (
    <>
      <NavList items={primary} path={path} isDark={isDark} />
      {secondary.length > 0 && (
        <div className={primary.length > 0 ? "mt-4" : ""}>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            aria-controls="nav-more"
            className={`flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150 ${isDark ? "text-white/70 hover:bg-white/5" : "text-sidebar-foreground/70 hover:bg-white/5 hover:text-sidebar-foreground"}`}
          >
            <span className="flex-1 text-left">More</span>
            <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${open ? "" : "-rotate-90"}`} />
          </button>
          {open && (
            <div id="nav-more" className="mt-1 space-y-1">
              <NavList items={secondary} path={path} isDark={isDark} />
            </div>
          )}
        </div>
      )}
    </>
  );
}

// The nav-item list itself, shared verbatim between the desktop sticky
// aside and the mobile Sheet drawer — extracted so a future change to how
// items/sections/groups render only has to happen once.
function NavList({ items, path, isDark }: { items: Item[]; path: string; isDark: boolean }) {
  const rendered: ReactNode[] = [];
  let i = 0;
  while (i < items.length) {
    const it = items[i];
    const newSection = it.section && it.section !== items[i - 1]?.section;
    if (newSection) {
      rendered.push(
        <div
          key={`section-${it.section}-${i}`}
          className={`px-3 pb-1 text-[10px] font-semibold tracking-[0.12em] uppercase ${i === 0 ? "" : "mt-5"} ${
            isDark ? "text-white/40" : "text-text-muted"
          }`}
        >
          {it.section}
        </div>,
      );
    }

    if (it.group) {
      // Every Business-Unit-contributed item stays contiguous (unitEntries
      // in role-nav.tsx's flatMap keeps them together, and the section sort
      // is stable), so one pass collecting matching group ids is enough —
      // no need to scan the whole array per group.
      const groupId = it.group.id;
      const groupItems: typeof items = [];
      let j = i;
      while (j < items.length && items[j].group?.id === groupId) {
        groupItems.push(items[j]);
        j++;
      }
      rendered.push(<NavGroupBlock key={`group-${groupId}`} group={it.group} groupItems={groupItems} path={path} isDark={isDark} />);
      i = j;
      continue;
    }

    const active = path === it.to;
    rendered.push(
      <Link
        key={it.label}
        to={it.to}
        className={`flex min-h-10 items-center gap-3 rounded-md border-l-2 py-2 pl-3 pr-3 text-sm transition-colors duration-150 ${
          active
            ? isDark
              ? "border-l-[#C79A4B] bg-[#C79A4B]/15 text-[#F4E9D3]"
              : "border-l-sidebar-primary bg-sidebar-accent text-sidebar-accent-foreground font-medium"
            : isDark
              ? "border-l-transparent text-white/70 hover:bg-white/5"
              : "border-l-transparent text-sidebar-foreground/70 hover:bg-white/5 hover:text-sidebar-foreground"
        }`}
      >
        <span className={active && !isDark ? "text-sidebar-primary" : ""}>{it.icon}</span>

        <span>{it.label}</span>
      </Link>,
    );
    i++;
  }
  return <>{rendered}</>;
}

// A Business Unit's contributed pages collapsed under one clickable header
// instead of listing every page flat under "Operations" — Restaurant alone
// contributes 6 entries, and each further unit (Spa, Gym, ...) adds its
// own cluster on top, so flattening all of them stops being readable fast.
// Defaults open only when the currently active page is inside this group,
// so landing on e.g. /dashboard/restaurant/menu directly never hides the
// very page you're on; the user's later toggle choice persists across
// OpsShell's per-page remount via sessionStorage (useNavGroupExpanded).
function NavGroupBlock({ group, groupItems, path, isDark }: { group: NavGroup; groupItems: Item[]; path: string; isDark: boolean }) {
  const isActiveInGroup = groupItems.some((it) => it.to === path);
  const { expanded, toggle } = useNavGroupExpanded(group.id, isActiveInGroup);

  return (
    <div>
      <button
        onClick={toggle}
        className={`flex min-h-10 w-full items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150 ${
          isDark
            ? "text-white/70 hover:bg-white/5"
            : isActiveInGroup
              ? "text-sidebar-foreground font-medium hover:bg-white/5"
              : "text-sidebar-foreground/70 hover:bg-white/5 hover:text-sidebar-foreground"
        }`}
      >
        <span className={isActiveInGroup && !isDark ? "text-sidebar-primary" : ""}>{group.icon}</span>
        <span className="flex-1 text-left">{group.label}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${expanded ? "" : "-rotate-90"}`} />
      </button>
      {expanded && (
        <div className={`ml-4 mt-1 space-y-1 border-l pl-3 ${isDark ? "border-white/10" : "border-sidebar-border"}`}>
          {groupItems.map((it) => {
            const active = path === it.to;
            return (
              <Link
                key={it.label}
                to={it.to}
                 className={`flex min-h-9 items-center gap-3 rounded-md border-l-2 py-2 pl-2.5 pr-3 text-sm transition-colors duration-150 ${
                  active
                    ? isDark
                      ? "border-l-[#C79A4B] bg-[#C79A4B]/15 text-[#F4E9D3]"
                      : "border-l-sidebar-primary bg-sidebar-accent text-sidebar-accent-foreground font-medium"
                    : isDark
                      ? "border-l-transparent text-white/70 hover:bg-white/5"
                      : "border-l-transparent text-sidebar-foreground/70 hover:bg-white/5 hover:text-sidebar-foreground"
                }`}
              >
                <span className={active && !isDark ? "text-sidebar-primary" : ""}>{it.icon}</span>

                <span>{it.label}</span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function StatCard({ label, value, sub, tone = "default" }: { label: string; value: string; sub?: string; tone?: "default" | "primary" | "dark" }) {
  // A restrained neutral card for every tone — the metric earns attention
  // through a thin accent border and colored value, not a solid block of
  // fill color. A whole card painted primary/ink reads far "bigger" than
  // the same footprint with a quiet border, even at identical padding.
  const rule = tone === "primary" ? "bg-[var(--gradient-brass)]" : tone === "dark" ? "bg-primary" : "bg-hairline";
  const valueColor = tone === "primary" ? "text-primary" : tone === "dark" ? "text-ink" : "text-foreground";
  return (
    <div className="group relative min-h-28 overflow-hidden rounded-xl border border-hairline bg-card p-5 shadow-[var(--shadow-sm)] transition-all duration-200 hover:-translate-y-[1px] hover:border-border-strong hover:shadow-[var(--shadow-md)]">
      <span aria-hidden className={`absolute inset-x-0 top-0 h-[3px] ${rule}`} />
      <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted">{label}</div>
      <div className={`mt-2.5 font-display text-[34px] leading-none tracking-[0.01em] tabular-nums ${valueColor}`}>{value}</div>
      {sub && <div className="mt-2 text-xs text-text-muted">{sub}</div>}
    </div>
  );
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 max-w-full overflow-hidden rounded-xl border border-hairline bg-card shadow-[var(--shadow-sm)] transition-shadow duration-200 hover:shadow-[var(--shadow-md)]">
      <header className="flex min-h-14 items-center justify-between gap-3 border-b border-hairline bg-surface-secondary px-5 py-3">
        <h2 className="flex items-center gap-2.5 font-display text-lg leading-none tracking-[0.02em] text-ink">
          <span aria-hidden className="h-4 w-[3px] rounded-full bg-gold" />
          {title}
        </h2>
        {action}
      </header>
      <div>{children}</div>
    </section>
  );
}