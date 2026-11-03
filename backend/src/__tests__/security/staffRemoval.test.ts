import { describe, it, expect, beforeAll, afterAll } from "vitest";
import {
  authenticate,
  validateSession,
  InvalidCredentialsError,
} from "../../modules/auth/authService.js";
import {
  updateStaffStatus,
  listStaff,
  CannotRemoveSelfError,
  OwnerRemovalNotAllowedError,
  LastOwnerError,
  OpenCashierSessionError,
} from "../../modules/staff/staffService.js";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { createTestTenant, createTestUser, createTestStaff, destroyTestTenant, type TestTenant } from "./testTenant.js";

// Removing a staff member who has left (employmentStatus TERMINATED). Real database, real RLS, no mocks.
// The mechanism (sessions revoked, login blocked) is covered by wp1SessionRevocation; this file covers what the
// removal button added: who may remove whom, and the removals that must be refused.
const PASSWORD = "password123";

describe("Staff removal — guards and effects", () => {
  let tenant: TestTenant;
  const cashierSessionIds: string[] = [];

  beforeAll(async () => {
    tenant = await createTestTenant(1);
  });

  afterAll(async () => {
    // The shared cleanup does not know about cashier sessions; they reference staff (ON DELETE RESTRICT).
    await withTenant(tenant.tenantId, (tx) => tx.cashierSession.deleteMany({ where: { tenantId: tenant.tenantId } }));
    await destroyTestTenant(tenant.tenantId);
  });

  async function staffWithLogin(role: string) {
    const userId = await createTestUser(tenant.tenantId, role);
    const staffId = await createTestStaff(tenant.tenantId, { userId, primaryPropertyId: tenant.propertyIds[0] });
    return { userId, staffId };
  }

  const status = (staffId: string) =>
    withTenant(tenant.tenantId, (tx) => tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { employmentStatus: true } })).then((s) => s.employmentStatus);

  it("removes a former employee: status TERMINATED, session killed, sign-in refused, history row kept", async () => {
    const { userId, staffId } = await staffWithLogin("FRONT_DESK");
    const manager = await staffWithLogin("GM");
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const { sessionId } = await authenticate(user.email, PASSWORD);
    expect(await validateSession(tenant.tenantId, sessionId, userId)).toBe(true);

    await updateStaffStatus(tenant.tenantId, staffId, "TERMINATED", tenant.propertyIds[0], { userId: manager.userId, role: "GM" });

    expect(await status(staffId)).toBe("TERMINATED");
    expect(await validateSession(tenant.tenantId, sessionId, userId)).toBe(false);
    await expect(authenticate(user.email, PASSWORD)).rejects.toBeInstanceOf(InvalidCredentialsError);
    // The record is kept (not deleted): payments, orders and audit entries still point at it.
    expect(await withTenant(tenant.tenantId, (tx) => tx.staff.count({ where: { id: staffId } }))).toBe(1);
  });

  it("refuses to let someone remove their own record", async () => {
    const me = await staffWithLogin("GM");
    await expect(
      updateStaffStatus(tenant.tenantId, me.staffId, "TERMINATED", tenant.propertyIds[0], { userId: me.userId, role: "GM" }),
    ).rejects.toBeInstanceOf(CannotRemoveSelfError);
    expect(await status(me.staffId)).toBe("ACTIVE");
  });

  it("refuses to let a non-Owner remove an Owner", async () => {
    const owner = await staffWithLogin("OWNER");
    const gm = await staffWithLogin("GM");
    await expect(
      updateStaffStatus(tenant.tenantId, owner.staffId, "TERMINATED", tenant.propertyIds[0], { userId: gm.userId, role: "GM" }),
    ).rejects.toBeInstanceOf(OwnerRemovalNotAllowedError);
    expect(await status(owner.staffId)).toBe("ACTIVE");
  });

  it("never removes the last active Owner, but allows it once another Owner exists", async () => {
    const t = await createTestTenant(1);
    try {
      const make = async (role: string) => {
        const userId = await createTestUser(t.tenantId, role);
        const staffId = await createTestStaff(t.tenantId, { userId, primaryPropertyId: t.propertyIds[0] });
        return { userId, staffId };
      };
      const onlyOwner = await make("OWNER");
      await expect(updateStaffStatus(t.tenantId, onlyOwner.staffId, "TERMINATED", t.propertyIds[0])).rejects.toBeInstanceOf(LastOwnerError);

      const secondOwner = await make("OWNER");
      await updateStaffStatus(t.tenantId, onlyOwner.staffId, "TERMINATED", t.propertyIds[0], { userId: secondOwner.userId, role: "OWNER" });
      const removed = await withTenant(t.tenantId, (tx) => tx.staff.findUniqueOrThrow({ where: { id: onlyOwner.staffId }, select: { employmentStatus: true } }));
      expect(removed.employmentStatus).toBe("TERMINATED");

      // Now the second Owner is the last one.
      const third = await make("GM");
      await expect(updateStaffStatus(t.tenantId, secondOwner.staffId, "TERMINATED", t.propertyIds[0], { userId: third.userId, role: "OWNER" })).rejects.toBeInstanceOf(LastOwnerError);
    } finally {
      await destroyTestTenant(t.tenantId);
    }
  });

  it("refuses while a cashier session is open, and allows it once the session is closed", async () => {
    const cashier = await staffWithLogin("ACCOUNTING");
    const manager = await staffWithLogin("GM");
    const session = await withTenant(tenant.tenantId, (tx) =>
      tx.cashierSession.create({
        data: {
          tenantId: tenant.tenantId,
          propertyId: tenant.propertyIds[0],
          businessUnitId: "accommodation",
          openedByStaffId: cashier.staffId,
          openedByUserId: cashier.userId,
        },
      }),
    );
    cashierSessionIds.push(session.id);

    await expect(
      updateStaffStatus(tenant.tenantId, cashier.staffId, "TERMINATED", tenant.propertyIds[0], { userId: manager.userId, role: "GM" }),
    ).rejects.toBeInstanceOf(OpenCashierSessionError);
    expect(await status(cashier.staffId)).toBe("ACTIVE");

    await withTenant(tenant.tenantId, (tx) =>
      // A closed session must carry its full closing details (database rule cashier_sessions_closed_consistent).
      tx.cashierSession.update({
        where: { id: session.id },
        data: { status: "CLOSED", closedAt: new Date(), closedByUserId: manager.userId, closeMode: "SUPERVISOR", countedCash: 0, expectedCash: 0, cashVariance: 0 },
      }),
    );
    await updateStaffStatus(tenant.tenantId, cashier.staffId, "TERMINATED", tenant.propertyIds[0], { userId: manager.userId, role: "GM" });
    expect(await status(cashier.staffId)).toBe("TERMINATED");
  });

  it("a removed person can be brought back, and removing someone already removed is harmless", async () => {
    const { staffId } = await staffWithLogin("FRONT_DESK");
    const manager = await staffWithLogin("GM");
    const actor = { userId: manager.userId, role: "GM" };
    await updateStaffStatus(tenant.tenantId, staffId, "TERMINATED", tenant.propertyIds[0], actor);
    await updateStaffStatus(tenant.tenantId, staffId, "TERMINATED", tenant.propertyIds[0], actor);
    expect(await status(staffId)).toBe("TERMINATED");
    await updateStaffStatus(tenant.tenantId, staffId, "ACTIVE", tenant.propertyIds[0], actor);
    expect(await status(staffId)).toBe("ACTIVE");
  });

  it("a removed person is left out of staff lists by default (so pickers offer only current staff), but the directory can ask for them", async () => {
    const t = await createTestTenant(1);
    try {
      const stays = await createTestStaff(t.tenantId, { primaryPropertyId: t.propertyIds[0] });
      const leaves = await createTestStaff(t.tenantId, { primaryPropertyId: t.propertyIds[0] });
      await updateStaffStatus(t.tenantId, leaves, "TERMINATED", t.propertyIds[0]);

      const current = (await listStaff(t.tenantId, t.propertyIds[0])).map((s) => s.id);
      expect(current).toContain(stays);
      expect(current).not.toContain(leaves);

      const everyone = (await listStaff(t.tenantId, t.propertyIds[0], undefined, true)).map((s) => s.id);
      expect(everyone).toContain(stays);
      expect(everyone).toContain(leaves);
    } finally {
      await destroyTestTenant(t.tenantId);
    }
  });

  it("a refusal carries a plain sentence the screen can show, and changes nothing", async () => {
    const me = await staffWithLogin("GM");
    await expect(
      updateStaffStatus(tenant.tenantId, me.staffId, "TERMINATED", tenant.propertyIds[0], { userId: me.userId, role: "GM" }),
    ).rejects.toThrow(/own staff record/);
    expect(await status(me.staffId)).toBe("ACTIVE");
  });
});
