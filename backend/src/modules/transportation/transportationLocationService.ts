import type { TransferLocationType } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export function listLocations(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.transferLocation.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { _count: { select: { pickupServices: true, dropoffServices: true } } },
    }),
  );
}

export function createLocation(
  tenantId: string,
  propertyId: string,
  input: { name: string; address?: string; type?: TransferLocationType; displayOrder?: number },
) {
  return withTenant(tenantId, (tx) =>
    tx.transferLocation.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        address: input.address,
        type: input.type ?? "OTHER",
        displayOrder: input.displayOrder ?? 0,
      },
    }),
  );
}

export async function updateLocation(
  tenantId: string,
  id: string,
  input: { name?: string; address?: string; type?: TransferLocationType; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.transferLocation.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.transferLocation.update({ where: { id }, data: input });
  });
}

// A location referenced by any TransferService — as either its pickup
// or its dropoff point — can't be deleted until those services are
// updated or removed first. Same reasoning as PoolArea's multi-count
// guard: a raw Postgres FK-RESTRICT error should never surface as an
// ugly 500.
export class TransferLocationInUseError extends Error {}

export async function deleteLocation(tenantId: string, id: string, contextPropertyId?: string): Promise<void> {
  await withTenant(tenantId, async (tx) => {
    const existing = await tx.transferLocation.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    const [pickupCount, dropoffCount] = await Promise.all([
      tx.transferService.count({ where: { pickupLocationId: id } }),
      tx.transferService.count({ where: { dropoffLocationId: id } }),
    ]);
    if (pickupCount + dropoffCount > 0) throw new TransferLocationInUseError(id);
    await tx.transferLocation.delete({ where: { id } });
  });
}
