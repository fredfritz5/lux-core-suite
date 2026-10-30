// Fictional organizations for the Phase 3 browser acceptance. Disposable TEST database only.
import { prisma } from "../../phase5-worktree/backend/src/shared/db/prisma.js";
import { installUnit } from "../../phase5-worktree/backend/src/modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../phase5-worktree/backend/src/modules/roles/roleService.js";
import { setRoleResources } from "../../phase5-worktree/backend/src/modules/permissions/permissionService.js";
import { syncWorkAssignmentForEntity } from "../../phase5-worktree/backend/src/modules/workAssignments/workAssignmentService.js";
import { createTestTenant, createTestStaff, createTestUser } from "../../phase5-worktree/backend/src/__tests__/security/testTenant.js";
import { withTenant } from "../../phase5-worktree/backend/src/shared/db/tenantContext.js";
import fs from "node:fs";

const run = Date.now().toString(36);
const email = (n: string) => `${n.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${run}@e2e-p3.test`;
const day = (offset: number) => {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
};

async function person(tenantId: string, role: string, name: string, propertyId: string | null) {
  const userId = await createTestUser(tenantId, role);
  const e = email(name);
  await prisma.user.update({ where: { id: userId }, data: { email: e } });
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  await withTenant(tenantId, (tx) => tx.staff.update({ where: { id: staffId }, data: { fullName: name } }));
  return { userId, staffId, email: e, role, tenantId };
}
async function defineRole(tenantId: string, key: string, keys: string[]) {
  await createCustomRole(tenantId, { key, name: key, scope: "ORGANIZATION" });
  await setRoleResources(tenantId, key, keys as never[]);
}

async function main() {
  // ---- Hotel: Accommodation + Restaurant + Bar at one branch
  const T = await createTestTenant(1);
  const [P1] = T.propertyIds;
  await withTenant(T.tenantId, (tx) => tx.property.update({ where: { id: P1 }, data: { name: "Main Hotel" } }));
  await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "bar", "ACTIVE", undefined, P1);
  await defineRole(T.tenantId, "RESAGENT", ["accommodation.reservations.view", "reservations", "guests.view", "guests.manage"]);
  await defineRole(T.tenantId, "ATTENDANT", ["housekeeping.rooms.work"]);
  await defineRole(T.tenantId, "HKSUP", ["housekeeping", "housekeeping_assign", "maintenance_report"]);
  await defineRole(T.tenantId, "TECH", ["maintenance.tasks.work"]);
  await defineRole(T.tenantId, "MAINTSUP", ["maintenance_manage", "maintenance_report"]);
  await defineRole(T.tenantId, "AUDITOR", ["operatingDay.view", "operatingDay.close"]);
  await defineRole(T.tenantId, "APPROVER", ["payments.refund", "accommodation.reservations.view", "payments"]);
  await defineRole(T.tenantId, "DUALROLE", ["housekeeping.rooms.work", "maintenance.tasks.work"]);
  const gm = await person(T.tenantId, "GM", "Grace GM", P1);
  const frontDesk = await person(T.tenantId, "FRONT_DESK", "Felix Frontdesk", P1);
  const resAgent = await person(T.tenantId, "RESAGENT", "Rita Reservations", P1);
  const approver = await person(T.tenantId, "APPROVER", "Alan Approver", P1);
  const attendant = await person(T.tenantId, "ATTENDANT", "Amina Attendant", P1);
  const attendant2 = await person(T.tenantId, "ATTENDANT", "Brian Attendant", P1);
  const hkSup = await person(T.tenantId, "HKSUP", "Hilda Housekeeping", P1);
  const tech = await person(T.tenantId, "TECH", "Tom Technician", P1);
  const maintSup = await person(T.tenantId, "MAINTSUP", "Mary Maintenance", P1);
  const auditor = await person(T.tenantId, "AUDITOR", "Nina Night", P1);
  const dual = await person(T.tenantId, "DUALROLE", "Dan Dual", P1);

  const rt = await withTenant(T.tenantId, (tx) => tx.roomType.create({ data: { tenantId: T.tenantId, propertyId: P1, name: "Standard", basePrice: 5000 } }));
  const mkRoom = (label: string, status: string) =>
    withTenant(T.tenantId, (tx) => tx.room.create({ data: { tenantId: T.tenantId, propertyId: P1, roomTypeId: rt.id, label, status: status as never } }));
  const r101 = await mkRoom("101", "READY");
  const r102 = await mkRoom("102", "OCCUPIED");
  const r103 = await mkRoom("103", "OCCUPIED");
  const r104 = await mkRoom("104", "DIRTY");
  const r105 = await mkRoom("105", "DIRTY");
  const r106 = await mkRoom("106", "READY");
  const guest = (name: string, n: number) =>
    withTenant(T.tenantId, (tx) => tx.guest.create({ data: { tenantId: T.tenantId, name, phone: `+2547110000${n}0`, email: `g${n}.${run}@example.test` } }));
  const g1 = await guest("Jane Mwangi", 1);
  const g2 = await guest("Peter Otieno", 2);
  const g3 = await guest("Lucy Wanjiru", 3);
  const g4 = await guest("Sam Kiprop", 4);
  const mkRes = (roomId: string, guestId: string, ci: number, co: number, status: string) =>
    withTenant(T.tenantId, (tx) =>
      tx.reservation.create({ data: { tenantId: T.tenantId, propertyId: P1, roomId, guestId, checkIn: day(ci), checkOut: day(co), status: status as never, bookedRoomRate: 5000 } }),
    );
  const arrival = await mkRes(r101.id, g1.id, 0, 2, "CONFIRMED");
  const inHouse = await mkRes(r102.id, g2.id, -1, 2, "CHECKED_IN");
  const departing = await mkRes(r103.id, g3.id, -2, 0, "CHECKED_IN");
  const future = await mkRes(r106.id, g4.id, 10, 12, "CONFIRMED");
  const completed = await withTenant(T.tenantId, (tx) =>
    tx.payment.create({ data: { tenantId: T.tenantId, propertyId: P1, businessUnitId: "accommodation", reservationId: departing.id, amount: 3000, method: "CASH", status: "COMPLETED" } }),
  );
  await withTenant(T.tenantId, (tx) =>
    tx.payment.create({ data: { tenantId: T.tenantId, propertyId: P1, businessUnitId: "accommodation", reservationId: departing.id, amount: 1000, method: "MPESA", status: "PENDING" } }),
  );
  for (const [room, who] of [[r104, attendant], [r105, attendant2]] as const) {
    await withTenant(T.tenantId, (tx) => tx.room.update({ where: { id: room.id }, data: { assignedToStaffId: who.staffId, assignedToUserId: who.userId } }));
    await withTenant(T.tenantId, (tx) =>
      syncWorkAssignmentForEntity(tx, { tenantId: T.tenantId, propertyId: P1, businessUnitId: "accommodation", assignedEntityType: "room", assignedEntityId: room.id, staffId: who.staffId, priority: "HIGH" }),
    );
  }
  const mkTask = (assignee: typeof tech | null, desc: string, roomId: string | null) =>
    withTenant(T.tenantId, (tx) =>
      tx.maintenanceTask.create({
        data: { tenantId: T.tenantId, propertyId: P1, roomId, category: "PLUMBING", priority: "HIGH", description: desc, status: assignee ? "ASSIGNED" : "REPORTED", assignedToStaffId: assignee?.staffId ?? null } as never,
      }),
    );
  const task1 = await mkTask(tech, "Leaking tap in bathroom", r105.id);
  const task2 = await mkTask(null, "Corridor light flickering", null);

  // ---- Restaurant-only organization
  const R = await createTestTenant(1);
  const [RP] = R.propertyIds;
  await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, RP);
  await defineRole(R.tenantId, "RCASH", ["restaurant.orders.settle", "kitchen_orders", "restaurant.dashboard.view"]);
  const rCashier = await person(R.tenantId, "RCASH", "Rose Restaurant", RP);
  // ---- Bar-only organization
  const B = await createTestTenant(1);
  const [BP] = B.propertyIds;
  await installUnit(B.tenantId, "bar", "ACTIVE", undefined, BP);
  await defineRole(B.tenantId, "BCASH", ["bar.orders.settle"]);
  const bCashier = await person(B.tenantId, "BCASH", "Ben Bar", BP);
  // ---- Accommodation-only organization
  const A = await createTestTenant(1);
  const [AP] = A.propertyIds;
  await installUnit(A.tenantId, "accommodation", "ACTIVE", undefined, AP);
  const aDesk = await person(A.tenantId, "FRONT_DESK", "Ada Accommodation", AP);

  const out = {
    password: "password123",
    hotel: {
      tenantId: T.tenantId, main: P1, gm, frontDesk, resAgent, approver, attendant, attendant2, hkSup, tech, maintSup, auditor, dual,
      rooms: { r101: r101.id, r102: r102.id, r103: r103.id, r104: r104.id, r105: r105.id, r106: r106.id },
      res: { arrival: arrival.id, inHouse: inHouse.id, departing: departing.id, future: future.id },
      completedPayment: completed.id, task1: task1.id, task2: task2.id,
    },
    restaurant: { tenantId: R.tenantId, property: RP, cashier: rCashier },
    bar: { tenantId: B.tenantId, property: BP, cashier: bCashier },
    accommodationOnly: { tenantId: A.tenantId, property: AP, desk: aDesk },
  };
  fs.writeFileSync(new URL("./seed-p3on5-out.json", import.meta.url), JSON.stringify(out, null, 2));
  console.log("seeded");
  await prisma.$disconnect();
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
