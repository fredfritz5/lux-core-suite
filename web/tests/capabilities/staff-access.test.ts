import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  EMPTY_FILTER,
  FILTER_ALL,
  FILTER_NONE,
  filterStaff,
  grantBlockedReason,
  summarizeRoleAccess,
  unitFilterOptions,
  validateGrantForm,
} from "../../src/lib/staff-access";
import { evaluateRouteAccess } from "../../src/lib/capabilities/route-registry";
import type { Staff } from "../../src/lib/api/types";
import { DEFAULT_ROLE_RESOURCES, context, owner, systemRole } from "./fixtures";
import { expandEffectiveResources } from "../../../backend/src/modules/permissions/permissionCatalog";

const SRC = join(import.meta.dir, "../../src");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

function person(id: string, over: Partial<Staff> = {}): Staff {
  return {
    id,
    fullName: `Person ${id}`,
    employeeNumber: null,
    jobTitle: null,
    phone: null,
    email: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    hireDate: null,
    employmentStatus: "ACTIVE",
    managerId: null,
    primaryPropertyId: null,
    primaryBusinessUnitId: null,
    responsibilities: [],
    user: null,
    ...over,
  };
}

// Two branches: A runs Accommodation + Restaurant, B is Restaurant-only.
const staff: Staff[] = [
  person("1", { fullName: "Amina Front", primaryPropertyId: "A", primaryBusinessUnitId: "accommodation", user: { id: "u1", email: "amina@x.test", role: "FRONT_DESK" } }),
  person("2", { fullName: "Brian Chef", primaryPropertyId: "B", primaryBusinessUnitId: "restaurant", user: { id: "u2", email: "brian@x.test", role: "KITCHEN" } }),
  person("3", { fullName: "Carol Waiter", primaryPropertyId: "B", primaryBusinessUnitId: "restaurant" }),
  person("4", { fullName: "Dan Floating", user: { id: "u4", email: "dan@x.test", role: "BRANCH_MANAGER" } }),
  person("5", { fullName: "Eve Former", primaryPropertyId: "A", employmentStatus: "TERMINATED" }),
];
const units = { A: ["accommodation", "restaurant"], B: ["restaurant"] };
const ids = (list: Staff[]) => list.map((s) => s.id);

describe("Staff & Permissions — unified directory filters", () => {
  test("no filter lists every person in every branch and unit", () => {
    expect(ids(filterStaff(staff, EMPTY_FILTER))).toEqual(["1", "2", "3", "4", "5"]);
  });

  test("branch, unit, role, login and status filters combine", () => {
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, branch: "B" }))).toEqual(["2", "3"]);
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, branch: FILTER_NONE }))).toEqual(["4"]);
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, unit: "restaurant" }))).toEqual(["2", "3"]);
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, unit: FILTER_NONE }))).toEqual(["4", "5"]);
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, role: "KITCHEN" }))).toEqual(["2"]);
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, role: FILTER_NONE }))).toEqual(["3", "5"]);
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, status: "TERMINATED" }))).toEqual(["5"]);
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, branch: "B", role: FILTER_NONE }))).toEqual(["3"]);
    expect(ids(filterStaff(staff, { ...EMPTY_FILTER, search: "brian@" }))).toEqual(["2"]);
  });

  test("unit filter offers only units that really exist: a Restaurant-only branch never offers Accommodation", () => {
    expect(unitFilterOptions(staff, units, "B")).toEqual(["restaurant"]);
    expect(unitFilterOptions(staff, units, FILTER_ALL)).toEqual(["accommodation", "restaurant"]);
    expect(unitFilterOptions([], { R: ["restaurant"] }, FILTER_ALL)).toEqual(["restaurant"]);
    // A person still assigned to a unit that is no longer active stays findable.
    const legacy = [person("9", { primaryPropertyId: "B", primaryBusinessUnitId: "spa" })];
    expect(unitFilterOptions(legacy, units, "B")).toEqual(["restaurant", "spa"]);
  });
});

describe("Staff & Permissions — what a role can do at a person's branch", () => {
  const frontDesk = [...expandEffectiveResources(DEFAULT_ROLE_RESOURCES.FRONT_DESK)];

  test("at a hotel branch Accommodation keys take effect", () => {
    const s = summarizeRoleAccess(frontDesk, new Set(["accommodation", "restaurant"]));
    expect(s.inactiveCount).toBe(0);
    expect(s.applies.some((g) => g.unitId === "accommodation")).toBe(true);
    expect(s.applies[0].unitId).toBeNull(); // platform keys first
  });

  test("at a Restaurant-only branch Accommodation keys are reported as having no effect, never as access", () => {
    const s = summarizeRoleAccess(frontDesk, new Set(["restaurant"]));
    expect(s.applies.some((g) => g.unitId === "accommodation")).toBe(false);
    expect(s.inactive.map((g) => g.unitId)).toEqual(["accommodation"]);
    expect(s.appliesCount + s.inactiveCount).toBe(frontDesk.length);
  });

  test("unknown branch units: nothing is classified as inactive", () => {
    expect(summarizeRoleAccess(frontDesk, null).inactiveCount).toBe(0);
  });
});

describe("Staff & Permissions — granting a login", () => {
  test("a login that the server would refuse everywhere is blocked in the UI first", () => {
    expect(grantBlockedReason(person("x"), 2)).toContain("Assign this person to a branch first");
    expect(grantBlockedReason(person("x"), 1)).toBeUndefined(); // single branch resolves automatically
    expect(grantBlockedReason(person("x", { primaryPropertyId: "A" }), 2)).toBeUndefined();
    expect(grantBlockedReason(person("x", { primaryPropertyId: "A", employmentStatus: "TERMINATED" }), 2)).toContain("Terminated");
    expect(grantBlockedReason(staff[0], 2)).toContain("already has a login");
  });

  test("every invalid field gets its own inline message (no silent no-op)", () => {
    expect(validateGrantForm({ email: "", password: "", role: "" })).toEqual({
      email: expect.any(String),
      password: expect.any(String),
      role: expect.any(String),
    });
    expect(validateGrantForm({ email: " a@b.co ", password: "12345678", role: "GM" })).toEqual({});
    expect(validateGrantForm({ email: "a@b", password: "12345678", role: "GM" }).email).toBeDefined();
  });

  test("the grant form shows inline and server errors, not only toasts", () => {
    const page = read("routes/dashboard.owner.staff.tsx");
    expect(page).toContain('role="alert"');
    expect(page).toContain("setServerError(message)");
    expect(page).toContain("validateGrantForm");
    // Bypass roles (Owner / AI service) are never offered.
    expect(page).toContain("filter((r) => !r.bypasses)");
  });

  test("the toast container is mounted once at the app root", () => {
    const root = read("routes/__root.tsx");
    expect(root).toContain("<Toaster");
  });
});

describe("Staff & Permissions — one workspace, same authority", () => {
  test("the old permissions URL forwards to the Roles tab; the grid is reused, not rebuilt", () => {
    const redirect = read("routes/dashboard.permissions.tsx");
    expect(redirect).toContain('<Navigate to="/dashboard/owner/staff" search={{ tab: "roles" }} replace />');
    expect(redirect).toContain("useRequireAuth(");
    const page = read("routes/dashboard.owner.staff.tsx");
    expect(page).toContain("<PermissionGrid");
    expect(page).toContain("<RoleManager");
    expect(page).toContain("getRoleCatalog");
  });

  test("route access is unchanged: Owner only, GM and frontline roles denied", () => {
    const hotel = context(["accommodation", "restaurant"]);
    expect(evaluateRouteAccess("/dashboard/owner/staff", owner(), hotel).state).toBe("allowed");
    for (const role of ["GM", "FRONT_DESK", "HOUSEKEEPING", "ACCOUNTING"]) {
      expect(evaluateRouteAccess("/dashboard/owner/staff", systemRole(role), hotel).state).toBe("denied");
      expect(evaluateRouteAccess("/dashboard/permissions", systemRole(role), hotel).state).toBe("denied");
    }
  });

  test("entering a branch is offered from the Portfolio's first screen and from each branch card", () => {
    const portfolio = read("routes/dashboard.owner.index.tsx");
    expect(portfolio).toContain("<EnterBranchControl");
    expect(portfolio).toContain("propertySwitcher");
    expect(portfolio).toContain("landingForBranch");
    const branches = read("routes/dashboard.properties.tsx");
    expect(branches).toContain('useHasDerived("platform.portfolio")');
    expect(branches).toContain("Enter branch");
  });
});
