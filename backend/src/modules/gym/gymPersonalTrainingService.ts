import { GymPTAppointmentStatus, type Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { registerOrderSettlementHandler } from "../payments/orderSettlementRegistry.js";
import { findOrCreateGuest } from "../guests/guestService.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Tax/service-charge rates come from Gym's own settings page
// (dashboard.gym.settings.tsx) via the same generic
// BusinessUnitInstallation.settings bag every unit uses — see
// barOrderService.getBarOrderBalance's identical fix for the full
// reasoning (Restaurant gap-closure, applied here for parity).
async function applyTaxAndServiceCharge(tenantId: string, subtotal: number): Promise<number> {
  const settings = (await getConfig(tenantId, "gym")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxAmount = round2(subtotal * (taxRatePercent / 100));
  const serviceChargeAmount = round2(subtotal * (serviceChargePercent / 100));
  return round2(subtotal + taxAmount + serviceChargeAmount);
}

// EPIC 1 gap-closure — a one-on-one Personal Training session: the same
// single-resource-exclusive shape as a Spa appointment (one trainer, one
// slot), so it gets the same real double-booking guarantee (a Postgres
// EXCLUDE constraint on trainerId + time range — see migration), not
// just an application-level check. Deliberately its own model, not a
// GymClass — a class is capacity-N and needs no such exclusivity.

export class TrainerPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected trainer does not belong to property ${propertyId}`);
  }
}

export class RoomPropertyMismatchError extends Error {
  constructor(roomId: string, propertyId: string) {
    super(`Room ${roomId} does not belong to property ${propertyId}`);
  }
}

export class AppointmentOverlapError extends Error {
  constructor() {
    super("This trainer is already booked for an overlapping time.");
  }
}

// A Postgres EXCLUDE constraint violation (code 23P01) surfaces through
// Prisma as an untyped PrismaClientUnknownRequestError — no `.code`/
// `.meta` to check (those are only populated for errors Prisma itself
// recognizes, like P2002). The constraint name only shows up in the raw
// error message text — same fix applied to Spa's identical bug this
// session (isOverlapConstraintError previously checked a Prisma error
// code that never occurs for this case, so the real 409 always leaked
// as an unhandled 500).
function isOverlapConstraintError(error: unknown): boolean {
  return error instanceof Error && /no_overlapping_trainer_appointments/.test(error.message);
}

export function listAppointments(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymPersonalTrainingAppointment.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: {
        trainer: { select: { id: true, name: true } },
        member: { select: { id: true, fullName: true } },
        guest: { select: { id: true, name: true, phone: true } },
        room: { select: { id: true, label: true } },
      },
      orderBy: { startTime: "desc" },
    }),
  );
}

interface CreateAppointmentInput {
  trainerId: string;
  memberId?: string;
  guestName?: string;
  guestPhone?: string;
  guestId?: string;
  startTime: string;
  durationMinutes: number;
  price: number;
  notes?: string;
  // EPIC1 Phase 7 gap-closure — bill this session to a hotel guest's
  // room, mirroring createBarOrder's roomId param exactly.
  roomId?: string;
}

export async function createAppointment(tenantId: string, propertyId: string, input: CreateAppointmentInput) {
  return withTenant(tenantId, async (tx) => {
    const trainer = await tx.gymTrainer.findUniqueOrThrow({ where: { id: input.trainerId }, select: { propertyId: true } });
    if (trainer.propertyId !== propertyId) throw new TrainerPropertyMismatchError(propertyId);
    if (input.roomId) {
      const room = await tx.room.findUniqueOrThrow({ where: { id: input.roomId }, select: { propertyId: true } });
      if (room.propertyId !== propertyId) throw new RoomPropertyMismatchError(input.roomId, propertyId);
    }

    const currentStay = input.roomId
      ? await tx.reservation.findFirst({ where: { roomId: input.roomId, status: "CHECKED_IN" }, orderBy: { checkIn: "desc" } })
      : null;

    const guestId = input.guestId ?? (input.guestPhone ? (await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone })).id : undefined);
    const startTime = new Date(input.startTime);
    const endsAt = new Date(startTime.getTime() + input.durationMinutes * 60000);

    try {
      return await tx.gymPersonalTrainingAppointment.create({
        data: {
          tenantId,
          propertyId,
          trainerId: input.trainerId,
          memberId: input.memberId,
          guestId,
          guestName: input.guestName,
          startTime,
          endsAt,
          price: input.price,
          notes: input.notes,
          roomId: input.roomId,
          reservationId: currentStay?.id,
        },
        include: { trainer: true, member: true, guest: true },
      });
    } catch (error) {
      if (isOverlapConstraintError(error)) throw new AppointmentOverlapError();
      throw error;
    }
  });
}

export class InvalidAppointmentTransitionError extends Error {
  constructor(from: GymPTAppointmentStatus, to: GymPTAppointmentStatus) {
    super(`Cannot move an appointment from ${from} to ${to}`);
  }
}

const VALID_TRANSITIONS: Record<GymPTAppointmentStatus, GymPTAppointmentStatus[]> = {
  BOOKED: ["COMPLETED", "CANCELLED", "NO_SHOW"],
  COMPLETED: ["PAID"],
  PAID: [],
  CANCELLED: [],
  NO_SHOW: [],
};

async function transitionAppointment(tenantId: string, id: string, to: GymPTAppointmentStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const appt = await tx.gymPersonalTrainingAppointment.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(appt.propertyId, contextPropertyId);
    if (!VALID_TRANSITIONS[appt.status].includes(to)) throw new InvalidAppointmentTransitionError(appt.status, to);
    return tx.gymPersonalTrainingAppointment.update({ where: { id }, data: { status: to } });
  });
}

export const completeAppointment = (tenantId: string, id: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, id, "COMPLETED", contextPropertyId);
export const cancelAppointment = (tenantId: string, id: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, id, "CANCELLED", contextPropertyId);
export const markNoShow = (tenantId: string, id: string, contextPropertyId?: string) =>
  transitionAppointment(tenantId, id, "NO_SHOW", contextPropertyId);

export class AppointmentNotCompletedForPaymentError extends Error {
  constructor() {
    super("Only a COMPLETED appointment can be paid.");
  }
}

// EPIC1 Phase 7 gap-closure — same refusal Bar/Coffee Shop/Laundry/
// Transportation apply to a reservation-linked order: a room-charged
// session rides the guest's folio, settled at checkout, not paid here
// directly.
export class AppointmentNotPayableError extends Error {
  constructor() {
    super("This session is billed to the guest's room and settles at checkout.");
  }
}

export async function payAppointment(tenantId: string, id: string, input: { method: "CASH" | "CARD" }, contextPropertyId?: string) {
  // Read + validate inside a short transaction; the CARD branch below
  // makes a slow external HTTP call to Razzo Pay (initiateGatewayPayment)
  // and must not hold a Prisma interactive transaction open for that —
  // same split payBarOrder/payKitchenOrder already use.
  const { appt, amount } = await withTenant(tenantId, async (tx) => {
    const appt = await tx.gymPersonalTrainingAppointment.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(appt.propertyId, contextPropertyId);
    if (appt.status !== "COMPLETED") throw new AppointmentNotCompletedForPaymentError();
    if (appt.reservationId) throw new AppointmentNotPayableError();
    const amount = await applyTaxAndServiceCharge(tenantId, Number(appt.price));
    return { appt, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId: appt.propertyId,
      businessUnitId: "gym",
      referenceType: "gym_pt_appointment",
      referenceId: appt.id,
      amount,
      method: "CARD",
      transactionDesc: `Gym PT Appointment ${appt.id}`,
    });
    // Stays COMPLETED (not yet PAID) until the gateway webhook confirms
    // payment, at which point settleGymPtAppointmentIfCompleted (below)
    // flips it to PAID via the orderSettlementRegistry — mirrors the
    // CASH branch below, which does the same thing inline instead.
    return { ...appt, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  return withTenant(tenantId, async (tx) => {
    await recordGenericPayment(tenantId, {
      propertyId: appt.propertyId,
      businessUnitId: "gym",
      amount,
      method: "CASH",
      referenceType: "gym_pt_appointment",
      referenceId: appt.id,
    });

    return tx.gymPersonalTrainingAppointment.update({ where: { id }, data: { status: "PAID" } });
  });
}

// Razzo Pay integration (2026-09-15) — closes the gap payAppointment's
// own CARD branch flags: a CARD payment only completes asynchronously
// (the gateway webhook), so this is what flips a still-COMPLETED
// appointment to PAID once it does, mirroring the CASH branch above.
// Idempotent/defensive, same shape as
// barOrderService.settleBarOrderIfFullyPaid.
async function settleGymPtAppointmentIfCompleted(tx: Prisma.TransactionClient, tenantId: string, appointmentId: string): Promise<void> {
  const appt = await tx.gymPersonalTrainingAppointment.findUnique({ where: { id: appointmentId } });
  if (!appt || appt.status !== "COMPLETED") return;
  await tx.gymPersonalTrainingAppointment.update({ where: { id: appointmentId }, data: { status: "PAID" } });
}

registerOrderSettlementHandler("gym_pt_appointment", settleGymPtAppointmentIfCompleted);
