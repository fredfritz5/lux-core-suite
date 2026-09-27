import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { getUserBranchScope } from "../../shared/http/propertyContext.js";
import { createStaff, updateStaff, BranchReassignmentDeniedError } from "../../modules/staff/staffService.js";
import { createTestTenant, createTestUser, createTestStaff, destroyTestTenant, type TestTenant } from "./testTenant.js";

// Phase 1.1 Security Containment — C2 regression tests, covering the test
// matrix in the phase brief (cases A-J) against the actual
// getUserBranchScope/updateStaff/createStaff source, not mocks.
describe("C2 — branch authorization", () => {
  describe("getUserBranchScope", () => {
    let multi: TestTenant;
    let single: TestTenant;

    beforeAll(async () => {
      multi = await createTestTenant(2); // Case F/G: ambiguous, no safe auto-resolve.
      single = await createTestTenant(1); // Auto-resolve case: exactly one branch.
    });

    afterAll(async () => {
      await destroyTestTenant(multi.tenantId);
      await destroyTestTenant(single.tenantId);
    });

    it("Case H — OWNER is UNRESTRICTED regardless of Staff assignment (explicit bypass, not null-branch)", async () => {
      const ownerUserId = await createTestUser(multi.tenantId, "OWNER");
      const scope = await getUserBranchScope({ tenantId: multi.tenantId, userId: ownerUserId, role: "OWNER" });
      expect(scope.kind).toBe("UNRESTRICTED");
      expect(scope.restricted).toBe(false);
    });

    it("Case A/B — Staff with a real primaryPropertyId is restricted to exactly that branch", async () => {
      const userId = await createTestUser(multi.tenantId, "FRONT_DESK");
      await createTestStaff(multi.tenantId, { userId, primaryPropertyId: multi.propertyIds[0] });
      const scope = await getUserBranchScope({ tenantId: multi.tenantId, userId, role: "FRONT_DESK" });
      expect(scope.kind).toBe("OWN_BRANCH");
      expect(scope.ownPropertyId).toBe(multi.propertyIds[0]);
    });

    it("Case G — Staff with a null branch in a multi-property tenant is NO_ACCESS, not unrestricted (was: risk-pass in the audit)", async () => {
      const userId = await createTestUser(multi.tenantId, "HOUSEKEEPING");
      await createTestStaff(multi.tenantId, { userId, primaryPropertyId: null });
      const scope = await getUserBranchScope({ tenantId: multi.tenantId, userId, role: "HOUSEKEEPING" });
      expect(scope.kind).toBe("NO_ACCESS");
    });

    it("Case F — a User with no Staff record at all, in a multi-property tenant, is NO_ACCESS (was: risk-pass in the audit)", async () => {
      const userId = await createTestUser(multi.tenantId, "ACCOUNTING");
      const scope = await getUserBranchScope({ tenantId: multi.tenantId, userId, role: "ACCOUNTING" });
      expect(scope.kind).toBe("NO_ACCESS");
    });

    it("single-property tenant: null-branch Staff auto-resolves to the one existing branch (not a wildcard — the only candidate)", async () => {
      const userId = await createTestUser(single.tenantId, "HOUSEKEEPING");
      await createTestStaff(single.tenantId, { userId, primaryPropertyId: null });
      const scope = await getUserBranchScope({ tenantId: single.tenantId, userId, role: "HOUSEKEEPING" });
      expect(scope.kind).toBe("OWN_BRANCH");
      expect(scope.ownPropertyId).toBe(single.propertyIds[0]);
    });

    it("single-property tenant: User with no Staff record also auto-resolves (same unambiguous-candidate reasoning)", async () => {
      const userId = await createTestUser(single.tenantId, "SECURITY");
      const scope = await getUserBranchScope({ tenantId: single.tenantId, userId, role: "SECURITY" });
      expect(scope.kind).toBe("OWN_BRANCH");
      expect(scope.ownPropertyId).toBe(single.propertyIds[0]);
    });
  });

  describe("updateStaff — branch reassignment authorization", () => {
    let tenant: TestTenant;

    beforeAll(async () => {
      tenant = await createTestTenant(2);
    });

    afterAll(async () => {
      await destroyTestTenant(tenant.tenantId);
    });

    it("Case C — a branch-limited actor cannot move another staff member to a branch they don't administer", async () => {
      const targetStaffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      await expect(
        updateStaff(
          tenant.tenantId,
          targetStaffId,
          { primaryPropertyId: tenant.propertyIds[1] },
          tenant.propertyIds[0], // actor's own context/branch
          false, // actor is restricted, not Owner/AI_SERVICE
        ),
      ).rejects.toBeInstanceOf(BranchReassignmentDeniedError);
    });

    it("Case E — a branch-limited actor cannot clear another staff member's branch to null", async () => {
      const targetStaffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      await expect(
        updateStaff(tenant.tenantId, targetStaffId, { primaryPropertyId: null }, tenant.propertyIds[0], false),
      ).rejects.toBeInstanceOf(BranchReassignmentDeniedError);
    });

    it("Case D/J — a branch-limited actor cannot clear their own branch assignment (self-edit escalation)", async () => {
      const selfUserId = await createTestUser(tenant.tenantId, "FRONT_DESK");
      const selfStaffId = await createTestStaff(tenant.tenantId, { userId: selfUserId, primaryPropertyId: tenant.propertyIds[0] });
      await expect(
        updateStaff(tenant.tenantId, selfStaffId, { primaryPropertyId: null }, tenant.propertyIds[0], false),
      ).rejects.toBeInstanceOf(BranchReassignmentDeniedError);
    });

    it("Case A — a branch-limited actor CAN update a staff member within their own branch (no reassignment requested)", async () => {
      const targetStaffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const updated = await updateStaff(tenant.tenantId, targetStaffId, { jobTitle: "Shift Lead" }, tenant.propertyIds[0], false);
      expect(updated.jobTitle).toBe("Shift Lead");
    });

    it("Case B — a branch-limited actor cannot even reach a staff member in a different branch (existing-record check)", async () => {
      const targetStaffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[1] });
      await expect(
        updateStaff(tenant.tenantId, targetStaffId, { jobTitle: "Manager" }, tenant.propertyIds[0], false),
      ).rejects.toThrow();
    });

    it("Case H — an unrestricted actor (Owner) CAN move a staff member across branches", async () => {
      const targetStaffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const updated = await updateStaff(
        tenant.tenantId,
        targetStaffId,
        { primaryPropertyId: tenant.propertyIds[1] },
        undefined, // Owner with no explicit branch filter selected — tenant-wide context
        true, // actorUnrestricted
      );
      expect(updated.primaryPropertyId).toBe(tenant.propertyIds[1]);
    });
  });

  describe("createStaff — branch assignment on creation", () => {
    let tenant: TestTenant;

    beforeAll(async () => {
      tenant = await createTestTenant(2);
    });

    afterAll(async () => {
      await destroyTestTenant(tenant.tenantId);
    });

    it("a branch-limited actor creating a staff member with no primaryPropertyId gets forced to the actor's own branch", async () => {
      const created = await createStaff(tenant.tenantId, { fullName: "New Hire" }, tenant.propertyIds[0], false);
      expect(created.primaryPropertyId).toBe(tenant.propertyIds[0]);
    });

    it("a branch-limited actor cannot plant a new staff member in a different branch", async () => {
      let caught: unknown;
      try {
        await createStaff(tenant.tenantId, { fullName: "Planted Hire", primaryPropertyId: tenant.propertyIds[1] }, tenant.propertyIds[0], false);
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeDefined();
      expect((caught as Error).constructor.name).toBe("BranchReassignmentDeniedError");
    });

    it("an unrestricted actor (Owner) can create a staff member in any branch, or none", async () => {
      const created = await createStaff(tenant.tenantId, { fullName: "Portfolio Hire" }, undefined, true);
      expect(created.primaryPropertyId).toBeNull();
    });
  });
});
