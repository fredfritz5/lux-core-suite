import type { GuestServiceCategory, GuestServiceRequestStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { getActiveReservation } from "../guestAuth/activeReservation.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { syncWorkAssignmentForEntity, closeWorkAssignmentsForEntity } from "../workAssignments/workAssignmentService.js";
import { publishEvent } from "../../shared/events/outbox.js";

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
    const request = await tx.guestServiceRequest.findUniqueOrThrow({
      where: { id },
      select: { status: true, propertyId: true, guestId: true, type: true, category: true },
    });
    assertPropertyContextMatch(request.propertyId, contextPropertyId);
    const statusActuallyChanged = request.status !== status;
    const updated = await tx.guestServiceRequest.update({ where: { id }, data: { status } });

    // Phase 3 (shared workforce foundation, 2026-08-31).
    if (status === "COMPLETED" || status === "CANCELLED") {
      await closeWorkAssignmentsForEntity(tx, tenantId, "guest_service_request", id, status);
    }

    // Phase 6.3 (guest-facing in-app notifications, 2026-08-31) — only the
    // two terminal, actionable states are worth telling the guest about;
    // REQUESTED/IN_PROGRESS are the guest's own starting point, not news
    // to them. Routed through the same transactional-outbox pattern every
    // other domain event already uses (see reservationService.ts), not a
    // direct notifyGuest call here — keeps this service ignorant of how
    // (or whether) notifications get delivered. Gated on statusActuallyChanged
    // (caught via live verification: re-PATCHing an already-COMPLETED
    // request — a double-click, or staff correcting then re-confirming —
    // fired a second, duplicate "completed" notification) — this status
    // field has no transition guard by design (see this function's own
    // comment above), so re-setting the same status is a normal, expected
    // call that must stay a no-op for anything guest-visible.
    if (statusActuallyChanged && (status === "COMPLETED" || status === "CANCELLED")) {
      await publishEvent(tx, tenantId, "guest_service_request.status_changed", {
        guestId: request.guestId,
        propertyId: request.propertyId,
        requestType: request.type,
        category: request.category,
        status,
      });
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
