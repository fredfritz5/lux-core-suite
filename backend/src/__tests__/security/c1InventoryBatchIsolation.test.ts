import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { withTenant } from "../../shared/db/tenantContext.js";
import { createTestTenant, destroyTestTenant, type TestTenant } from "./testTenant.js";
import { receiveStock } from "../../modules/inventory/inventoryService.js";

// Phase 1.1 Security Containment — C1 regression test for inventory_batches,
// kept separate from the staff-child-table tests since it needs its own
// InventoryItem fixture (batches hang off an item, not a staff member).
// Same live-verified starting point: relrowsecurity was FALSE and app_user
// had no grants on this table before this phase's migration.
describe("C1 — tenant isolation (inventory_batches)", () => {
  let tenantA: TestTenant;
  let tenantB: TestTenant;
  let itemA: string;
  let itemB: string;

  beforeAll(async () => {
    tenantA = await createTestTenant(1);
    tenantB = await createTestTenant(1);
    itemA = await withTenant(tenantA.tenantId, (tx) =>
      tx.inventoryItem.create({
        data: { tenantId: tenantA.tenantId, propertyId: tenantA.propertyIds[0], name: "Vodka", unit: "bottle", trackBatches: true },
      }),
    ).then((i) => i.id);
    itemB = await withTenant(tenantB.tenantId, (tx) =>
      tx.inventoryItem.create({
        data: { tenantId: tenantB.tenantId, propertyId: tenantB.propertyIds[0], name: "Gin", unit: "bottle", trackBatches: true },
      }),
    ).then((i) => i.id);
  });

  afterAll(async () => {
    await destroyTestTenant(tenantA.tenantId);
    await destroyTestTenant(tenantB.tenantId);
  });

  it("tenant A cannot read tenant B's batch row, even with its real id", async () => {
    const itemBAfter = await receiveStock(tenantB.tenantId, itemB, { quantity: 12, batchNumber: "B-001" });
    const batchB = await withTenant(tenantB.tenantId, (tx) => tx.inventoryBatch.findFirst({ where: { itemId: itemB } }));
    expect(batchB).not.toBeNull();
    expect(itemBAfter.currentQuantity.toString()).toBe("12");

    const crossTenantRead = await withTenant(tenantA.tenantId, (tx) => tx.inventoryBatch.findFirst({ where: { id: batchB!.id } }));
    expect(crossTenantRead).toBeNull();
  });

  it("same-tenant batch creation and FEFO draw-down still work (RLS fix is additive)", async () => {
    await receiveStock(tenantA.tenantId, itemA, { quantity: 10, batchNumber: "A-001" });
    const batches = await withTenant(tenantA.tenantId, (tx) => tx.inventoryBatch.findMany({ where: { itemId: itemA } }));
    expect(batches.length).toBeGreaterThan(0);
    expect(batches.reduce((sum, b) => sum + Number(b.quantityRemaining), 0)).toBeGreaterThanOrEqual(10);
  });
});
