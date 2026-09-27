import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { createTestTenant, createTestStaff, destroyTestTenant, type TestTenant } from "./testTenant.js";
import { listStaffSkills, addStaffSkill, removeStaffSkill } from "../../modules/staff/staffService.js";
import { listStaffCertifications, addStaffCertification } from "../../modules/staff/staffService.js";
import { listStaffAvailability, addStaffAvailability } from "../../modules/staff/staffService.js";
import { listWorkAssignments, syncWorkAssignmentForEntity, updateWorkAssignmentStatus } from "../../modules/workAssignments/workAssignmentService.js";

// Phase 1.1 Security Containment — C1 regression tests.
//
// Live-verified before this migration existed: relrowsecurity was FALSE
// and app_user had zero grants on work_assignments/staff_skills/
// staff_certifications/staff_availability/inventory_batches (see the
// Phase 1.1 report, section 6/18). These tests prove two things at once
// for each model: (1) a same-tenant caller can still read/write it
// (RLS+grants didn't just lock everyone out, which is what the *previous*
// bug already did in practice), and (2) a caller in a different tenant,
// even one holding the exact record id, cannot reach it — via the read
// path used in each model's own service function AND via a raw
// cross-tenant attempt that bypasses the service layer's own staffId
// scoping, to prove the protection is the RLS policy itself and not just
// the service function's where-clause.
describe("C1 — tenant isolation (work_assignments, staff_skills, staff_certifications, staff_availability)", () => {
  let tenantA: TestTenant;
  let tenantB: TestTenant;
  let staffA: string;
  let staffB: string;

  beforeAll(async () => {
    tenantA = await createTestTenant(1);
    tenantB = await createTestTenant(1);
    staffA = await createTestStaff(tenantA.tenantId, { primaryPropertyId: tenantA.propertyIds[0] });
    staffB = await createTestStaff(tenantB.tenantId, { primaryPropertyId: tenantB.propertyIds[0] });
  });

  afterAll(async () => {
    await destroyTestTenant(tenantA.tenantId);
    await destroyTestTenant(tenantB.tenantId);
  });

  it("staff_skills: tenant A cannot read tenant B's skill by id, even scoped to A's own staff", async () => {
    const skillB = await addStaffSkill(tenantB.tenantId, staffB, { name: "Mixology" }, tenantB.propertyIds[0]);

    // Service-level: tenant A listing tenant A's own staff never sees it.
    const listA = await listStaffSkills(tenantA.tenantId, staffA, tenantA.propertyIds[0]);
    expect(listA.find((s) => s.id === skillB.id)).toBeUndefined();

    // Raw RLS proof: running the exact same query AS tenant A's session
    // (app.current_tenant_id = tenant A) against tenant B's real skill id
    // returns nothing — the database itself is the boundary, not just the
    // staffId filter in the service function.
    const crossTenantRead = await withTenant(tenantA.tenantId, (tx) => tx.staffSkill.findFirst({ where: { id: skillB.id } }));
    expect(crossTenantRead).toBeNull();

    // Delete attempt from tenant A's context must not succeed either.
    await expect(removeStaffSkill(tenantA.tenantId, skillB.id, tenantA.propertyIds[0])).rejects.toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );
  });

  it("staff_skills: same-tenant read/write still works (RLS fix didn't just lock everyone out)", async () => {
    const skill = await addStaffSkill(tenantA.tenantId, staffA, { name: "First aid" }, tenantA.propertyIds[0]);
    const list = await listStaffSkills(tenantA.tenantId, staffA, tenantA.propertyIds[0]);
    expect(list.some((s) => s.id === skill.id)).toBe(true);
  });

  it("staff_certifications: tenant A cannot read or reach tenant B's certification", async () => {
    const certB = await addStaffCertification(tenantB.tenantId, staffB, { name: "Food handling" }, tenantB.propertyIds[0]);
    const listA = await listStaffCertifications(tenantA.tenantId, staffA, tenantA.propertyIds[0]);
    expect(listA.find((c) => c.id === certB.id)).toBeUndefined();

    const crossTenantRead = await withTenant(tenantA.tenantId, (tx) => tx.staffCertification.findFirst({ where: { id: certB.id } }));
    expect(crossTenantRead).toBeNull();
  });

  it("staff_availability: tenant A cannot read tenant B's availability window", async () => {
    const availB = await addStaffAvailability(
      tenantB.tenantId,
      staffB,
      { status: "ON_LEAVE", startDate: new Date("2026-10-01"), endDate: new Date("2026-10-05") },
      tenantB.propertyIds[0],
    );
    const listA = await listStaffAvailability(tenantA.tenantId, staffA, tenantA.propertyIds[0]);
    expect(listA.find((a) => a.id === availB.id)).toBeUndefined();

    const crossTenantRead = await withTenant(tenantA.tenantId, (tx) => tx.staffAvailability.findFirst({ where: { id: availB.id } }));
    expect(crossTenantRead).toBeNull();
  });

  it("work_assignments: tenant A cannot list, read, or update tenant B's assignment", async () => {
    const assignmentB = await withTenant(tenantB.tenantId, (tx) =>
      syncWorkAssignmentForEntity(tx, {
        tenantId: tenantB.tenantId,
        propertyId: tenantB.propertyIds[0],
        assignedEntityType: "TEST_ENTITY",
        assignedEntityId: "entity-b-1",
        staffId: staffB,
      }),
    );
    expect(assignmentB).not.toBeNull();

    const listA = await listWorkAssignments(tenantA.tenantId, {});
    expect(listA.find((w) => w.id === assignmentB!.id)).toBeUndefined();

    const crossTenantRead = await withTenant(tenantA.tenantId, (tx) => tx.workAssignment.findFirst({ where: { id: assignmentB!.id } }));
    expect(crossTenantRead).toBeNull();

    // UPDATE across tenants must 404 (P2025), not succeed and not leak
    // whether the row exists.
    await expect(updateWorkAssignmentStatus(tenantA.tenantId, assignmentB!.id, "IN_PROGRESS")).rejects.toBeInstanceOf(
      Prisma.PrismaClientKnownRequestError,
    );
  });

  it("work_assignments: same-tenant list still returns the assignment (RLS fix is additive, not a lockout)", async () => {
    const assignment = await withTenant(tenantA.tenantId, (tx) =>
      syncWorkAssignmentForEntity(tx, {
        tenantId: tenantA.tenantId,
        propertyId: tenantA.propertyIds[0],
        assignedEntityType: "TEST_ENTITY",
        assignedEntityId: "entity-a-1",
        staffId: staffA,
      }),
    );
    const list = await listWorkAssignments(tenantA.tenantId, {});
    expect(list.some((w) => w.id === assignment!.id)).toBe(true);
  });
});
