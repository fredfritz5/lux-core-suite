import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getNav } from "../../src/lib/role-nav";
import { arrangeBranchNav, isBranchMenuItem, primarySlots } from "../../src/lib/branch-nav";
import { MODEL_LABEL, MODEL_SHORT_LABEL, MODEL_ORDER, unitsNavLabel } from "../../src/lib/accommodation-taxonomy";
import { TERMS } from "../../src/lib/terminology";
import { evaluateRouteAccess } from "../../src/lib/capabilities/route-registry";
import { context, owner, systemRole } from "../capabilities/fixtures";
import { accommodationUnit } from "./accommodation-nav-fixture";

// UX-4 — the branch menu: arranged by what the person does every day, never by what they merely may open.

const src = (rel: string) => readFileSync(join(import.meta.dir, "../../src", rel), "utf8");
const menu = (snap: ReturnType<typeof owner>, models: string[] = ["HOTEL_LODGE"], units: string[] = ["accommodation"]) => {
  const ctx = context(units, { activeAccommodationModels: new Set(models) });
  // The hook drops the Portfolio section inside a branch; do the same here.
  const items = getNav(snap, ctx, units.includes("accommodation") ? [accommodationUnit()] : []).filter(isBranchMenuItem);
  return { ctx, items, arranged: arrangeBranchNav(items, ctx.activeAccommodationModels) };
};
const primary = (m: { arranged: { label: string; secondary?: boolean }[] }) => m.arranged.filter((i) => !i.secondary).map((i) => i.label);
const ALL_ROLES = () => [owner(), systemRole("GM"), systemRole("FRONT_DESK"), systemRole("HOUSEKEEPING"), systemRole("ACCOUNTING")];

describe("navigation by role", () => {
  test("Owner and General Manager get the daily destinations, nine at most", () => {
    for (const snap of [owner(), systemRole("GM")]) {
      expect(primary(menu(snap))).toEqual(["Today", "Front Desk", "Bookings", "Rooms", "Prices", "Guests", "Housekeeping", "Payments", "Reports"]);
    }
  });
  test("Front Desk: Today is the arrivals page, with no Housekeeping or Reports and no duplicate Front Desk", () => {
    const m = menu(systemRole("FRONT_DESK"));
    expect(m.arranged.find((i) => i.label === "Today")?.to).toBe("/dashboard/frontdesk");
    const labels = primary(m);
    expect(labels).not.toContain("Housekeeping");
    expect(labels).not.toContain("Reports");
    expect(labels).not.toContain("Front Desk");
  });
  test("Housekeeping: the housekeeping work, no prices, payments, bookings or guests", () => {
    const labels = primary(menu(systemRole("HOUSEKEEPING")));
    expect(labels).toContain("Housekeeping");
    for (const hidden of ["Prices", "Payments", "Reports", "Bookings", "Guests"]) expect(labels).not.toContain(hidden);
  });
  test("Accounting: money and reports, no housekeeping or bookings", () => {
    const labels = primary(menu(systemRole("ACCOUNTING")));
    expect(labels).toContain("Payments");
    expect(labels).toContain("Reports");
    for (const hidden of ["Housekeeping", "Bookings", "Today"]) expect(labels).not.toContain(hidden);
  });
  test("every entry is something the person can open: arranging adds nothing the capability filter removed", () => {
    for (const snap of ALL_ROLES()) {
      const m = menu(snap);
      const allowed = new Set(m.items.map((i) => i.to));
      for (const item of m.arranged) {
        expect(allowed.has(item.to)).toBe(true);
        expect(evaluateRouteAccess(item.to, snap, m.ctx).state).toBe("allowed");
      }
    }
  });
  test("nothing is lost: every page that was reachable is still in the menu, under More if not a daily destination", () => {
    for (const snap of ALL_ROLES()) {
      const m = menu(snap);
      expect(new Set(m.arranged.map((i) => i.to))).toEqual(new Set(m.items.map((i) => i.to)));
    }
  });
  test("a manager's long menu becomes a short one with the rest under More", () => {
    const m = menu(owner());
    expect(m.items.length).toBeGreaterThan(30);
    expect(m.arranged.filter((i) => !i.secondary).length).toBeLessThanOrEqual(9);
    const more = m.arranged.filter((i) => i.secondary).map((i) => i.to);
    expect(more.length).toBe(m.items.length - 9);
    // Staff, buildings, settings and other advanced pages are still reachable.
    for (const path of ["/dashboard/accommodation/buildings", "/dashboard/settings", "/dashboard/staff"]) expect(more).toContain(path);
  });
});

describe("navigation by installed Business Unit", () => {
  test("a business without Accommodation gets no Accommodation entries", () => {
    const paths = menu(owner(), [], ["spa"]).items.map((i) => i.to);
    for (const path of ["/dashboard/frontdesk", "/dashboard/reservations", "/dashboard/housekeeping", "/dashboard/accommodation/units"]) expect(paths).not.toContain(path);
  });
  test("the hook only rearranges when Accommodation is installed (other units keep their grouped menu)", () => {
    const nav = src("lib/role-nav.tsx");
    expect(nav).toContain('(units ?? []).some((u) => u.id === "accommodation")');
    expect(nav).toContain("arrangeBranchNav(branchItems, context.activeAccommodationModels)");
  });
});

describe("navigation by enabled Accommodation models", () => {
  test("Hotel / Lodge only: Rooms, with Front Desk and Bookings", () => {
    const labels = primary(menu(owner(), ["HOTEL_LODGE"]));
    expect(labels).toContain("Rooms");
    expect(labels).toContain("Bookings");
    expect(labels).toContain("Front Desk");
  });
  test("apartment-style models only: Apartments, and no hotel Front Desk or Bookings that would lead nowhere", () => {
    const m = menu(owner(), ["SHORT_STAY_RENTAL"]);
    const labels = primary(m);
    expect(labels).toContain("Apartments");
    expect(labels).not.toContain("Bookings");
    expect(labels).not.toContain("Front Desk");
    expect(m.arranged.map((i) => i.to)).not.toContain("/dashboard/frontdesk");
  });
  test("several models together: the shared inventory is one entry called Units", () => {
    const labels = primary(menu(owner(), ["HOTEL_LODGE", "SERVICED_APARTMENT"]));
    expect(labels.filter((l) => l === "Units")).toHaveLength(1);
    expect(labels).toContain("Bookings");
  });
  test("unit-list wording", () => {
    expect(unitsNavLabel(null)).toBe("Rooms");
    expect(unitsNavLabel(new Set(["HOTEL_LODGE"]))).toBe("Rooms");
    expect(unitsNavLabel(new Set(["SHORT_STAY_RENTAL", "EXTENDED_STAY"]))).toBe("Apartments");
    expect(unitsNavLabel(new Set(["RESIDENTIAL_RENTAL"]))).toBe("Units");
    expect(unitsNavLabel(new Set(["HOTEL_LODGE", "RESIDENTIAL_RENTAL"]))).toBe("Units");
  });
  test("there are never more than nine daily slots", () => {
    expect(primarySlots(null).length).toBeLessThanOrEqual(9);
  });
});

describe("terminology", () => {
  test("the five operating models carry the approved names", () => {
    expect(MODEL_LABEL).toEqual({
      HOTEL_LODGE: "Hotel / Lodge",
      SHORT_STAY_RENTAL: "Short-Stay Rental",
      SERVICED_APARTMENT: "Serviced Apartment",
      EXTENDED_STAY: "Extended Stay",
      RESIDENTIAL_RENTAL: "Residential Rental",
    });
    expect(MODEL_ORDER).toHaveLength(5);
    expect(Object.keys(MODEL_SHORT_LABEL)).toEqual([...MODEL_ORDER]);
  });
  test("the server catalogue uses the same names, so only labels changed and enum values did not", () => {
    const server = readFileSync(join(import.meta.dir, "../../../backend/src/modules/accommodation/accommodationModels.ts"), "utf8");
    for (const label of Object.values(MODEL_LABEL)) expect(server).toContain(`label: "${label}"`);
    expect(server).toContain("HOTEL_LODGE");
  });
  test("plain words replace the technical ones on ordinary screens", () => {
    expect(TERMS.eligibility).toBe("Where this unit can be rented");
    expect(TERMS.prices).toBe("Prices");
    expect(TERMS.guestBill).toBe("Guest bill");
    expect(TERMS.businessDefaults).toBe("Business defaults");
    expect(TERMS.thisPropertyOnly).toBe("This property only");
    expect(src("components/accommodation/InventorySectionNav.tsx")).toContain("Where this unit can be rented");
    expect(src("lib/role-nav.tsx")).not.toContain("Pricing & Rate Plans");
    expect(src("routes/dashboard.invoices.tsx")).not.toContain("Folios ·");
    for (const file of ["components/accommodation/OperatingModelsSheet.tsx", "routes/dashboard.owner.accommodation.tsx", "components/accommodation/AccommodationWorkspace.tsx"]) {
      const text = src(file);
      expect(text).not.toContain("Organization default");
      expect(text).not.toContain("Branch override");
    }
  });
  test("internal identifiers and routes are unchanged", () => {
    expect(src("lib/api/types.ts")).toContain("HOTEL_LODGE");
    expect(src("lib/capabilities/route-registry.ts")).toContain('"/dashboard/accommodation/eligibility"');
    expect(src("lib/capabilities/route-registry.ts")).toContain('"/dashboard/accommodation/rates"');
  });
});

describe("property context and the shell", () => {
  test("the More disclosure keeps the active page visible and is keyboard operable", () => {
    const shell = src("components/ops/OpsShell.tsx");
    expect(shell).toContain("const open = expanded || activeInMore;");
    expect(shell).toContain("aria-expanded={open}");
    expect(shell).toContain('type="button"');
  });
  test("portfolio pages never appear in a branch menu, because opening one resets the property context to all", () => {
    const nav = src("lib/role-nav.tsx");
    expect(nav).toContain("items.filter(isBranchMenuItem)");
    expect(isBranchMenuItem({ section: "Business Units", to: "/dashboard/permissions" })).toBe(false);
    expect(isBranchMenuItem({ section: "Business Units", to: "/dashboard/owner/analytics" })).toBe(false);
    expect(isBranchMenuItem({ section: "Branch", to: "/dashboard/accommodation/rates" })).toBe(true);
    expect(nav).toContain('"/dashboard/owner/analytics",');
    for (const snap of ALL_ROLES()) {
      for (const item of menu(snap).arranged) expect(item.to.startsWith("/dashboard/owner")).toBe(false);
    }
  });
  test("portfolio view returns only portfolio entries before any branch arrangement", () => {
    const nav = src("lib/role-nav.tsx");
    expect(nav).toContain("portfolioPaths.has(item.to)");
    expect(nav.indexOf("portfolioPaths.has(item.to)")).toBeLessThan(nav.indexOf("arrangeBranchNav(branchItems"));
  });
});
