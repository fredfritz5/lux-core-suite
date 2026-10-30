// Fictional organizations for the Phase 4 Restaurant browser acceptance. Disposable TEST database only.
import { prisma } from "../../phase5-worktree/backend/src/shared/db/prisma.js";
import { installUnit } from "../../phase5-worktree/backend/src/modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../phase5-worktree/backend/src/modules/roles/roleService.js";
import { setRoleResources } from "../../phase5-worktree/backend/src/modules/permissions/permissionService.js";
import { createTestTenant, createTestStaff, createTestUser } from "../../phase5-worktree/backend/src/__tests__/security/testTenant.js";
import { withTenant } from "../../phase5-worktree/backend/src/shared/db/tenantContext.js";
import fs from "node:fs";

const run = Date.now().toString(36);
const email = (n: string) => `${n.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${run}@e2e-p4.test`;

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
async function restaurantRoles(tenantId: string) {
  await defineRole(tenantId, "WAITER", ["restaurant.orders.take", "restaurant.tables.view"]);
  await defineRole(tenantId, "COOK", ["kitchen.orders.progress"]);
  await defineRole(tenantId, "KSUP", ["kitchen_menu", "kitchen_orders", "kitchen.orders.progress"]);
  await defineRole(tenantId, "RCASH", ["restaurant.orders.settle"]);
  await defineRole(tenantId, "HOST", ["restaurant.tables.view", "restaurant.reservations.view", "restaurant.reservations.manage"]);
  await defineRole(tenantId, "RMGR", ["restaurant.dashboard.view", "restaurant.tables.view", "restaurant.menu.view", "cashier.session.view", "cashier.session.review", "payments.refund", "reports"]);
  await defineRole(tenantId, "MULTI", ["restaurant.orders.take", "restaurant.orders.settle", "restaurant.tables.view", "kitchen.orders.progress"]);
}
async function menu(tenantId: string, propertyId: string) {
  return withTenant(tenantId, async (tx) => {
    const mains = await tx.menuCategory.create({ data: { tenantId, propertyId, name: "Mains" } });
    const drinks = await tx.menuCategory.create({ data: { tenantId, propertyId, name: "Drinks" } });
    const grill = await tx.kitchenStation.create({ data: { tenantId, propertyId, name: "Grill" } });
    const tilapia = await tx.menuItem.create({ data: { tenantId, propertyId, categoryId: mains.id, stationId: grill.id, name: "Grilled tilapia", price: 1200 } });
    const pilau = await tx.menuItem.create({ data: { tenantId, propertyId, categoryId: mains.id, name: "Pilau", price: 600 } });
    const soda = await tx.menuItem.create({ data: { tenantId, propertyId, categoryId: drinks.id, name: "Soda", price: 150 } });
    const burger = await tx.menuItem.create({ data: { tenantId, propertyId, categoryId: mains.id, name: "Beef burger", price: 800 } });
    const grp = await tx.menuItemOptionGroup.create({ data: { tenantId, menuItemId: burger.id, name: "Extras", minSelect: 0, maxSelect: 2 } });
    const cheese = await tx.menuItemOption.create({ data: { tenantId, groupId: grp.id, name: "Extra cheese", priceDelta: 100 } });
    await tx.menuItem.create({ data: { tenantId, propertyId, categoryId: drinks.id, name: "Sold-out juice", price: 200, available: false } });
    return { tilapia: tilapia.id, pilau: pilau.id, soda: soda.id, burger: burger.id, cheese: cheese.id };
  });
}
async function tables(tenantId: string, propertyId: string) {
  return withTenant(tenantId, async (tx) => {
    const area = await tx.restaurantDiningArea.create({ data: { tenantId, propertyId, name: "Terrace" } });
    const t1 = await tx.restaurantTable.create({ data: { tenantId, propertyId, diningAreaId: area.id, name: "T1", capacity: 4 } });
    const t2 = await tx.restaurantTable.create({ data: { tenantId, propertyId, diningAreaId: area.id, name: "T2", capacity: 2 } });
    const t3 = await tx.restaurantTable.create({ data: { tenantId, propertyId, diningAreaId: area.id, name: "T3", capacity: 6 } });
    return { t1: t1.id, t2: t2.id, t3: t3.id };
  });
}

async function main() {
  // ---- Hotel: P1 = Accommodation + Restaurant + Bar, P2 = Restaurant only (second branch)
  const T = await createTestTenant(2);
  const [P1, P2] = T.propertyIds;
  await withTenant(T.tenantId, async (tx) => {
    await tx.property.update({ where: { id: P1 }, data: { name: "Main Hotel" } });
    await tx.property.update({ where: { id: P2 }, data: { name: "Beach Annex" } });
  });
  await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "bar", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, P2);
  await restaurantRoles(T.tenantId);
  await defineRole(T.tenantId, "BCASH", ["bar.orders.settle"]);
  const waiter = await person(T.tenantId, "WAITER", "Wanjiku Waiter", P1);
  const waiter2 = await person(T.tenantId, "WAITER", "Wekesa Waiter", P1);
  const cook = await person(T.tenantId, "COOK", "Kamau Cook", P1);
  const ksup = await person(T.tenantId, "KSUP", "Kendi Kitchen", P1);
  const cashier = await person(T.tenantId, "RCASH", "Cheche Cashier", P1);
  const host = await person(T.tenantId, "HOST", "Halima Host", P1);
  const mgr = await person(T.tenantId, "RMGR", "Rono Manager", P1);
  const multi = await person(T.tenantId, "MULTI", "Mwende Multi", P1);
  const barCash = await person(T.tenantId, "BCASH", "Baraka Bar", P1);
  const gm = await person(T.tenantId, "GM", "Grace GM", P1);
  const m1 = await menu(T.tenantId, P1);
  const tb1 = await tables(T.tenantId, P1);
  // a checked-in hotel guest for charge-to-room
  const rt = await withTenant(T.tenantId, (tx) => tx.roomType.create({ data: { tenantId: T.tenantId, propertyId: P1, name: "Standard", basePrice: 5000 } }));
  const room = await withTenant(T.tenantId, (tx) => tx.room.create({ data: { tenantId: T.tenantId, propertyId: P1, roomTypeId: rt.id, label: "201", status: "OCCUPIED" } }));
  const guest = await withTenant(T.tenantId, (tx) => tx.guest.create({ data: { tenantId: T.tenantId, name: "Jane Mwangi", phone: "+254711000001", email: `g1.${run}@example.test` } }));
  const d = (o: number) => { const x = new Date(); x.setUTCHours(0, 0, 0, 0); x.setUTCDate(x.getUTCDate() + o); return x; };
  const stay = await withTenant(T.tenantId, (tx) => tx.reservation.create({ data: { tenantId: T.tenantId, propertyId: P1, roomId: room.id, guestId: guest.id, checkIn: d(-1), checkOut: d(3), status: "CHECKED_IN", bookedRoomRate: 5000 } }));
  // P2 (second branch) menu so the annex has its own data
  const m2 = await menu(T.tenantId, P2);
  await tables(T.tenantId, P2);

  // ---- Restaurant-only organization (no Accommodation anywhere)
  const R = await createTestTenant(1);
  const [RP] = R.propertyIds;
  await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, RP);
  await restaurantRoles(R.tenantId);
  const rWaiter = await person(R.tenantId, "WAITER", "Rhoda Waiter", RP);
  const rCook = await person(R.tenantId, "COOK", "Rashid Cook", RP);
  const rCash = await person(R.tenantId, "RCASH", "Rehema Cashier", RP);
  const rMgr = await person(R.tenantId, "RMGR", "Rufus Manager", RP);
  const rm = await menu(R.tenantId, RP);
  await tables(R.tenantId, RP);

  const out = {
    password: "password123",
    hotel: { tenantId: T.tenantId, main: P1, annex: P2, waiter, waiter2, cook, ksup, cashier, host, mgr, multi, barCash, gm, menu: m1, annexMenu: m2, tables: tb1, room: room.id, stay: stay.id },
    solo: { tenantId: R.tenantId, property: RP, waiter: rWaiter, cook: rCook, cashier: rCash, mgr: rMgr, menu: rm },
  };
  fs.writeFileSync(new URL("./seed-p4on5-out.json", import.meta.url), JSON.stringify(out, null, 2));
  console.log("seeded");
  await prisma.$disconnect();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
