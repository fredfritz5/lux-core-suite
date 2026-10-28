import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { seedSystemRolesForTenant } from "../../modules/roles/roleService.js";
import { seedDefaultPermissionsForTenant } from "../../modules/permissions/permissionService.js";

// Phase 1.1 Security Containment — shared real-database test fixture.
// Deliberately NOT mocked: C1/C2 are exactly the kind of bug that mocked
// dependencies can hide (a mock doesn't have RLS, doesn't have Postgres's
// actual FK/tenant-scoping behavior). Every test in this phase runs
// against the same local dev Postgres the app itself uses
// (DATABASE_URL/DIRECT_DATABASE_URL in backend/.env) and cleans up its
// own rows afterward — nothing here touches production, and nothing here
// is left behind.
//
// Every tenant-owned table now has FORCE ROW LEVEL SECURITY (staff
// already did; work_assignments/staff_skills/staff_certifications/
// staff_availability/inventory_batches as of this phase's own
// migration), which applies to every role including this fixture's own
// app_user connection — there is no "test superuser" bypass. Every write
// below therefore goes through withTenant, exactly like production code,
// so app.current_tenant_id is set before the query runs. tenant and user
// are the two tables without a tenant_isolation policy (see
// schema.prisma's own comments), so those two go through the plain
// `prisma` client directly.

export interface TestTenant {
  tenantId: string;
  propertyIds: string[];
}

let counter = 0;
function unique(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now()}-${counter}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function createTestTenant(propertyCount: 0 | 1 | 2): Promise<TestTenant> {
  const slug = unique("phase11-test-tenant");
  const tenant = await prisma.tenant.create({
    data: { name: slug, slug, email: `${slug}@example.test` },
  });
  await seedDefaultPermissionsForTenant(tenant.id);
  await seedSystemRolesForTenant(tenant.id);

  const propertyIds: string[] = [];
  for (let i = 0; i < propertyCount; i += 1) {
    const property = await withTenant(tenant.id, (tx) =>
      tx.property.create({
        data: { tenantId: tenant.id, name: unique("branch"), email: `${unique("branch-email")}@example.test` },
      }),
    );
    propertyIds.push(property.id);
  }

  return { tenantId: tenant.id, propertyIds };
}

export async function createTestUser(tenantId: string, role: string): Promise<string> {
  const email = unique("user") + "@example.test";
  const user = await prisma.user.create({
    data: { tenantId, email, passwordHash: await bcrypt.hash("password123", 4), role },
  });
  return user.id;
}

export async function createTestStaff(
  tenantId: string,
  opts: { userId?: string; primaryPropertyId?: string | null } = {},
): Promise<string> {
  const staff = await withTenant(tenantId, (tx) =>
    tx.staff.create({
      data: {
        tenantId,
        fullName: unique("Staff Member"),
        userId: opts.userId,
        primaryPropertyId: opts.primaryPropertyId ?? undefined,
      },
    }),
  );
  return staff.id;
}

// Deletes every row this fixture could plausibly have created for a test
// tenant, in FK-safe order (children before parents), then the tenant
// itself. Every FK in this schema is ON DELETE RESTRICT (see
// schema.prisma), so this can't be skipped with a single cascading
// delete — same discipline production code follows, just run in reverse
// for cleanup instead of forward for a write. Run inside withTenant for
// the same RLS reason every create above is.
export async function destroyTestTenant(tenantId: string): Promise<void> {
  // WP-7 — plain prisma.$transaction with an explicit, longer timeout
  // (not withTenant's own default) here specifically: this function's
  // own single transaction now runs ~20 sequential deleteMany calls
  // (one per WP's own cumulative addition to this fixture), which can
  // exceed Prisma's default 5s interactive-transaction timeout under
  // real system load — a real, reproducible failure, not
  // hypothetical (seen directly: "5359 ms passed" against the 5000ms
  // default). Scoped to this test-only function, not withTenant itself,
  // to avoid changing timeout behavior for any production code path.
  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
      await tx.session.deleteMany({ where: { tenantId } });
      // Subscription billing ledger rows reference one another and the
      // subscription with RESTRICT foreign keys. Remove them from the leaves
      // inward so real-database tests can prove the ledger without leaking
      // fixtures into the next test.
      await tx.subscriptionWebhookEvent.deleteMany({ where: { tenantId } });
      await tx.subscriptionPaymentAttempt.deleteMany({ where: { tenantId } });
      await tx.subscriptionInvoice.deleteMany({ where: { tenantId } });
      await tx.subscriptionEvent.deleteMany({ where: { tenantId } });
      await tx.subscriptionEntitlement.deleteMany({ where: { tenantId } });
      await tx.subscription.deleteMany({ where: { tenantId } });
    // Any code path that publishes an internal event (e.g. refundPayment's
    // "payment.refunded") writes an EventLog row — see shared/events/
    // outbox.ts. EventLog has no policy exception; it's tenant-owned like
    // everything else, so it needs cleaning up here too.
    await tx.eventLog.deleteMany({ where: { tenantId } });
    // Import-I — preview metadata (import_jobs cascades to import_issues;
    // property-bound jobs would also cascade with their property below,
    // but an organization-wide job would otherwise block the tenant delete).
    await tx.importRowResult.deleteMany({ where: { tenantId } });
    await tx.importIssue.deleteMany({ where: { tenantId } });
    await tx.importJob.deleteMany({ where: { tenantId } });
    // Pre-existing gap, first exposed by a WP-6 test run: the
    // notifications event subscriber can turn a published event (e.g.
    // reservation.checked_in) into a real Notification row
    // asynchronously, after the test's own synchronous work completes
    // but before this cleanup runs — not previously hit by any earlier
    // WP's own tests, same class of gap as every other addition below.
    await tx.notification.deleteMany({ where: { tenantId } });
    await tx.payment.deleteMany({ where: { tenantId } });
    await tx.mediaAsset.deleteMany({ where: { tenantId } });
    await tx.workAssignment.deleteMany({ where: { tenantId } });
    await tx.staffSkill.deleteMany({ where: { tenantId } });
    await tx.staffCertification.deleteMany({ where: { tenantId } });
    await tx.staffAvailability.deleteMany({ where: { tenantId } });
    await tx.inventoryMovement.deleteMany({ where: { tenantId } });
    await tx.inventoryBatch.deleteMany({ where: { tenantId } });
    await tx.inventoryItem.deleteMany({ where: { tenantId } });
    // WP-5 — reservation/room fixtures, in FK-safe order (children
    // before parents): ReservationCharge/Reservation reference Room and
    // Guest; Room references RoomType; both Room/RoomType/Guest
    // reference Property, deleted further below.
    await tx.reservationCharge.deleteMany({ where: { tenantId } });
    // P2 Package 1 (A3a) — holds and blocks first (their ledger rows go with
    // them via trigger); reservation deletion cascades its stay segments,
    // whose trigger removes their ledger rows; any remaining ledger rows
    // (e.g. tenancy fixtures with no owning table) are removed explicitly.
    await tx.inventoryHold.deleteMany({ where: { tenantId } });
    await tx.inventoryBlock.deleteMany({ where: { tenantId } });
    // P2-A3b — accepted rate lines cannot be deleted directly. They cascade
    // only with their parent reservation; quotes are then removed before
    // their branch-scoped rate plans.
    await tx.reservation.deleteMany({ where: { tenantId } });
    await tx.unitOccupancy.deleteMany({ where: { tenantId } });
    await tx.accommodationQuote.deleteMany({ where: { tenantId } });
    await tx.accommodationRatePrice.deleteMany({ where: { tenantId } });
    await tx.accommodationRatePlan.deleteMany({ where: { tenantId } });
    // P2 Package 1 — unit eligibility cascades with its room; composite
    // parent/child rooms go in one statement (the self-reference is checked
    // at end of statement); buildings and model activations are config.
    await tx.room.deleteMany({ where: { tenantId } });
    await tx.roomType.deleteMany({ where: { tenantId } });
    await tx.building.deleteMany({ where: { tenantId } });
    await tx.accommodationModelActivation.deleteMany({ where: { tenantId } });
    await tx.guest.deleteMany({ where: { tenantId } });
    // WP-6 — PositionAssignment references Staff/Position; Position
    // references Department (and itself, via reportsToPositionId);
    // Department references Staff (headStaffId). All three must go
    // before staff/property below.
    await tx.positionAssignment.deleteMany({ where: { tenantId } });
    await tx.position.updateMany({ where: { tenantId }, data: { reportsToPositionId: null } });
    await tx.position.deleteMany({ where: { tenantId } });
    await tx.department.updateMany({ where: { tenantId }, data: { headStaffId: null } });
    await tx.department.deleteMany({ where: { tenantId } });
    // P1 — leave requests and shifts reference Staff and Property.
    await tx.leaveRequest.deleteMany({ where: { tenantId } });
    await tx.staffShift.deleteMany({ where: { tenantId } });
    await tx.businessUnitInstallation.deleteMany({ where: { tenantId } });
    await tx.maintenanceTask.deleteMany({ where: { tenantId } });
    await tx.staffActivityLog.deleteMany({ where: { tenantId } });
    await tx.menuItemOption.deleteMany({ where: { tenantId } });
    await tx.menuItemOptionGroup.deleteMany({ where: { tenantId } });
    await tx.kitchenOrderItem.deleteMany({ where: { tenantId } });
    await tx.kitchenOrder.deleteMany({ where: { tenantId } });
    await tx.kitchenStation.deleteMany({ where: { tenantId } });
    await tx.menuItem.deleteMany({ where: { tenantId } });
    await tx.menuCategory.deleteMany({ where: { tenantId } });
    await tx.barOrder.deleteMany({ where: { tenantId } });
    await tx.userRoleAssignment.deleteMany({ where: { tenantId } });
    await tx.staff.deleteMany({ where: { tenantId } });
    await tx.property.deleteMany({ where: { tenantId } });
    await tx.rolePermission.deleteMany({ where: { tenantId } });
      await tx.role.deleteMany({ where: { tenantId } });
    },
    { timeout: 15_000 },
  );
  await prisma.user.deleteMany({ where: { tenantId } });
  // A final sweep, immediately before the tenant delete itself: the
  // notifications event subscriber consumes published events
  // asynchronously (a separate Redis Streams consumer, not synchronous
  // with the test's own await chain), so a late-arriving Notification
  // row can land at any point during the cleanup transaction above,
  // including after the notification.deleteMany inside it already ran.
  // Cheaper and more reliable than trying to synchronize with the
  // consumer's own timing.
  await withTenant(tenantId, (tx) => tx.notification.deleteMany({ where: { tenantId } }));
  await prisma.tenant.delete({ where: { id: tenantId } });
}
