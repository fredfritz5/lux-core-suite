import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export class ParentPropertyMismatchError extends Error {}

// --- Cabanas ---

export function listCabanas(tenantId: string, poolId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.poolCabana.findMany({
      where: { tenantId, poolId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { pool: { select: { id: true, name: true } } },
    }),
  );
}

export function createCabana(
  tenantId: string,
  propertyId: string,
  input: { poolId: string; name: string; capacity: number; price: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const pool = await tx.poolArea.findUniqueOrThrow({ where: { id: input.poolId }, select: { propertyId: true } });
    if (pool.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.poolCabana.create({
      data: {
        tenantId,
        propertyId,
        poolId: input.poolId,
        name: input.name,
        capacity: input.capacity,
        price: input.price,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateCabana(
  tenantId: string,
  id: string,
  input: { name?: string; capacity?: number; price?: number; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolCabana.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolCabana.update({ where: { id }, data: input });
  });
}

export async function deleteCabana(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolCabana.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolCabana.delete({ where: { id } });
  });
}

// --- Loungers ---

export function listLoungers(tenantId: string, poolId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.poolLounger.findMany({
      where: { tenantId, poolId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { pool: { select: { id: true, name: true } } },
    }),
  );
}

export function createLounger(tenantId: string, propertyId: string, input: { poolId: string; name: string; displayOrder?: number }) {
  return withTenant(tenantId, async (tx) => {
    const pool = await tx.poolArea.findUniqueOrThrow({ where: { id: input.poolId }, select: { propertyId: true } });
    if (pool.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    return tx.poolLounger.create({
      data: { tenantId, propertyId, poolId: input.poolId, name: input.name, displayOrder: input.displayOrder ?? 0 },
    });
  });
}

export async function updateLounger(
  tenantId: string,
  id: string,
  input: { name?: string; displayOrder?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolLounger.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolLounger.update({ where: { id }, data: input });
  });
}

export async function deleteLounger(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolLounger.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolLounger.delete({ where: { id } });
  });
}

// --- Equipment ---

export function listEquipment(tenantId: string, poolId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.poolEquipmentItem.findMany({
      where: { tenantId, poolId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { pool: { select: { id: true, name: true } } },
    }),
  );
}

export function createEquipment(
  tenantId: string,
  propertyId: string,
  input: { poolId?: string; name: string; description?: string; quantity?: number; rentalPrice: number; displayOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    if (input.poolId) {
      const pool = await tx.poolArea.findUniqueOrThrow({ where: { id: input.poolId }, select: { propertyId: true } });
      if (pool.propertyId !== propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.poolEquipmentItem.create({
      data: {
        tenantId,
        propertyId,
        poolId: input.poolId,
        name: input.name,
        description: input.description,
        quantity: input.quantity ?? 1,
        rentalPrice: input.rentalPrice,
        displayOrder: input.displayOrder ?? 0,
      },
    });
  });
}

export async function updateEquipment(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    quantity?: number;
    rentalPrice?: number;
    poolId?: string | null;
    displayOrder?: number;
    isActive?: boolean;
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolEquipmentItem.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    if (input.poolId) {
      const pool = await tx.poolArea.findUniqueOrThrow({ where: { id: input.poolId }, select: { propertyId: true } });
      if (pool.propertyId !== existing.propertyId) throw new ParentPropertyMismatchError();
    }
    return tx.poolEquipmentItem.update({ where: { id }, data: input });
  });
}

export async function deleteEquipment(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.poolEquipmentItem.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.poolEquipmentItem.delete({ where: { id } });
  });
}
