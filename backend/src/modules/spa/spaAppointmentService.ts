import { SpaAppointmentStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { assertValidSpaAppointmentTransition } from "./spaAppointmentStateMachine.js";
import { recordGenericPayment } from "../payments/paymentService.js";

// Phase D3 — Spa's own Order model: a single scheduled appointment, not
// a cart (see schema.prisma's SpaAppointment comment).

export class TherapistOrRoomPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected therapist or room does not belong to property ${propertyId}`);
  }
}

export class AppointmentNotCompletedForPaymentError extends Error {
  constructor() {
    super("Only a COMPLETED appointment can be paid.");
  }
}

export function listAppointments(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.spaAppointment.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        treatment: { select: { id: true, name: true } },
        therapist: { select: { id: true, name: true } },
        room: { select: { id: true, name: true } },
      },
      orderBy: { startTime: "desc" },
    }),
  );
}

interface CreateSpaAppointmentInput {
  treatmentId: string;
  therapistId?: string;
  roomId?: string;
  guestName?: string;
  staffId?: string;
  startTime: string;
  notes?: string;
}

export async function createSpaAppointment(tenantId: string, propertyId: string, input: CreateSpaAppointmentInput) {
  return withTenant(tenantId, async (tx) => {
    const treatment = await tx.spaTreatment.findUniqueOrThrow({ where: { id: input.treatmentId }, select: { propertyId: true, price: true } });
    if (treatment.propertyId !== propertyId) throw new TherapistOrRoomPropertyMismatchError(propertyId);

    if (input.therapistId) {
      const therapist = await tx.spaTherapist.findUniqueOrThrow({ where: { id: input.therapistId }, select: { propertyId: true } });
      if (therapist.propertyId !== propertyId) throw new TherapistOrRoomPropertyMismatchError(propertyId);
    }
    if (input.roomId) {
      const room = await tx.spaTreatmentRoom.findUniqueOrThrow({ where: { id: input.roomId }, select: { propertyId: true } });
      if (room.propertyId !== propertyId) throw new TherapistOrRoomPropertyMismatchError(propertyId);
    }

    return tx.spaAppointment.create({
      data: {
        tenantId,
        propertyId,
        treatmentId: input.treatmentId,
        therapistId: input.therapistId,
        roomId: input.roomId,
        guestName: input.guestName,
        staffId: input.staffId,
        startTime: new Date(input.startTime),
        // Price snapshot at booking time, same convention as every other
        // unit's line-item price snapshot.
        price: treatment.price,
        notes: input.notes,
      },
      include: { treatment: true, therapist: true, room: true },
    });
  });
}

async function transitionAppointment(tenantId: string, appointmentId: string, to: SpaAppointmentStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const appointment = await tx.spaAppointment.findUniqueOrThrow({ where: { id: appointmentId } });
    assertPropertyContextMatch(appointment.propertyId, contextPropertyId);
    assertValidSpaAppointmentTransition(appointment.status, to);
    return tx.spaAppointment.update({ where: { id: appointmentId }, data: { status: to } });
  });
}

export const startAppointment = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "IN_PROGRESS", contextPropertyId);

export const completeAppointment = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "COMPLETED", contextPropertyId);

export const cancelAppointment = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "CANCELLED", contextPropertyId);

export const markNoShow = (tenantId: string, appointmentId: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, appointmentId, "NO_SHOW", contextPropertyId);

// Settles through the shared, generalized Payment model
// (businessUnitId: "spa", referenceType: "spa_appointment") — same
// proof-of-standalone-POS pattern as payBarOrder/payCoffeeShopOrder.
export async function payAppointment(tenantId: string, appointmentId: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const appointment = await tx.spaAppointment.findUniqueOrThrow({ where: { id: appointmentId } });
    assertPropertyContextMatch(appointment.propertyId, contextPropertyId);
    if (appointment.status !== "COMPLETED") throw new AppointmentNotCompletedForPaymentError();

    await recordGenericPayment(tenantId, {
      propertyId: appointment.propertyId,
      businessUnitId: "spa",
      amount: Number(appointment.price),
      method: input.method,
      referenceType: "spa_appointment",
      referenceId: appointment.id,
    });

    return tx.spaAppointment.update({ where: { id: appointmentId }, data: { status: "PAID" } });
  });
}
