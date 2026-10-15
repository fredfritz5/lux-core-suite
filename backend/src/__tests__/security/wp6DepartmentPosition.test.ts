import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  listDepartments,
  createDepartment,
  updateDepartment,
  DepartmentBranchAccessDeniedError,
  DepartmentNameConflictError,
} from "../../modules/organization/departmentService.js";
import {
  listPositions,
  createPosition,
  updatePosition,
  PositionBranchAccessDeniedError,
  PositionNameConflictError,
  PositionDepartmentPropertyMismatchError,
} from "../../modules/organization/positionService.js";
import {
  assignPosition,
  endAssignment,
  listCurrentAssignments,
  listAssignmentHistory,
  PositionInactiveError,
  AssignmentAlreadyEndedError,
} from "../../modules/organization/positionAssignmentService.js";
import { PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { prisma } from "../../shared/db/prisma.js";
import { grantSystemAccess } from "../../modules/staff/staffService.js";
import { authenticate, validateSession } from "../../modules/auth/authService.js";
import { updateStaffStatus } from "../../modules/staff/staffService.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";

// WP-6 (2026-09-27) — real-database tests, same discipline as every
// other suite in this program: no mocked Prisma client, real RLS, real
// tenants, cleaned up afterward.
const PASSWORD = "wp6Password123";

function uniqueName(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

describe("WP-6 — Department/Position organizational foundation", () => {
  let tenant: TestTenant;

  beforeAll(async () => {
    tenant = await createTestTenant(2);
  });

  afterAll(async () => {
    await destroyTestTenant(tenant.tenantId);
  });

  describe("Department", () => {
    it("Case 1/2 — create a valid property-scoped department, lists within correct scope", async () => {
      const name = uniqueName("Front Office");
      const dept = await createDepartment(tenant.tenantId, { name }, tenant.propertyIds[0], false);
      expect(dept.propertyId).toBe(tenant.propertyIds[0]);

      const listedRestricted = await listDepartments(tenant.tenantId, tenant.propertyIds[0], false);
      expect(listedRestricted.some((d) => d.id === dept.id)).toBe(true);

      const listedOtherProperty = await listDepartments(tenant.tenantId, tenant.propertyIds[1], false);
      expect(listedOtherProperty.some((d) => d.id === dept.id)).toBe(false);
    });

    it("Case 9 — a shared (tenant-wide) department is visible from every property", async () => {
      const name = uniqueName("Finance");
      const dept = await createDepartment(tenant.tenantId, { name, propertyId: null }, undefined, true);
      expect(dept.propertyId).toBeNull();

      const fromPropertyA = await listDepartments(tenant.tenantId, tenant.propertyIds[0], false);
      const fromPropertyB = await listDepartments(tenant.tenantId, tenant.propertyIds[1], false);
      expect(fromPropertyA.some((d) => d.id === dept.id)).toBe(true);
      expect(fromPropertyB.some((d) => d.id === dept.id)).toBe(true);
    });

    it("a restricted actor cannot create a tenant-wide department or one outside their own branch", async () => {
      await expect(createDepartment(tenant.tenantId, { name: uniqueName("HR"), propertyId: null }, tenant.propertyIds[0], false)).rejects.toBeInstanceOf(
        DepartmentBranchAccessDeniedError,
      );
      await expect(
        createDepartment(tenant.tenantId, { name: uniqueName("HR"), propertyId: tenant.propertyIds[1] }, tenant.propertyIds[0], false),
      ).rejects.toBeInstanceOf(DepartmentBranchAccessDeniedError);
    });

    it("Case 3/4 — update and deactivate a department", async () => {
      const dept = await createDepartment(tenant.tenantId, { name: uniqueName("Housekeeping") }, tenant.propertyIds[0], false);
      const updated = await updateDepartment(tenant.tenantId, dept.id, { description: "Rooms & turnover" }, tenant.propertyIds[0], false);
      expect(updated.description).toBe("Rooms & turnover");

      const deactivated = await updateDepartment(tenant.tenantId, dept.id, { isActive: false }, tenant.propertyIds[0], false);
      expect(deactivated.isActive).toBe(false);
    });

    it("Case 5 — duplicate department name in the same scope is rejected", async () => {
      const name = uniqueName("Security");
      await createDepartment(tenant.tenantId, { name }, tenant.propertyIds[0], false);
      await expect(createDepartment(tenant.tenantId, { name }, tenant.propertyIds[0], false)).rejects.toBeInstanceOf(DepartmentNameConflictError);
    });

    it("Case 8 — cross-property management is denied", async () => {
      const dept = await createDepartment(tenant.tenantId, { name: uniqueName("Maintenance") }, tenant.propertyIds[1], false);
      await expect(updateDepartment(tenant.tenantId, dept.id, { description: "x" }, tenant.propertyIds[0], false)).rejects.toBeInstanceOf(
        PropertyMismatchError,
      );
    });

    it("Case 6/7 — cross-tenant read and mutation are denied", async () => {
      const otherTenant = await createTestTenant(1);
      const dept = await createDepartment(otherTenant.tenantId, { name: uniqueName("Other Tenant Dept") }, otherTenant.propertyIds[0], false);

      const listedFromThisTenant = await listDepartments(tenant.tenantId, undefined, true);
      expect(listedFromThisTenant.some((d) => d.id === dept.id)).toBe(false);

      // findFirst inside updateDepartment scopes by tenantId — a
      // cross-tenant id is simply not found under this tenant's RLS
      // context, the same shape every other WP's cross-tenant test uses.
      await expect(updateDepartment(tenant.tenantId, dept.id, { description: "hijack" }, undefined, true)).rejects.toThrow();

      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000);
  });

  describe("Position", () => {
    it("Case 10/11 — create a valid position, list it", async () => {
      const name = uniqueName("Front Desk Agent");
      const pos = await createPosition(tenant.tenantId, { name, defaultBusinessUnitId: "accommodation" }, tenant.propertyIds[0], false);
      const listed = await listPositions(tenant.tenantId, tenant.propertyIds[0], false);
      expect(listed.some((p) => p.id === pos.id)).toBe(true);
    });

    it("Case 12/13 — update and deactivate a position", async () => {
      const pos = await createPosition(tenant.tenantId, { name: uniqueName("Room Attendant") }, tenant.propertyIds[0], false);
      const updated = await updatePosition(tenant.tenantId, pos.id, { description: "Cleans rooms" }, tenant.propertyIds[0], false);
      expect(updated.description).toBe("Cleans rooms");
      const deactivated = await updatePosition(tenant.tenantId, pos.id, { isActive: false }, tenant.propertyIds[0], false);
      expect(deactivated.isActive).toBe(false);
    });

    it("Case 14 — duplicate position name in the same scope is rejected", async () => {
      const name = uniqueName("Cashier");
      await createPosition(tenant.tenantId, { name }, tenant.propertyIds[0], false);
      await expect(createPosition(tenant.tenantId, { name }, tenant.propertyIds[0], false)).rejects.toBeInstanceOf(PositionNameConflictError);
    });

    it("Case 15/16 — cross-tenant read/mutation denied", async () => {
      const otherTenant = await createTestTenant(1);
      const pos = await createPosition(otherTenant.tenantId, { name: uniqueName("Other Tenant Position") }, otherTenant.propertyIds[0], false);

      const listedFromThisTenant = await listPositions(tenant.tenantId, undefined, true);
      expect(listedFromThisTenant.some((p) => p.id === pos.id)).toBe(false);
      await expect(updatePosition(tenant.tenantId, pos.id, { description: "hijack" }, undefined, true)).rejects.toThrow();

      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000);

    it("Case 17 — cross-property management denied", async () => {
      const pos = await createPosition(tenant.tenantId, { name: uniqueName("Concierge") }, tenant.propertyIds[1], false);
      await expect(updatePosition(tenant.tenantId, pos.id, { description: "x" }, tenant.propertyIds[0], false)).rejects.toBeInstanceOf(
        PropertyMismatchError,
      );
    });

    it("Case 18 — a property-specific position cannot point at a department scoped to a different property", async () => {
      const deptA = await createDepartment(tenant.tenantId, { name: uniqueName("Dept A") }, tenant.propertyIds[0], false);
      await expect(
        createPosition(tenant.tenantId, { name: uniqueName("Mismatched Position"), departmentId: deptA.id, propertyId: tenant.propertyIds[1] }, undefined, true),
      ).rejects.toBeInstanceOf(PositionDepartmentPropertyMismatchError);
    });
  });

  describe("Staff position assignment", () => {
    it("Case 19 — assign a valid position to a staff member", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const pos = await createPosition(tenant.tenantId, { name: uniqueName("Reservations Agent") }, tenant.propertyIds[0], false);

      const assignment = await assignPosition(tenant.tenantId, { staffId, positionId: pos.id }, tenant.propertyIds[0]);
      expect(assignment.assignmentType).toBe("PRIMARY");
      expect(assignment.effectiveTo).toBeNull();

      const current = await listCurrentAssignments(tenant.tenantId, staffId, tenant.propertyIds[0]);
      expect(current).toHaveLength(1);
      expect(current[0].positionId).toBe(pos.id);
    });

    it("Case 20/21 — incompatible tenant/property assignment denied", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const pos = await createPosition(tenant.tenantId, { name: uniqueName("Wrong Branch Position") }, tenant.propertyIds[1], false);
      await expect(assignPosition(tenant.tenantId, { staffId, positionId: pos.id }, tenant.propertyIds[0])).rejects.toBeInstanceOf(PropertyMismatchError);

      const otherTenant = await createTestTenant(1);
      const otherPos = await createPosition(otherTenant.tenantId, { name: uniqueName("Other Tenant Position") }, otherTenant.propertyIds[0], false);
      await expect(assignPosition(tenant.tenantId, { staffId, positionId: otherPos.id }, tenant.propertyIds[0])).rejects.toThrow();
      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000);

    it("Case 22 — an inactive position cannot receive a new assignment", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const pos = await createPosition(tenant.tenantId, { name: uniqueName("Retired Role") }, tenant.propertyIds[0], false);
      await updatePosition(tenant.tenantId, pos.id, { isActive: false }, tenant.propertyIds[0], false);
      await expect(assignPosition(tenant.tenantId, { staffId, positionId: pos.id }, tenant.propertyIds[0])).rejects.toBeInstanceOf(PositionInactiveError);
    });

    it("Case 23/24 — a second PRIMARY assignment closes the first, preserving history", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const posA = await createPosition(tenant.tenantId, { name: uniqueName("Front Desk Agent A") }, tenant.propertyIds[0], false);
      const posB = await createPosition(tenant.tenantId, { name: uniqueName("Front Office Manager B") }, tenant.propertyIds[0], false);

      const first = await assignPosition(tenant.tenantId, { staffId, positionId: posA.id }, tenant.propertyIds[0]);
      const second = await assignPosition(tenant.tenantId, { staffId, positionId: posB.id }, tenant.propertyIds[0]);

      const current = await listCurrentAssignments(tenant.tenantId, staffId, tenant.propertyIds[0]);
      expect(current).toHaveLength(1);
      expect(current[0].id).toBe(second.id);

      const history = await listAssignmentHistory(tenant.tenantId, staffId, tenant.propertyIds[0]);
      expect(history).toHaveLength(2);
      const closedFirst = history.find((h) => h.id === first.id);
      expect(closedFirst?.effectiveTo).not.toBeNull();
    });

    it("Case 25 — multiple/acting position semantics: PRIMARY + ADDITIONAL + ACTING coexist", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const primaryPos = await createPosition(tenant.tenantId, { name: uniqueName("Front Desk Agent") }, tenant.propertyIds[0], false);
      const additionalPos = await createPosition(tenant.tenantId, { name: uniqueName("Reservations") }, tenant.propertyIds[0], false);
      const actingPos = await createPosition(tenant.tenantId, { name: uniqueName("Acting Supervisor") }, tenant.propertyIds[0], false);

      await assignPosition(tenant.tenantId, { staffId, positionId: primaryPos.id, assignmentType: "PRIMARY" }, tenant.propertyIds[0]);
      await assignPosition(tenant.tenantId, { staffId, positionId: additionalPos.id, assignmentType: "ADDITIONAL" }, tenant.propertyIds[0]);
      await assignPosition(tenant.tenantId, { staffId, positionId: actingPos.id, assignmentType: "ACTING" }, tenant.propertyIds[0]);

      const current = await listCurrentAssignments(tenant.tenantId, staffId, tenant.propertyIds[0]);
      expect(current).toHaveLength(3);
      expect(new Set(current.map((c) => c.assignmentType))).toEqual(new Set(["PRIMARY", "ADDITIONAL", "ACTING"]));
    });

    it("Case 26 — a staff member with no assignments at all still works normally", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const current = await listCurrentAssignments(tenant.tenantId, staffId, tenant.propertyIds[0]);
      expect(current).toEqual([]);
    });

    it("ending an assignment closes it; ending it twice is rejected", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const pos = await createPosition(tenant.tenantId, { name: uniqueName("Bartender") }, tenant.propertyIds[0], false);
      const assignment = await assignPosition(tenant.tenantId, { staffId, positionId: pos.id, assignmentType: "ADDITIONAL" }, tenant.propertyIds[0]);

      const ended = await endAssignment(tenant.tenantId, assignment.id, tenant.propertyIds[0]);
      expect(ended.effectiveTo).not.toBeNull();
      await expect(endAssignment(tenant.tenantId, assignment.id, tenant.propertyIds[0])).rejects.toBeInstanceOf(AssignmentAlreadyEndedError);
    });
  });

  describe("Composability — Phase 2 §7/D5", () => {
    it("Case — one Staff record holds three positions with a single User account (Mary's example)", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const frontDesk = await createPosition(tenant.tenantId, { name: uniqueName("Front Desk Agent") }, tenant.propertyIds[0], false);
      const reservations = await createPosition(tenant.tenantId, { name: uniqueName("Reservations Agent") }, tenant.propertyIds[0], false);
      const cashier = await createPosition(tenant.tenantId, { name: uniqueName("Cashier") }, tenant.propertyIds[0], false);

      await assignPosition(tenant.tenantId, { staffId, positionId: frontDesk.id, assignmentType: "PRIMARY" }, tenant.propertyIds[0]);
      await assignPosition(tenant.tenantId, { staffId, positionId: reservations.id, assignmentType: "ADDITIONAL" }, tenant.propertyIds[0]);
      await assignPosition(tenant.tenantId, { staffId, positionId: cashier.id, assignmentType: "ADDITIONAL" }, tenant.propertyIds[0]);

      const staffCount = await withTenant(tenant.tenantId, (tx) => tx.staff.count({ where: { id: staffId } }));
      expect(staffCount).toBe(1); // one Staff record throughout — no duplicate accounts created

      const current = await listCurrentAssignments(tenant.tenantId, staffId, tenant.propertyIds[0]);
      expect(current).toHaveLength(3);
    });

    it("Case 32 — a Staff member with no User account can still hold Department/Position assignments", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] }); // no userId passed — login-less
      const pos = await createPosition(tenant.tenantId, { name: uniqueName("Storekeeper") }, tenant.propertyIds[0], false);

      const assignment = await assignPosition(tenant.tenantId, { staffId, positionId: pos.id }, tenant.propertyIds[0]);
      expect(assignment.staffId).toBe(staffId);

      const staffRow = await withTenant(tenant.tenantId, (tx) => tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { userId: true } }));
      expect(staffRow.userId).toBeNull();
    });
  });

  describe("Position/Department does not grant authority — the core WP-6 invariant", () => {
    it("Case 33 — assigning Position = Accountant does not touch User.role or grant accounting access", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      const staffId = await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
      const userBefore = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });

      const accountantPosition = await createPosition(tenant.tenantId, { name: uniqueName("Accountant") }, tenant.propertyIds[0], false);
      await assignPosition(tenant.tenantId, { staffId, positionId: accountantPosition.id }, tenant.propertyIds[0]);

      const userAfter = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });
      expect(userAfter.role).toBe(userBefore.role);
      expect(userAfter.role).toBe("FRONT_DESK"); // still whatever it was — never silently became "ACCOUNTING"
    });

    it("Case 34 — placing Staff in a Finance department does not grant financial permissions", async () => {
      const userId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      const staffId = await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });

      const financeDept = await createDepartment(tenant.tenantId, { name: uniqueName("Finance"), propertyId: null }, undefined, true);
      const accountantPos = await createPosition(
        tenant.tenantId,
        { name: uniqueName("Finance Staff"), departmentId: financeDept.id },
        tenant.propertyIds[0],
        false,
      );
      await assignPosition(tenant.tenantId, { staffId, positionId: accountantPos.id }, tenant.propertyIds[0]);

      const userAfter = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true } });
      expect(userAfter.role).toBe("FRONT_DESK");
    });
  });

  describe("WP-1/WP-4 regression — Department/Position presence does not break provisioning/session lifecycle", () => {
    it("Case 35 — grantSystemAccess remains atomic, login succeeds, termination revokes session, all with a Position assigned", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const pos = await createPosition(tenant.tenantId, { name: uniqueName("Night Auditor") }, tenant.propertyIds[0], false);
      await assignPosition(tenant.tenantId, { staffId, positionId: pos.id }, tenant.propertyIds[0]);

      const email = uniqueName("wp6-grant") + "@example.test";
      // WP-8A1 — grantSystemAccess now requires the server-resolved actor
      // (grant ceiling); this WP-6 regression provisions as the Owner.
      const ownerUserId = await createTestUser(tenant.tenantId, "OWNER");
      await createTestStaff(tenant.tenantId, { userId: ownerUserId, primaryPropertyId: null });
      const ownerActor = { userId: ownerUserId, role: "OWNER", unrestricted: true, ownPropertyId: null };
      const user = await grantSystemAccess(tenant.tenantId, staffId, { email, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor);

      const { sessionId } = await authenticate(email, PASSWORD);
      expect(await validateSession(tenant.tenantId, sessionId, user.id)).toBe(true);

      await updateStaffStatus(tenant.tenantId, staffId, "TERMINATED", tenant.propertyIds[0]);
      expect(await validateSession(tenant.tenantId, sessionId, user.id)).toBe(false);

      // The Position assignment itself is untouched by termination — WP-6
      // organizational history is not an authorization mechanism, so it
      // has no reason to be cleared when access is revoked.
      const history = await listAssignmentHistory(tenant.tenantId, staffId, tenant.propertyIds[0]);
      expect(history).toHaveLength(1);
    });
  });

  describe("RLS — real cross-tenant Postgres proof", () => {
    it("a department/position id belonging to another tenant cannot be read via direct query under this tenant's RLS context", async () => {
      const otherTenant = await createTestTenant(1);
      const otherDept = await createDepartment(otherTenant.tenantId, { name: uniqueName("Cross RLS Dept") }, otherTenant.propertyIds[0], false);
      const otherPos = await createPosition(otherTenant.tenantId, { name: uniqueName("Cross RLS Position") }, otherTenant.propertyIds[0], false);

      const foundDept = await withTenant(tenant.tenantId, (tx) => tx.department.findUnique({ where: { id: otherDept.id } }));
      const foundPos = await withTenant(tenant.tenantId, (tx) => tx.position.findUnique({ where: { id: otherPos.id } }));
      expect(foundDept).toBeNull();
      expect(foundPos).toBeNull();

      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000);
  });
});
