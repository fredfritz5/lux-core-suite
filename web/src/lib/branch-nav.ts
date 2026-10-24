import { unitsNavLabel } from "@/lib/accommodation-taxonomy";
import { TERMS } from "@/lib/terminology";

// UX-4 — the branch menu.
//
// The capability filter (lib/capabilities/nav.ts) has already decided what the signed-in user may open at the
// current property, including which Business Units are installed and which Accommodation models are on. This
// module only ARRANGES that list: the daily destinations first (at most eight), everything else under "More".
// It never adds an entry, so it cannot show a link the filter removed, and it removes nothing: every page that
// was reachable is still reachable from "More".

export interface BranchNavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
  section: string;
  group?: { id: string; label: string; icon: React.ReactNode };
  // True for entries shown under "More".
  secondary?: boolean;
}

interface Candidate {
  to: string;
  label?: string;
}

interface Slot {
  key: string;
  label: string;
  // The first candidate the user can see wins, so one slot serves several roles: the front desk and a manager
  // both get "Today", pointing at the page that suits them.
  candidates: Candidate[];
}

export const PRIMARY_SECTION = "Main";

// What may appear in a branch's menu at all. Portfolio pages and the organization-wide roles page leave the
// branch (opening one resets the property context to "all", or forwards to the portfolio), so they live in the
// Portfolio menu only; an Owner still reaches every one of them from there.
export function isBranchMenuItem(item: { section: string; to: string }): boolean {
  return item.section !== "Portfolio" && !item.to.startsWith("/dashboard/owner") && item.to !== "/dashboard/permissions";
}

export function primarySlots(activeModels: ReadonlySet<string> | null | undefined): Slot[] {
  return [
    // Managers see the property overview as "Today" (shifts, items needing attention); the front desk, who
    // cannot open it, gets the arrivals and departures page instead.
    { key: "today", label: TERMS.today, candidates: [{ to: "/dashboard/manage" }, { to: "/dashboard/frontdesk" }] },
    // Only appears for a manager, whose "Today" is the overview: the check-in and check-out page stays one click away.
    { key: "front-desk", label: "Front Desk", candidates: [{ to: "/dashboard/frontdesk" }] },
    { key: "bookings", label: TERMS.bookings, candidates: [{ to: "/dashboard/reservations" }] },
    { key: "units", label: unitsNavLabel(activeModels), candidates: [{ to: "/dashboard/accommodation/units" }] },
    { key: "prices", label: TERMS.prices, candidates: [{ to: "/dashboard/accommodation/rates" }] },
    { key: "guests", label: TERMS.guests, candidates: [{ to: "/dashboard/guests" }] },
    { key: "housekeeping", label: TERMS.housekeeping, candidates: [{ to: "/dashboard/housekeeping" }] },
    { key: "payments", label: TERMS.payments, candidates: [{ to: "/dashboard/payments" }, { to: "/dashboard/accounting", label: "Accounting" }] },
    { key: "reports", label: TERMS.reports, candidates: [{ to: "/dashboard/accommodation/reports" }, { to: "/dashboard/reports" }] },
  ];
}

// `items` is the capability-filtered list in its normal order. Returns the primary entries (in slot order),
// then every remaining entry marked secondary. Slots whose pages the user cannot open are simply absent.
export function arrangeBranchNav<T extends BranchNavItem>(items: T[], activeModels: ReadonlySet<string> | null | undefined): T[] {
  const byPath = new Map<string, T>();
  for (const item of items) if (!byPath.has(item.to)) byPath.set(item.to, item);

  const used = new Set<T>();
  const primary: T[] = [];
  for (const slot of primarySlots(activeModels)) {
    for (const candidate of slot.candidates) {
      const found = byPath.get(candidate.to);
      if (!found || used.has(found)) continue;
      used.add(found);
      primary.push({ ...found, label: candidate.label ?? slot.label, section: PRIMARY_SECTION, group: undefined, secondary: false });
      break;
    }
  }

  // Everything else keeps its own section heading (Branch, Operations, Finance, Management) inside "More".
  const rest = items.filter((item) => !used.has(item)).map((item) => ({ ...item, secondary: true }));

  return [...primary, ...rest];
}
