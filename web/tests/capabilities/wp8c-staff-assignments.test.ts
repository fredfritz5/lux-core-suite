import { describe, expect, test } from "bun:test";
import type { StaffRoleAssignment } from "../../src/lib/api/staff";
import {
  assignableRoles,
  assignmentFormBlockedReason,
  assignmentScopeLabel,
  splitAssignments,
  unitChoicesForBranch,
} from "../../src/lib/staff-role-assignments";

const row = (over: Partial<StaffRoleAssignment>): StaffRoleAssignment => ({
  id: "a",
  roleKey: "CASHIER",
  propertyId: "P1",
  businessUnitId: null,
  status: "ACTIVE",
  source: "MANUAL",
  reason: null,
  grantedByUserId: null,
  grantedAt: "2026-10-01T00:00:00Z",
  revokedAt: null,
  revokedByUserId: null,
  revokeReason: null,
  ...over,
});

describe("WP-8C staff role assignment helpers", () => {
  test("active and history are separated; history is newest-revoked first", () => {
    const { active, history } = splitAssignments([
      row({ id: "1" }),
      row({ id: "2", status: "REVOKED", revokedAt: "2026-10-02T00:00:00Z" }),
      row({ id: "3", status: "REVOKED", revokedAt: "2026-10-05T00:00:00Z" }),
    ]);
    expect(active.map((a) => a.id)).toEqual(["1"]);
    expect(history.map((a) => a.id)).toEqual(["3", "2"]);
  });

  test("unit choices are limited to the units active at the chosen branch", () => {
    const m = { P1: ["restaurant", "bar"], P2: ["accommodation"] };
    expect(unitChoicesForBranch(m, "P1")).toEqual(["bar", "restaurant"]);
    expect(unitChoicesForBranch(m, "P2")).toEqual(["accommodation"]);
    expect(unitChoicesForBranch(m, undefined)).toEqual([]);
    expect(unitChoicesForBranch(m, "P9")).toEqual([]);
  });

  test("bypass roles are never offered; an already-held role at the same branch is not offered again", () => {
    const roles = [
      { key: "OWNER", name: "Owner", isSystem: true, bypasses: true },
      { key: "CASHIER", name: "Cashier", isSystem: false, bypasses: false },
      { key: "WAITER", name: "Waiter", isSystem: false, bypasses: false },
    ];
    const held = [row({ roleKey: "CASHIER", propertyId: "P1" })];
    expect(assignableRoles(roles, { active: held, propertyId: "P1" }).map((r) => r.key)).toEqual(["WAITER"]);
    // The same role at a DIFFERENT branch is a different assignment and stays offered.
    expect(
      assignableRoles(roles, { active: held, propertyId: "P2" })
        .map((r) => r.key)
        .sort(),
    ).toEqual(["CASHIER", "WAITER"]);
  });

  test("scope label tells the truth about unit limits", () => {
    expect(assignmentScopeLabel({ businessUnitId: "bar" }, (id) => id.toUpperCase())).toBe("BAR only");
    expect(assignmentScopeLabel({ businessUnitId: null }, (id) => id)).toBe("Every unit this role allows");
  });

  test("the form is blocked for yourself, for a person without a login and for terminated staff", () => {
    expect(assignmentFormBlockedReason({ hasLogin: true, terminated: false, isSelf: true })).toMatch(/own access/);
    expect(assignmentFormBlockedReason({ hasLogin: false, terminated: false, isSelf: false })).toMatch(/no login/);
    expect(assignmentFormBlockedReason({ hasLogin: true, terminated: true, isSelf: false })).toMatch(/terminated/);
    expect(assignmentFormBlockedReason({ hasLogin: true, terminated: false, isSelf: false })).toBeNull();
  });
});
