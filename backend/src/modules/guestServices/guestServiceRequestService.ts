import type { GuestServiceCategory, GuestServiceRequestStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { getActiveReservation } from "../guestAuth/activeReservation.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { syncWorkAssignmentForEntity, closeWorkAssignmentsForEntity } from "../workAssignments/workAssignmentService.js";

// Covers both Housekeeping (extra towels, DND, make-up room...) and
// Concierge (taxi, wake-up call, tours...) — see the schema comment on
// GuestServiceRequest for why these share one model instead of two.
export async function createGuestServiceRequest(
  tenantId: string,
  guestId: string,
  input: { category: GuestServiceCategory; type: string; details?: string },
) {
  return withTenant(tenantId, async (tx) => {
    const reservation = await getActiveReservation(tx, guestId);
    return tx.guestServiceRequest.create({
      data: {
        tenantId,
        propertyId: reservation.propertyId,
        roomId: reservation.roomId,
        reservationId: reservation.id,
        guestId,
        category: input.category,
        type: input.type,
        details: input.details,
      },
    });
  });
}

export async function listMyGuestServiceRequests(tenantId: string, guestId: string, category?: GuestServiceCategory) {
  return withTenant(tenantId, (tx) =>
    tx.guestServiceRequest.findMany({
      where: { guestId, category },
      orderBy: { createdAt: "desc" },
    }),
  );
}

// Staff side — a plain status field, not a state machine: unlike
// Kitchen/Laundry (which model a real physical production line),
// these requests are simple enough that any status can reasonably follow
// any other (a request marked "in progress" by mistake just gets set back
// to "requested"), so enforcing strict transitions would only get in the
// way of a human correcting a mis-click.
export async function listGuestServiceRequests(
  tenantId: string,
  filters: { category?: GuestServiceCategory; propertyId?: string },
) {
  return withTenant(tenantId, (tx) =>
    tx.guestServiceRequest.findMany({
      where: { category: filters.category, propertyId: filters.propertyId },
      include: { room: true, guest: true, assignedToStaff: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export async function updateGuestServiceRequestStatus(
  tenantId: string,
  id: string,
  status: GuestServiceRequestStatus,
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const request = await tx.guestServiceRequest.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(request.propertyId, contextPropertyId);
    const updated = await tx.guestServiceRequest.update({ where: { id }, data: { status } });

    // Phase 3 (shared workforce foundation, 2026-08-31).
    if (status === "COMPLETED" || status === "CANCELLED") {
      await closeWorkAssignmentsForEntity(tx, tenantId, "guest_service_request", id, status);
    }

    return updated;
  });
}

// Phase D3 — optional work-allocation: hand this request to a specific
// staff member instead of leaving it in the shared department queue.
// `assignedToStaffId: null` explicitly un-assigns it back to the queue.
// Phase D3.1 — retargeted from User to Staff: the picker this feeds now
// lists real workforce records, not just people with logins.
export async function assignGuestServiceRequest(
  tenantId: string,
  id: string,
  assignedToStaffId: string | null,
  contextPropertyId?: string,
  assignedByStaffId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const request = await tx.guestServiceRequest.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(request.propertyId, contextPropertyId);
    const updated = await tx.guestServiceRequest.update({
      where: { id },
      data: { assignedToStaffId },
      include: { assignedToStaff: { select: { id: true, fullName: true } } },
    });

    // Phase 3 (shared workforce foundation, 2026-08-31).
    await syncWorkAssignmentForEntity(tx, {
      tenantId,
      propertyId: request.propertyId,
      businessUnitId: "accommodation",
      assignedEntityType: "guest_service_request",
      assignedEntityId: id,
      staffId: assignedToStaffId,
      assignedByStaffId,
    });

    return updated;
  });
}
