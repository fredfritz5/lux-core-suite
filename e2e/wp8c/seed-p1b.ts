// Fictional organizations for WP-8C browser acceptance. Runs ONLY against the disposable test database
// (the runner script loads the test connection strings into this process; nothing is printed).
import { prisma } from "../../backend/src/shared/db/prisma.js";
import { installUnit } from "../../backend/src/modules/businessUnits/businessUnitService.js";
import { createCustomRole } from "../../backend/src/modules/roles/roleService.js";
import { setRoleResources } from "../../backend/src/modules/permissions/permissionService.js";
import { assignRole } from "../../backend/src/modules/staff/roleAssignmentService.js";
import { createTestTenant, createTestStaff, createTestUser } from "../../backend/src/__tests__/security/testTenant.js";
import { withTenant } from "../../backend/src/shared/db/tenantContext.js";
import fs from "node:fs";

const run = Date.now().toString(36);
const email = (n: string) => `${n.toLowerCase().replace(/[^a-z0-9]+/g, ".")}.${run}@e2e-wp8c.test`;

async function person(tenantId: string, role: string, name: string, propertyId: string | null, unit: string | null = null) {
  const userId = await createTestUser(tenantId, role);
  const e = email(name);
  await prisma.user.update({ where: { id: userId }, data: { email: e } });
  const staffId = await createTestStaff(tenantId, { userId, primaryPropertyId: propertyId });
  await withTenant(tenantId, (tx) => tx.staff.update({ where: { id: staffId }, data: { fullName: name, primaryBusinessUnitId: unit } }));
  return { userId, staffId, email: e };
}

async function main() {
  // Hotel group: two branches. Accommodation at both, Restaurant + Bar at the main hotel only.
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
    ["WAITER", ["kitchen_orders", "restaurant.tables.view", "restaurant.dashboard.view"]],
    ["CASHIER", ["payments"]],
    ["RECEPTION", ["reservations", "accommodation.reservations.view"]],
    ["NARROW_WAITER", ["restaurant.orders.take", "restaurant.tables.view"]],
  ] as [string, never[]][]) {
    await createCustomRole(T.tenantId, { key, name: key[0] + key.slice(1).toLowerCase(), scope: "ORGANIZATION" });
    await setRoleResources(T.tenantId, key, keys);
  }
  const owner = await person(T.tenantId, "OWNER", "Olivia Owner", null);
  const gm = await person(T.tenantId, "GM", "Gina Manager", P1);
  const waiter = await person(T.tenantId, "WAITER", "Wanjiru Waiter", P1, "restaurant");
  const multi = await person(T.tenantId, "WAITER", "Mwangi Multirole", P1, "restaurant"); // waiter @Main + reception @Annex
  const nina = await person(T.tenantId, "NARROW_WAITER", "Nina Narrowwaiter", P1, "restaurant");
  const ned = await person(T.tenantId, "NARROW_WAITER", "Ned Narrowwaiter", P1, "restaurant");
  const bar = await person(T.tenantId, "WAITER", "Brian Barfly", P1, "restaurant");
  const mkOrder = async (staffId: string, guest: string) => (await withTenant(T.tenantId, (tx) => tx.kitchenOrder.create({ data: { tenantId: T.tenantId, propertyId: P1, guestName: guest, takenByStaffId: staffId } }))).id;
  const orderNina = await mkOrder(nina.staffId, "Guest of Nina");
  const orderNed = await mkOrder(ned.staffId, "Guest of Ned");
  const ownerActor = { userId: owner.userId, role: "OWNER", unrestricted: true as const };
  await assignRole(T.tenantId, ownerActor, multi.staffId, { roleKey: "RECEPTION", propertyId: P2 }, undefined);

  // Standalone Restaurant organization (no Accommodation anywhere).
  const R = await createTestTenant(1);
  await withTenant(R.tenantId, (tx) => tx.property.update({ where: { id: R.propertyIds[0] }, data: { name: "Savanna Grill" } }));
  await installUnit(R.tenantId, "restaurant", "ACTIVE", undefined, R.propertyIds[0]);
  await createCustomRole(R.tenantId, { key: "WAITER", name: "Waiter", scope: "ORGANIZATION" });
  await setRoleResources(R.tenantId, "WAITER", ["kitchen_orders", "restaurant.tables.view", "restaurant.dashboard.view"]);
  const ownerR = await person(R.tenantId, "OWNER", "Rita Restaurateur", null);
  const waiterR = await person(R.tenantId, "WAITER", "Ruth Restaurantwaiter", R.propertyIds[0], "restaurant");

  const out = {
    password: "password123",
    hotel: { tenantId: T.tenantId, main: P1, annex: P2, owner, gm, waiter, multi, bar, nina, ned, orderNina, orderNed },
    restaurant: { tenantId: R.tenantId, branch: R.propertyIds[0], owner: ownerR, waiter: waiterR },
  };
  fs.writeFileSync(new URL("./seed-out.json", import.meta.url), JSON.stringify(out, null, 2));
  console.log("seeded", Object.keys(out));
  await prisma.$disconnect();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
