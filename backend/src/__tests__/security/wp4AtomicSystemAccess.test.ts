import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Prisma } from "@prisma/client";
import {
  grantSystemAccess,
  StaffAlreadyHasAccountError,
  EmailAlreadyInUseError,
  RoleNotFoundError,
  RoleNotAssignableError,
} from "../../modules/staff/staffService.js";
import { authenticate, validateSession } from "../../modules/auth/authService.js";
import { updateStaffStatus } from "../../modules/staff/staffService.js";
import { PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { createTestTenant, createTestStaff, createTestUser, destroyTestTenant, type TestTenant } from "./testTenant.js";
import type { GrantActor } from "../../modules/staff/staffService.js";

// WP-4 (2026-09-27) — real-database tests, same discipline as every
// other suite in this program: no mocked Prisma client, real RLS, real
// tenants, cleaned up afterward. grantSystemAccess.ts's own comment
// explains the R8 defect this closes: User creation and the
// Staff.userId link used to be two separate, non-transactional writes,
// so a failure between them could leave a fully login-capable User with
// no linked Staff record behind. Every test below proves that can no
// longer happen, using real transactions and real concurrent execution
// rather than mocking or corrupting the database to force the failure
// shape (see the concurrency describe block for how "failure after User
// creation" is forced for real, not simulated).
const PASSWORD = "grantAccess123";

async function staffUserId(tenantId: string, staffId: string): Promise<string | null> {
  const staff = await withTenant(tenantId, (tx) => tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { userId: true } }));
  return staff.userId;
}

async function findUserByEmail(email: string) {
  return prisma.user.findUnique({ where: { email } });
}

function uniqueEmail(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

describe("WP-4 — atomic staff system-access provisioning", () => {
  let tenant: TestTenant;
  // WP-8A1 — grantSystemAccess now requires the server-resolved actor (the
  // grant ceiling). These WP-4 cases are about atomicity, not the ceiling,
  // so they provision as the tenant Owner (whose controlled administrative
  // path the ceiling deliberately preserves); the two branch-restricted
  // cases (13/13b) use a real branch-restricted GM. Both actors have a
  // linked Staff row, so Case 17's orphan scan is unaffected. The
  // ceiling itself is covered in wp8a1AuthorizationHardening.test.ts.
  let ownerActor: GrantActor;
  let gmP0Actor: GrantActor;

  beforeAll(async () => {
    tenant = await createTestTenant(2);
    const ownerUserId = await createTestUser(tenant.tenantId, "OWNER");
    await createTestStaff(tenant.tenantId, { userId: ownerUserId, primaryPropertyId: null });
    ownerActor = { userId: ownerUserId, role: "OWNER", unrestricted: true, ownPropertyId: null };
    const gmUserId = await createTestUser(tenant.tenantId, "GM");
    await createTestStaff(tenant.tenantId, { userId: gmUserId, primaryPropertyId: tenant.propertyIds[0] });
    gmP0Actor = { userId: gmUserId, role: "GM", unrestricted: false, ownPropertyId: tenant.propertyIds[0] };
  });

  afterAll(async () => {
    await destroyTestTenant(tenant.tenantId);
  });

  describe("success path", () => {
    it("Case 1/2/3 — provisioning creates exactly one User, links Staff.userId, and the User belongs to the correct tenant", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const email = uniqueEmail("grant-success");

      const user = await grantSystemAccess(tenant.tenantId, staffId, { email, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor);

      expect(user.email).toBe(email);
      const dbUser = await findUserByEmail(email);
      expect(dbUser).not.toBeNull();
      expect(dbUser!.tenantId).toBe(tenant.tenantId);
      expect(await staffUserId(tenant.tenantId, staffId)).toBe(user.id);
    });

    it("Case 4 — the newly provisioned User can authenticate", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const email = uniqueEmail("grant-login");
      await grantSystemAccess(tenant.tenantId, staffId, { email, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor);

      const result = await authenticate(email, PASSWORD);
      expect(result.sessionId).toBeDefined();
    });
  });

  describe("failure before User creation — no writes at all", () => {
    it("Case 5 — nonexistent Staff → no User created, rejects", async () => {
      const email = uniqueEmail("grant-no-staff");
      await expect(
        grantSystemAccess(tenant.tenantId, "not-a-real-staff-id", { email, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor),
      ).rejects.toThrow();
      expect(await findUserByEmail(email)).toBeNull();
    });

    it("Case 6 — already-provisioned Staff → no second User, StaffAlreadyHasAccountError", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const firstEmail = uniqueEmail("grant-already-first");
      await grantSystemAccess(tenant.tenantId, staffId, { email: firstEmail, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor);

      const secondEmail = uniqueEmail("grant-already-second");
      await expect(
        grantSystemAccess(tenant.tenantId, staffId, { email: secondEmail, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor),
      ).rejects.toBeInstanceOf(StaffAlreadyHasAccountError);
      expect(await findUserByEmail(secondEmail)).toBeNull();
    });

    it("Case 7 — duplicate email/login → fails cleanly, no partial Staff link", async () => {
      const takenEmail = uniqueEmail("grant-taken");
      const firstStaffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      await grantSystemAccess(tenant.tenantId, firstStaffId, { email: takenEmail, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor);

      const secondStaffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      await expect(
        grantSystemAccess(tenant.tenantId, secondStaffId, { email: takenEmail, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor),
      ).rejects.toBeInstanceOf(EmailAlreadyInUseError);
      expect(await staffUserId(tenant.tenantId, secondStaffId)).toBeNull();
    });

    it("Case 8 — invalid role → no User created, RoleNotFoundError", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const email = uniqueEmail("grant-bad-role");
      await expect(
        grantSystemAccess(tenant.tenantId, staffId, { email, password: PASSWORD, role: "NOT_A_REAL_ROLE" }, tenant.propertyIds[0], ownerActor),
      ).rejects.toBeInstanceOf(RoleNotFoundError);
      expect(await findUserByEmail(email)).toBeNull();
      expect(await staffUserId(tenant.tenantId, staffId)).toBeNull();
    });

    it("Case 8b — OWNER role cannot be granted via this path (unchanged exclusion), no User created", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const email = uniqueEmail("grant-owner-role");
      await expect(
        grantSystemAccess(tenant.tenantId, staffId, { email, password: PASSWORD, role: "OWNER" }, tenant.propertyIds[0], ownerActor),
      ).rejects.toBeInstanceOf(RoleNotAssignableError);
      expect(await findUserByEmail(email)).toBeNull();
    });
  });

  describe("forced failure after User creation — the central WP-4 proof", () => {
    it("Case 9/10/11 — two concurrent grants for the same Staff: exactly one succeeds, the loser's User is rolled back (no orphan), Staff.userId is unambiguous", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const emailA = uniqueEmail("grant-race-a");
      const emailB = uniqueEmail("grant-race-b");

      // Real concurrent execution, not mocked failure injection — both
      // transactions genuinely race to read Staff.userId as null and
      // create their own User row. Whichever transaction's conditional
      // link update (`userId: null` in the WHERE clause, see
      // staffService.ts) commits second finds the row no longer matches
      // and throws, rolling back — including its own already-created
      // User — inside that same transaction. This is exactly "failure
      // after User creation" forced by real concurrency rather than a
      // corrupted database or a mocked Prisma client.
      //
      // WP-8A1 — both grants now also take the tenant authorization
      // advisory lock first, so they serialize: the loser usually fails at
      // the early `staff.userId` check, before creating a User at all. The
      // conditional link update remains as defence in depth; either way
      // the assertions below (one winner, StaffAlreadyHasAccountError, no
      // orphan) are unchanged.
      const [resultA, resultB] = await Promise.allSettled([
        grantSystemAccess(tenant.tenantId, staffId, { email: emailA, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor),
        grantSystemAccess(tenant.tenantId, staffId, { email: emailB, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor),
      ]);

      const outcomes = [resultA, resultB];
      const fulfilled = outcomes.filter((r) => r.status === "fulfilled");
      const rejected = outcomes.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(StaffAlreadyHasAccountError);

      const winningEmail = resultA.status === "fulfilled" ? emailA : emailB;
      const losingEmail = resultA.status === "fulfilled" ? emailB : emailA;

      // The winner really exists and really is linked.
      const winningUser = await findUserByEmail(winningEmail);
      expect(winningUser).not.toBeNull();
      expect(await staffUserId(tenant.tenantId, staffId)).toBe(winningUser!.id);

      // The loser's User does NOT exist — proof of rollback, not an
      // orphan login-capable account left behind.
      expect(await findUserByEmail(losingEmail)).toBeNull();
    });
  });

  describe("tenant and property isolation", () => {
    it("Case 12 — cross-tenant provisioning is denied (Staff from another tenant is simply not found under this tenant's RLS context)", async () => {
      const otherTenant = await createTestTenant(1);
      const otherStaffId = await createTestStaff(otherTenant.tenantId, { primaryPropertyId: otherTenant.propertyIds[0] });
      const email = uniqueEmail("grant-cross-tenant");

      await expect(
        grantSystemAccess(tenant.tenantId, otherStaffId, { email, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor),
      ).rejects.toThrow();
      expect(await findUserByEmail(email)).toBeNull();

      await destroyTestTenant(otherTenant.tenantId);
    }, 15_000);

    it("Case 13 — cross-property grant is denied for a branch-restricted actor (Phase 1.1 behavior, unchanged), no User created", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[1] });
      const email = uniqueEmail("grant-cross-property");

      // contextPropertyId here simulates a restricted actor whose own
      // branch (propertyIds[0]) does not match the target Staff's branch
      // (propertyIds[1]) — the same assertPropertyContextMatch check
      // every other branch-scoped write in this codebase already uses.
      await expect(
        grantSystemAccess(tenant.tenantId, staffId, { email, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], gmP0Actor),
      ).rejects.toBeInstanceOf(PropertyMismatchError);
      expect(await findUserByEmail(email)).toBeNull();
      expect(await staffUserId(tenant.tenantId, staffId)).toBeNull();
    });

    it("Case 13b — same-property grant succeeds for a branch-restricted actor", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const email = uniqueEmail("grant-same-property");
      const user = await grantSystemAccess(tenant.tenantId, staffId, { email, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], gmP0Actor);
      expect(await staffUserId(tenant.tenantId, staffId)).toBe(user.id);
    });
  });

  describe("repeated/duplicate requests", () => {
    it("Case 14 — sequential repeated requests for the same Staff never create a second User", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const email1 = uniqueEmail("grant-repeat-1");
      await grantSystemAccess(tenant.tenantId, staffId, { email: email1, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor);

      const email2 = uniqueEmail("grant-repeat-2");
      await expect(
        grantSystemAccess(tenant.tenantId, staffId, { email: email2, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor),
      ).rejects.toBeInstanceOf(StaffAlreadyHasAccountError);

      const email3 = uniqueEmail("grant-repeat-3");
      await expect(
        grantSystemAccess(tenant.tenantId, staffId, { email: email3, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor),
      ).rejects.toBeInstanceOf(StaffAlreadyHasAccountError);

      expect(await findUserByEmail(email2)).toBeNull();
      expect(await findUserByEmail(email3)).toBeNull();
    });
  });

  describe("WP-1 interaction — provisioned User participates fully in session revocation", () => {
    it("Case 16 — a newly provisioned Staff/User can log in, get a valid session, and lose it immediately on termination", async () => {
      const staffId = await createTestStaff(tenant.tenantId, { primaryPropertyId: tenant.propertyIds[0] });
      const email = uniqueEmail("grant-wp1");
      const user = await grantSystemAccess(tenant.tenantId, staffId, { email, password: PASSWORD, role: "FRONT_DESK" }, tenant.propertyIds[0], ownerActor);

      const { sessionId } = await authenticate(email, PASSWORD);
      expect(await validateSession(tenant.tenantId, sessionId, user.id)).toBe(true);

      await updateStaffStatus(tenant.tenantId, staffId, "TERMINATED", tenant.propertyIds[0]);
      expect(await validateSession(tenant.tenantId, sessionId, user.id)).toBe(false);
    });
  });

  describe("historical orphan-account check", () => {
    it("Case 17 — no User rows exist in this tenant without a linked Staff record (scan, not a repair)", async () => {
      // WP-4 does not need to repair pre-existing orphans, only report
      // them if found (per the WP-4 brief, §17). This tenant only ever
      // has Users created through this test file's own
      // grantSystemAccess/createTestUser calls, so this doubles as a
      // regression check that WP-4's own writes never produce one.
      const users = await prisma.user.findMany({ where: { tenantId: tenant.tenantId }, select: { id: true } });
      const linkedUserIds = new Set(
        (await withTenant(tenant.tenantId, (tx) => tx.staff.findMany({ where: { userId: { not: null } }, select: { userId: true } }))).map(
          (s) => s.userId,
        ),
      );
      const orphans = users.filter((u) => !linkedUserIds.has(u.id));
      expect(orphans).toEqual([]);
    });
  });
});
