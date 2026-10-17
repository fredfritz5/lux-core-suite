import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isNavEntryVisible } from "../../src/lib/capabilities/nav";
import { evaluateRouteAccess } from "../../src/lib/capabilities/route-registry";
import { ALL_UNITS, context, legacyTenantRole, owner, snapshotFor, systemRole } from "./fixtures";

// WP-8B — the audit viewer is a capability (`audit.view`), not a role name.
// UX only: GET /audit-logs enforces the same key and decides the scope.
const AUDIT_PATH = "/dashboard/audit";
const allUnits = context(ALL_UNITS);
const auditNav = { to: AUDIT_PATH, resource: "audit.view" };

describe("WP-8B audit log access (capability-based)", () => {
  test("Owner and a new-tenant GM can open the audit log and see it in the nav", () => {
    for (const snap of [owner(), systemRole("GM")]) {
      expect(evaluateRouteAccess(AUDIT_PATH, snap, allUnits).state).toBe("allowed");
      expect(isNavEntryVisible(auditNav, snap, allUnits)).toBe(true);
    }
  });

  test("operational roles do not get audit access by default", () => {
    for (const role of ["FRONT_DESK", "HOUSEKEEPING", "KITCHEN", "LAUNDRY", "SECURITY", "ACCOUNTING"]) {
      const snap = systemRole(role);
      expect(evaluateRouteAccess(AUDIT_PATH, snap, allUnits)).toMatchObject({ state: "denied", reason: "permission", missing: ["audit.view"] });
      expect(isNavEntryVisible(auditNav, snap, allUnits)).toBe(false);
    }
  });

  test("an existing tenant's GM gains nothing silently (no legacy implication)", () => {
    expect(evaluateRouteAccess(AUDIT_PATH, legacyTenantRole("GM"), allUnits)).toMatchObject({ state: "denied", reason: "permission" });
  });

  test("an explicitly granted custom role can open it", () => {
    expect(evaluateRouteAccess(AUDIT_PATH, snapshotFor("AUDITOR", ["audit.view"]), allUnits).state).toBe("allowed");
  });

  test("the nav entry is gated on audit.view and the page exposes no write call", () => {
    const nav = readFileSync(join(import.meta.dir, "../../src/lib/role-nav.tsx"), "utf8");
    expect(nav).toMatch(/to:\s*"\/dashboard\/audit"[^}]*resource:\s*"audit\.view"/);
    const client = readFileSync(join(import.meta.dir, "../../src/lib/api/audit.ts"), "utf8");
    expect(client).not.toMatch(/api\.(post|put|patch|delete)\(/);
  });
});
