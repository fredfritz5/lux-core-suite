import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";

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

    // P1-A — Staff.primaryPropertyId is an optional relation whose database
    // default is ON DELETE SET NULL, so deleting a branch used to silently
    // un-assign everyone working there. In a multi-branch organization an
    // un-assigned login is refused everywhere (NO_ACCESS), so this quietly
    // locked people out. Refuse instead; the Owner moves or removes them first.
    const assignedStaff = await tx.staff.count({ where: { primaryPropertyId: propertyId } });
    if (assignedStaff > 0) {
      throw new PropertyHasHistoryError(
        `${assignedStaff} staff member${assignedStaff === 1 ? " is" : "s are"} assigned to this branch. Move them to another branch (or remove them) before deleting it.`,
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
    // Room deletion cascades its unit_model_eligibility rows (configuration).
    await tx.room.deleteMany({ where: { propertyId } });
    await tx.roomType.deleteMany({ where: { propertyId } });
    // P2 Package 1 — buildings and the property's model activations are
    // configuration, same category as rooms/room types above.
    await tx.building.deleteMany({ where: { propertyId } });
    await tx.accommodationModelActivation.deleteMany({ where: { propertyId } });
    const deleted = await tx.property.delete({ where: { id: propertyId } });
    // P1 — branch removal is an organization-level event. propertyId is
    // null on the row (the branch no longer exists, and tenant-level rows
    // are Owner-only in the audit viewer); the id is kept as resourceId.
    await recordAuditEvent(tx, tenantId, {
      action: "property.deleted",
      resourceType: "property",
      resourceId: deleted.id,
      propertyId: null,
      changes: [{ field: "name", from: deleted.name }],
    });
  });
}
