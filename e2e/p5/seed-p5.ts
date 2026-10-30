// Fictional organizations for the Phase 5 Bar browser acceptance. Disposable TEST database only.
import { prisma } from "../../phase5-worktree/backend/src/shared/db/prisma.js";
import { installUnit } from "../../phase5-worktree/backend/src/modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../phase5-worktree/backend/src/modules/roles/roleService.js";
import { setRoleResources } from "../../phase5-worktree/backend/src/modules/permissions/permissionService.js";
import { createTestTenant, createTestStaff, createTestUser } from "../../phase5-worktree/backend/src/__tests__/security/testTenant.js";
import { withTenant } from "../../phase5-worktree/backend/src/shared/db/tenantContext.js";
import fs from "node:fs";

const run = Date.now().toString(36);
const email = (n: string) => `${n.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${run}@e2e-p5.test`;
const day = (o: number) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() + o); return d; };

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
async function barRoles(tenantId: string) {
  await defineRole(tenantId, "BWAITER", ["bar.orders.takeOwn", "bar.drinks.view", "bar.modifiers.view", "bar.seating.view"]);
  await defineRole(tenantId, "BPREP", ["bar.orders.progress"]);
  await defineRole(tenantId, "BCASHIER", ["bar.orders.view", "bar.orders.settle"]);
  await defineRole(tenantId, "BMGR", ["bar.dashboard.view", "bar.drinks.view", "bar.seating.view", "cashier.session.view", "cashier.session.review", "payments.refund", "reports"]);
  await defineRole(tenantId, "BLEGACY", ["bar.orders.view", "bar.orders.take", "bar.orders.settle"]);
  await defineRole(tenantId, "BMULTI", ["bar.orders.takeOwn", "bar.orders.progress", "bar.orders.settle", "bar.drinks.view", "bar.seating.view"]);
}
async function barMenu(tenantId: string, propertyId: string) {
  return withTenant(tenantId, async (tx) => {
    const beers = await tx.barDrinkCategory.create({ data: { tenantId, propertyId, name: "Beers" } });
    const spirits = await tx.barDrinkCategory.create({ data: { tenantId, propertyId, name: "Spirits" } });
    const tusker = await tx.barDrink.create({ data: { tenantId, propertyId, categoryId: beers.id, name: "Tusker", price: 300 } });
    const guinness = await tx.barDrink.create({ data: { tenantId, propertyId, categoryId: beers.id, name: "Guinness", price: 350 } });
    const whisky = await tx.barDrink.create({ data: { tenantId, propertyId, categoryId: spirits.id, name: "Whisky", price: 500 } });
    await tx.barDrink.create({ data: { tenantId, propertyId, categoryId: spirits.id, name: "Sold-out gin", price: 450, isAvailable: false } });
    const grp = await tx.barModifierGroup.create({ data: { tenantId, propertyId, name: "Mixer", minSelect: 0, maxSelect: 1 } });
    const soda = await tx.barModifier.create({ data: { tenantId, propertyId, groupId: grp.id, name: "Soda", priceDelta: 50 } });
    await tx.barDrinkModifierGroup.create({ data: { tenantId, propertyId, drinkId: whisky.id, modifierGroupId: grp.id } });
    const area = await tx.barArea.create({ data: { tenantId, propertyId, name: "Lounge" } });
    const t1 = await tx.barTable.create({ data: { tenantId, propertyId, areaId: area.id, name: "L1", capacity: 4 } });
    const t2 = await tx.barTable.create({ data: { tenantId, propertyId, areaId: area.id, name: "L2", capacity: 2 } });
    return { tusker: tusker.id, guinness: guinness.id, whisky: whisky.id, soda: soda.id, t1: t1.id, t2: t2.id };
  });
}

async function main() {
  // ---- Hotel: P1 = Accommodation + Restaurant + Bar ; P2 = Bar only (second branch)
  const T = await createTestTenant(2);
  const [P1, P2] = T.propertyIds;
  await withTenant(T.tenantId, async (tx) => {
    await tx.property.update({ where: { id: P1 }, data: { name: "Main Hotel" } });
    await tx.property.update({ where: { id: P2 }, data: { name: "Beach Annex" } });
  });
  await installUnit(T.tenantId, "accommodation", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "restaurant", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "bar", "ACTIVE", undefined, P1);
  await installUnit(T.tenantId, "bar", "ACTIVE", undefined, P2);
  await barRoles(T.tenantId);
  await defineRole(T.tenantId, "RWAITER", ["restaurant.orders.take", "restaurant.tables.view"]);
  await defineRole(T.tenantId, "RCASH", ["restaurant.orders.settle"]);
  const waiter = await person(T.tenantId, "BWAITER", "Wambui Barwaiter", P1);
  const waiter2 = await person(T.tenantId, "BWAITER", "Wanyama Barwaiter", P1);
  const prep = await person(T.tenantId, "BPREP", "Peter Pourer", P1);
  const cashier = await person(T.tenantId, "BCASHIER", "Carol Barcashier", P1);
  const mgr = await person(T.tenantId, "BMGR", "Mark Barmanager", P1);
  const annexMgr = await person(T.tenantId, "BMGR", "Anna Annexmanager", P2);
  const legacy = await person(T.tenantId, "BLEGACY", "Larry Legacy", P1);
  const multi = await person(T.tenantId, "BMULTI", "Mercy Multi", P1);
  const restWaiter = await person(T.tenantId, "RWAITER", "Rita Restwaiter", P1);
  const restCash = await person(T.tenantId, "RCASH", "Rex Restcashier", P1);
  const gm = await person(T.tenantId, "GM", "Grace GM", P1);
  const menu = await barMenu(T.tenantId, P1);
  await barMenu(T.tenantId, P2);
  // a Restaurant menu on the same property (independence), and a checked-in guest for charge-to-room
  const rm = await withTenant(T.tenantId, async (tx) => {
    const cat = await tx.menuCategory.create({ data: { tenantId: T.tenantId, propertyId: P1, name: "Mains" } });
    return (await tx.menuItem.create({ data: { tenantId: T.tenantId, propertyId: P1, categoryId: cat.id, name: "Pilau", price: 600 } })).id;
  });
  const rt = await withTenant(T.tenantId, (tx) => tx.roomType.create({ data: { tenantId: T.tenantId, propertyId: P1, name: "Standard", basePrice: 5000 } }));
  const room = await withTenant(T.tenantId, (tx) => tx.room.create({ data: { tenantId: T.tenantId, propertyId: P1, roomTypeId: rt.id, label: "301", status: "OCCUPIED" } }));
  const guest = await withTenant(T.tenantId, (tx) => tx.guest.create({ data: { tenantId: T.tenantId, name: "Jane Mwangi", phone: "+254711000001", email: `g1.${run}@example.test` } }));
  const stay = await withTenant(T.tenantId, (tx) => tx.reservation.create({ data: { tenantId: T.tenantId, propertyId: P1, roomId: room.id, guestId: guest.id, checkIn: day(-1), checkOut: day(3), status: "CHECKED_IN", bookedRoomRate: 5000 } }));

  // ---- Standalone Bar organization (no Accommodation, no Restaurant)
  const S = await createTestTenant(1);
  const [SP] = S.propertyIds;
  await installUnit(S.tenantId, "bar", "ACTIVE", undefined, SP);
  await barRoles(S.tenantId);
  const sWaiter = await person(S.tenantId, "BWAITER", "Sam Solowaiter", SP);
  const sPrep = await person(S.tenantId, "BPREP", "Sara Solobartender", SP);
  const sCash = await person(S.tenantId, "BCASHIER", "Simon Solocashier", SP);
  const sMgr = await person(S.tenantId, "BMGR", "Sofia Solomanager", SP);
  const sMenu = await barMenu(S.tenantId, SP);

  const out = {
    password: "password123",
    hotel: { tenantId: T.tenantId, main: P1, annex: P2, waiter, waiter2, prep, cashier, mgr, annexMgr, legacy, multi, restWaiter, restCash, gm, menu, restaurantItem: rm, room: room.id, stay: stay.id },
    solo: { tenantId: S.tenantId, property: SP, waiter: sWaiter, prep: sPrep, cashier: sCash, mgr: sMgr, menu: sMenu },
  };
  fs.writeFileSync(new URL("./seed-p5-out.json", import.meta.url), JSON.stringify(out, null, 2));
  console.log("seeded");
  await prisma.$disconnect();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
