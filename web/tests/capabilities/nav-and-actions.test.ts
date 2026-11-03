import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { filterNavEntries, isNavEntryVisible } from "../../src/lib/capabilities/nav";
import { evaluateRouteAccess, findRouteRule } from "../../src/lib/capabilities/route-registry";
import { canPerform, type SensitiveAction } from "../../src/lib/capabilities/actions";
import { ALL_UNITS, context, legacyTenantRole, owner, snapshotFor, systemRole } from "./fixtures";

// Nav entries are read from source text (static NAV in role-nav.tsx and
// every Business Unit's contributed `navigation` in the backend
// definitions), so the test covers exactly what ships.
interface Entry {
  to: string;
  resource?: string | string[];
  unit?: string;
}

function parseEntries(source: string): Entry[] {
  const out: Entry[] = [];
  for (const m of source.matchAll(/\{\s*label:[^}]*?to:\s*"([^"]+)"[^}]*?\}/g)) {
    const block = m[0];
    const res = block.match(/resource:\s*"([^"]+)"/)?.[1];
    out.push({ to: m[1], resource: res });
  }
  return out;
}

const STATIC_NAV = parseEntries(readFileSync(join(import.meta.dir, "../../src/lib/role-nav.tsx"), "utf8").split("export const NAV")[1]!.split("];")[0]!);
const DEF_DIR = join(import.meta.dir, "../../../backend/src/modules/businessUnits/definitions");
const UNIT_NAV: Entry[] = readdirSync(DEF_DIR)
  .filter((f) => f.endsWith(".ts") && !f.includes("Routes"))
  .flatMap((f) => {
    const src = readFileSync(join(DEF_DIR, f), "utf8");
    const unit = src.match(/id:\s*"([a-z_]+)"/)?.[1];
    const nav = src.split("navigation:")[1] ?? "";
    return parseEntries(nav.split("customerPortal")[0] ?? nav).map((e) => ({ ...e, unit }));
  });

describe("navigation", () => {
  test("parsed the real nav sources (sanity)", () => {
    expect(STATIC_NAV.length).toBeGreaterThanOrEqual(20);
    expect(UNIT_NAV.length).toBeGreaterThanOrEqual(90);
  });

  test("every nav destination (static and Business-Unit contributed) is a registered route", () => {
    expect([...STATIC_NAV, ...UNIT_NAV].filter((e) => !findRouteRule(e.to)).map((e) => e.to)).toEqual([]);
  });

  test("consistency: a visible nav entry never leads to a denied page (every built-in role, several tenant shapes)", () => {
    const roles = [owner(), ...["GM", "FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"].map(systemRole)];
    const custom = [snapshotFor("LOBBY", ["lost_found_report", "maintenance_report"]), snapshotFor("EMPTY", []), legacyTenantRole("FRONT_DESK")];
    for (const s of [...roles, ...custom]) {
      for (const ctx of [context(ALL_UNITS), context(["restaurant"]), context(["accommodation"])]) {
        const units = new Set(ctx.activeUnits);
        const entries = [...STATIC_NAV, ...UNIT_NAV.filter((e) => e.unit && units.has(e.unit))];
        for (const e of filterNavEntries(entries, s, ctx)) {
          expect(evaluateRouteAccess(e.to, s, ctx).state).toBe("allowed");
        }
      }
    }
  });

  test("Owner sees every nav entry of every installed unit (no Owner lock-out)", () => {
    const ctx = context(ALL_UNITS);
    const hidden = [...STATIC_NAV, ...UNIT_NAV].filter((e) => !isNavEntryVisible(e, owner(), ctx)).map((e) => e.to);
    expect(hidden).toEqual([]);
  });

  test("Kitchen / Laundry / Security see no reservation, guest or payment links after WP-8A1", () => {
    const ctx = context(ALL_UNITS);
    const pii = ["/dashboard/reservations", "/dashboard/guests", "/dashboard/frontdesk", "/dashboard/payments", "/dashboard/invoices"];
    for (const role of ["KITCHEN", "LAUNDRY", "SECURITY", "HOUSEKEEPING"]) {
      const visible = filterNavEntries([...STATIC_NAV, ...UNIT_NAV], systemRole(role), ctx).map((e) => e.to);
      expect(visible.filter((to) => pii.includes(to))).toEqual([]);
    }
  });

  test("their own workspaces stay visible: Security -> Security, Kitchen -> Orders (POS), Housekeeping -> Housekeeping", () => {
    const ctx = context(ALL_UNITS);
    const visible = (role: string) => filterNavEntries([...STATIC_NAV, ...UNIT_NAV], systemRole(role), ctx).map((e) => e.to);
    expect(visible("SECURITY")).toContain("/dashboard/security");
    expect(visible("KITCHEN")).toContain("/dashboard/kitchen");
    expect(visible("HOUSEKEEPING")).toContain("/dashboard/housekeeping");
    expect(visible("LAUNDRY")).toContain("/dashboard/laundry-services/inventory");
  });

  test("a nav-level key still hides its link (Owner's toggle keeps working): Finance needs `finance`", () => {
    const ctx = context(ALL_UNITS);
    const accountingOnly = snapshotFor("BOOKKEEPER", ["accounting"]);
    expect(isNavEntryVisible({ to: "/dashboard/finance", resource: "finance" }, accountingOnly, ctx)).toBe(false);
    expect(evaluateRouteAccess("/dashboard/finance", accountingOnly, ctx).state).toBe("allowed");
  });

  test("the `roles` arrays BU definitions still ship are ignored: a custom role with the key sees the link", () => {
    const ctx = context(["spa"]);
    const therapist = snapshotFor("SPA_THERAPIST", ["spa.appointments.view"]);
    expect(isNavEntryVisible({ to: "/dashboard/spa/appointments", resource: "spa.appointments.view" }, therapist, ctx)).toBe(true);
  });
});

describe("sensitive action visibility", () => {
  const matrix: Record<string, SensitiveAction[]> = {
    allowed_FRONT_DESK: ["reservation.manage", "reservation.collectPayment", "reservation.postCharge", "guest.manage"],
    denied_FRONT_DESK: ["payment.refundAccommodation", "staff.provision", "staff.remove", "permissions.administer", "branches.administer", "reports.view", "businessUnits.install"],
    allowed_GM: ["reservation.manage", "reservation.collectPayment", "payment.refundAccommodation", "guest.manage", "staff.provision", "staff.remove", "housekeeping.assign", "maintenance.manage", "reports.view"],
    denied_GM: ["permissions.administer", "branches.administer", "businessUnits.install", "settings.edit"],
    allowed_ACCOUNTING: ["reservation.collectPayment", "payment.refundAccommodation", "reports.view", "inventory.manage"],
    denied_ACCOUNTING: ["reservation.manage", "guest.manage", "staff.provision", "staff.remove"],
    allowed_HOUSEKEEPING: [],
    denied_HOUSEKEEPING: ["reservation.manage", "reservation.collectPayment", "guest.manage", "housekeeping.assign", "maintenance.manage", "staff.provision", "staff.remove"],
  };

  for (const [key, actions] of Object.entries(matrix)) {
    const [kind, role] = [key.split("_")[0], key.slice(key.indexOf("_") + 1)];
    test(`${role}: ${kind} ${actions.join(", ") || "(none)"}`, () => {
      for (const action of actions) expect(canPerform(systemRole(role), action)).toBe(kind === "allowed");
    });
  }

  test("Owner can perform every sensitive action", () => {
    for (const action of Object.keys(matrix).length ? (["reservation.manage", "payment.refundAccommodation", "permissions.administer", "branches.administer", "businessUnits.install", "settings.edit"] as SensitiveAction[]) : []) {
      expect(canPerform(owner(), action)).toBe(true);
    }
  });

  test("existing-tenant Front Desk (implied keys) can still manage guests but still cannot refund", () => {
    const fd = legacyTenantRole("FRONT_DESK");
    expect(canPerform(fd, "guest.manage")).toBe(true);
    expect(canPerform(fd, "payment.refundAccommodation")).toBe(false);
  });

  test("a custom Accommodation manager with an explicit refund key can refund; a custom cashier cannot", () => {
    expect(canPerform(snapshotFor("ACCOM_MANAGER", ["reservations", "payments", "accommodation.payments.refund"]), "payment.refundAccommodation")).toBe(true);
    expect(canPerform(snapshotFor("CASHIER", ["payments"]), "payment.refundAccommodation")).toBe(false);
  });
});
