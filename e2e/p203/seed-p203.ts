// Fictional organizations for the P2-03..P2-06 browser acceptance. Runs ONLY against the disposable test database
// (the runner script loads the test connection strings into this process; nothing is printed).
import { prisma } from "../../phase2-p203-worktree/backend/src/shared/db/prisma.js";
import { installUnit } from "../../phase2-p203-worktree/backend/src/modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../phase2-p203-worktree/backend/src/modules/roles/roleService.js";
import { setRoleResources } from "../../phase2-p203-worktree/backend/src/modules/permissions/permissionService.js";
import { requestApproval } from "../../phase2-p203-worktree/backend/src/modules/approvals/approvalService.js";
import { processOperationalEvent } from "../../phase2-p203-worktree/backend/src/modules/notifications/operationalNotificationService.js";
import { syncWorkAssignmentForEntity } from "../../phase2-p203-worktree/backend/src/modules/workAssignments/workAssignmentService.js";
import { createTestTenant, createTestStaff, createTestUser } from "../../phase2-p203-worktree/backend/src/__tests__/security/testTenant.js";
import { withTenant } from "../../phase2-p203-worktree/backend/src/shared/db/tenantContext.js";
import fs from "node:fs";

const run = Date.now().toString(36);
const email = (n: string) => `${n.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${run}@e2e-p203.test`;

async function person(tenantId: string, role: string, name: string, propertyId: string | null, unit: string | null = null) {
  const userId = await createTestUser(tenantId, role);
  const e = email(name);
  await prisma.user.update({ where: { id: userId }, data: { email: e } });
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  await withTenant(tenantId, (tx) => tx.staff.update({ where: { id: staffId }, data: { fullName: name, primaryBusinessUnitId: unit } }));
  return { userId, staffId, email: e, role, tenantId };
}

async function main() {
  const T = await createTestTenant(2);
  const [P1, P2] = T.propertyIds;
  await withTenant(T.tenantId, async (tx) => {
    await tx.property.update({ where: { id: P1 }, data: { name: "Main Hotel" } });
    await tx.property.update({ where: { id: P2 }, data: { name: "Beach Annex" } });
  });
  for (const p of [P1, P2]) await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, p);
  await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "bar", "ACTIVE", undefined, P1);
  for (const [key, keys] of [
    ["CASHIER", ["kitchen_orders", "restaurant.orders.settle", "restaurant.dashboard.view", "restaurant.tables.view", "bar.orders.settle"]],
    ["MANAGER", ["kitchen_orders", "restaurant.orders.settle", "restaurant.pos.refund", "restaurant.dashboard.view", "restaurant.tables.view"]],
    ["CLEANER", ["housekeeping.rooms.work"]],
  ] as [string, never[]][]) {
    await createCustomRole(T.tenantId, { key, name: key[0] + key.slice(1).toLowerCase(), scope: "ORGANIZATION" });
    await setRoleResources(T.tenantId, key, keys);
  }
  const owner = await person(T.tenantId, "OWNER", "Olivia Owner", null);
  const cashier = await person(T.tenantId, "CASHIER", "Cathy Cashier", P1, "restaurant");
  const manager = await person(T.tenantId, "MANAGER", "Moses Manager", P1, "restaurant");
  const cleaner = await person(T.tenantId, "CLEANER", "Clara Cleaner", P1);
  const annexCashier = await person(T.tenantId, "CASHIER", "Amos Annex", P2, "restaurant");

  // A checked-in guest in Room 12 (Main Hotel) and one at the Annex.
  const guest = await withTenant(T.tenantId, (tx) => tx.guest.create({ data: { tenantId: T.tenantId, name: "Jane Mwangi", phone: "+254711000001", email: "jane@example.test" } }));
  const mkStay = async (propertyId: string, label: string) => {
    const rt = await withTenant(T.tenantId, (tx) => tx.roomType.create({ data: { tenantId: T.tenantId, propertyId, name: `Std ${label}`, basePrice: 1000 } }));
    const room = await withTenant(T.tenantId, (tx) => tx.room.create({ data: { tenantId: T.tenantId, propertyId, roomTypeId: rt.id, label, status: "OCCUPIED" } }));
    const res = await withTenant(T.tenantId, (tx) => tx.reservation.create({ data: { tenantId: T.tenantId, propertyId, roomId: room.id, guestId: guest.id, checkIn: new Date("2030-03-01"), checkOut: new Date("2030-03-03"), status: "CHECKED_IN", bookedRoomRate: 1000 } }));
    return { room, res };
  };
  const stayMain = await mkStay(P1, "12");
  const stayAnnex = await mkStay(P2, "A5");
  const mkOrder = (propertyId: string, name: string) =>
    withTenant(T.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: T.tenantId, propertyId, guestName: name, status: "DELIVERED", items: { create: [{ tenantId: T.tenantId, quantity: 2, unitPrice: 450, comboName: "Grilled tilapia" }] } } }));
  const order = await mkOrder(P1, "Table 4");
  const orderForWrongProperty = await mkOrder(P1, "Table 9");

  // Real notifications through the real mechanisms.
  await withTenant(T.tenantId, (tx) => syncWorkAssignmentForEntity(tx, { tenantId: T.tenantId, propertyId: P1, businessUnitId: "accommodation", assignedEntityType: "room", assignedEntityId: stayMain.room.id, staffId: cleaner.staffId, priority: "HIGH" }));
  const payment = await withTenant(T.tenantId, (tx) => tx.payment.create({ data: { tenantId: T.tenantId, propertyId: P1, businessUnitId: "restaurant", amount: 600, method: "CASH", status: "COMPLETED" } }));
  const req = await requestApproval({ userId: cashier.userId, tenantId: T.tenantId, role: "CASHIER" }, P1, { operationType: "PAYMENT_REFUND", subjectId: payment.id, reason: "customer returned a dish" });
  const events = await withTenant(T.tenantId, (tx) => tx.eventLog.findMany({ where: { processedAt: null } }));
  for (const e of events) await processOperationalEvent(e.type, T.tenantId, e.payload as Record<string, unknown>);

  const out = { password: "password123", hotel: { tenantId: T.tenantId, main: P1, annex: P2, owner, cashier, manager, cleaner, annexCashier, stayMain: { room: stayMain.room.id, res: stayMain.res.id }, stayAnnex: { room: stayAnnex.room.id, res: stayAnnex.res.id }, order: order.id, order2: orderForWrongProperty.id, approvalId: req.id } };
  fs.writeFileSync(new URL("./seed-p203-out.json", import.meta.url), JSON.stringify(out, null, 2));
  console.log("seeded", Object.keys(out.hotel));
  await prisma.$disconnect();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
