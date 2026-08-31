import { withTenant } from "../../shared/db/tenantContext.js";

export class PropertyHasHistoryError extends Error {}

// A property can only be deleted once it's genuinely never been used —
// any reservation, kitchen order, laundry request, security log, guest
// service request, staff activity, purchase order, or expense against it
// blocks deletion outright. Payments aren't checked directly since every
// Payment requires a reservationId, so the reservation count already
// covers them. Anything with real history has to be dealt with by hand
// (or a future "archive" feature), never silently destroyed.
export async function deleteProperty(tenantId: string, propertyId: string) {
  return withTenant(tenantId, async (tx) => {
    const [
      reservationCount,
      kitchenOrderCount,
      laundryRequestCount,
      securityLogCount,
      guestServiceRequestCount,
      staffActivityLogCount,
      purchaseOrderCount,
      expenseCount,
      facilityBookingCount,
    ] = await Promise.all([
      tx.reservation.count({ where: { propertyId } }),
      tx.kitchenOrder.count({ where: { propertyId } }),
      tx.laundryRequest.count({ where: { propertyId } }),
      tx.securityLog.count({ where: { propertyId } }),
      tx.guestServiceRequest.count({ where: { propertyId } }),
      tx.staffActivityLog.count({ where: { propertyId } }),
      tx.purchaseOrder.count({ where: { propertyId } }),
      tx.expense.count({ where: { propertyId } }),
      tx.facilityBooking.count({ where: { facility: { propertyId } } }),
    ]);

    const hasHistory =
      reservationCount > 0 ||
      kitchenOrderCount > 0 ||
      laundryRequestCount > 0 ||
      securityLogCount > 0 ||
      guestServiceRequestCount > 0 ||
      staffActivityLogCount > 0 ||
      purchaseOrderCount > 0 ||
      expenseCount > 0 ||
      facilityBookingCount > 0;

    if (hasHistory) {
      throw new PropertyHasHistoryError(
        "This property has real history (reservations, orders, or other records) and can't be deleted.",
      );
    }

    // Nothing but setup/config data exists at this point — safe to remove
    // in dependency order (children before the rows they reference).
    //
    // businessUnitInstallation has a required FK to Property with the
    // Prisma-default ON DELETE RESTRICT (see the
    // 20260818090000_property_and_installation_scoping migration) — any
    // branch with a Business Unit ever activated on it (not "real
    // history," just config, same category as room/roomType below) blocks
    // property.delete() outright with a raw FK violation unless its
    // installation rows are cleared first.
    await tx.businessUnitInstallation.deleteMany({ where: { propertyId } });
    await tx.channel.deleteMany({ where: { room: { propertyId } } });
    await tx.menuItemOption.deleteMany({ where: { group: { menuItem: { propertyId } } } });
    await tx.menuItemOptionGroup.deleteMany({ where: { menuItem: { propertyId } } });
    await tx.menuItem.deleteMany({ where: { propertyId } });
    await tx.facilityBooking.deleteMany({ where: { facility: { propertyId } } });
    await tx.facility.deleteMany({ where: { propertyId } });
    await tx.room.deleteMany({ where: { propertyId } });
    await tx.roomType.deleteMany({ where: { propertyId } });
    await tx.property.delete({ where: { id: propertyId } });
  });
}
