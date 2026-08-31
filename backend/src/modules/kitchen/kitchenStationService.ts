import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

// Restaurant Business Unit Program, Phase 5 (kitchen station routing) —
// Owner-configurable stations (Hot Kitchen/Cold Kitchen/Grill/Pastry/
// Bakery/Drinks/Dessert are examples, not fixed values), the same
// reasoning MenuCategory already established for categories.

export function listKitchenStations(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.kitchenStation.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { assignedStaff: { select: { id: true, fullName: true } } },
    }),
  );
}

export function createKitchenStation(tenantId: string, propertyId: string, input: { name: string; displayOrder?: number }) {
  return withTenant(tenantId, (tx) =>
    tx.kitchenStation.create({
      data: { tenantId, propertyId, name: input.name, displayOrder: input.displayOrder ?? 0 },
    }),
  );
}

export async function updateKitchenStation(
  tenantId: string,
  id: string,
  input: Partial<{ name: string; isActive: boolean; displayOrder: number }>,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.kitchenStation.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.kitchenStation.update({ where: { id }, data: input });
  });
}

export class StationStaffPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`That staff member is not assigned to property ${propertyId}`);
  }
}

// Phase 2 (staff-linking pattern extension, 2026-08-31) — same
// Staff-vs-User separation pattern as transportationDriverService
// .linkDriverToStaff, adapted for an operational "who's on this station
// right now" assignment (nullable, no uniqueness) rather than an
// identity link.
export async function assignKitchenStationStaff(tenantId: string, id: string, staffId: string | null, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const station = await tx.kitchenStation.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(station.propertyId, contextPropertyId);

    if (staffId) {
      const staff = await tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { primaryPropertyId: true } });
      if (staff.primaryPropertyId && staff.primaryPropertyId !== station.propertyId) {
        throw new StationStaffPropertyMismatchError(station.propertyId);
      }
    }

    return tx.kitchenStation.update({ where: { id }, data: { assignedStaffId: staffId } });
  });
}

export async function deleteKitchenStation(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.kitchenStation.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    // Unassign rather than block deletion — a MenuItem pointing at a
    // deleted station just goes back to "no station assigned", same
    // relaxed-on-delete stance ON DELETE SET NULL already gives the FK.
    await tx.menuItem.updateMany({ where: { stationId: id }, data: { stationId: null } });
    return tx.kitchenStation.delete({ where: { id } });
  });
}

// The actual "make station data useful" feature — stationId/stationName
// were already real, snapshotted-per-line fields (see KitchenOrderItem's
// own schema comment), but nothing ever read them back grouped by
// station; a cook at the Grill had no way to see just their own queue
// without scanning every open order. This is that read: every
// not-yet-ready, not-voided line currently snapshotted to one station,
// across every order still in active production (PENDING/PREPARING —
// READY/DELIVERED/PAID/VOIDED/CANCELLED lines are no longer "to do"),
// oldest first so a cook naturally works front-to-back. Combo lines are
// deliberately excluded (see the schema comment this function's own
// comment continues from) — a combo can span several stations, so
// routing the whole line to just one would be wrong; only plain
// menu-item lines have a single station.
export async function getKitchenStationQueue(tenantId: string, stationId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const station = await tx.kitchenStation.findUniqueOrThrow({ where: { id: stationId }, select: { propertyId: true } });
    assertPropertyContextMatch(station.propertyId, contextPropertyId);

    const items = await tx.kitchenOrderItem.findMany({
      where: {
        stationId,
        voidedAt: null,
        kitchenOrder: { status: { in: ["PENDING", "PREPARING"] } },
      },
      include: {
        menuItem: { select: { name: true } },
        kitchenOrder: {
          select: {
            id: true,
            status: true,
            orderType: true,
            guestName: true,
            createdAt: true,
            restaurantTable: { select: { name: true } },
          },
        },
      },
      orderBy: { kitchenOrder: { createdAt: "asc" } },
    });

    return items.map((item) => ({
      orderItemId: item.id,
      itemName: item.menuItem?.name ?? "Item",
      variantName: item.variantName,
      quantity: item.quantity,
      orderId: item.kitchenOrder.id,
      orderStatus: item.kitchenOrder.status,
      orderType: item.kitchenOrder.orderType,
      tableName: item.kitchenOrder.restaurantTable?.name ?? null,
      guestName: item.kitchenOrder.guestName,
      orderedAt: item.kitchenOrder.createdAt,
    }));
  });
}
