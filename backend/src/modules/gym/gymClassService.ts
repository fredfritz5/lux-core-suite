import { GymClassBookingStatus } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { findOrCreateGuest } from "../guests/guestService.js";

// EPIC 1 gap-closure — a real scheduled class, distinct from a 1:1 PT
// appointment (gymPersonalTrainingService, which needs a real EXCLUDE
// constraint) and from a plain gym-floor check-in (gymAttendanceService).
// A class is a capacity-N resource, not single-resource-exclusive, so
// its "double-booking prevention" is an application-level count check
// inside the same transaction — same pattern Pool & Recreation uses for
// activity capacity — not a Postgres EXCLUDE constraint.

export class TrainerPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected trainer does not belong to property ${propertyId}`);
  }
}

export function listClasses(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymClass.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { trainer: { select: { id: true, name: true } }, bookings: { where: { status: { not: "CANCELLED" } } } },
      orderBy: { startTime: "desc" },
    }),
  );
}

interface CreateClassInput {
  name: string;
  description?: string;
  trainerId?: string;
  capacity?: number;
  startTime: string;
  endTime: string;
  price?: number;
}

export async function createClass(tenantId: string, propertyId: string, input: CreateClassInput) {
  return withTenant(tenantId, async (tx) => {
    if (input.trainerId) {
      const trainer = await tx.gymTrainer.findUniqueOrThrow({ where: { id: input.trainerId }, select: { propertyId: true } });
      if (trainer.propertyId !== propertyId) throw new TrainerPropertyMismatchError(propertyId);
    }
    return tx.gymClass.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        description: input.description,
        trainerId: input.trainerId,
        capacity: input.capacity ?? 10,
        startTime: new Date(input.startTime),
        endTime: new Date(input.endTime),
        price: input.price,
      },
      include: { trainer: true },
    });
  });
}

export async function updateClass(
  tenantId: string,
  id: string,
  input: { name?: string; description?: string; capacity?: number; isActive?: boolean },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymClass.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.gymClass.update({ where: { id }, data: input });
  });
}

export async function deleteClass(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.gymClass.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    await tx.gymClassBooking.deleteMany({ where: { classId: id } });
    return tx.gymClass.delete({ where: { id } });
  });
}

export class ClassFullError extends Error {
  constructor() {
    super("This class is fully booked.");
  }
}

interface BookClassInput {
  memberId?: string;
  guestId?: string;
  guestName?: string;
  guestPhone?: string;
}

export async function bookClass(tenantId: string, classId: string, input: BookClassInput, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const gymClass = await tx.gymClass.findUniqueOrThrow({ where: { id: classId } });
    assertPropertyContextMatch(gymClass.propertyId, contextPropertyId);

    // Capacity check inside the same transaction — counts every
    // not-yet-cancelled booking against the class's fixed capacity.
    // Application-level (not a DB constraint) because capacity is N, not
    // 1 — the same tool Pool & Recreation uses for activity capacity.
    const activeCount = await tx.gymClassBooking.count({ where: { classId, status: { not: "CANCELLED" } } });
    if (activeCount >= gymClass.capacity) throw new ClassFullError();

    const guestId = input.guestId ?? (input.guestPhone ? (await findOrCreateGuest(tx, tenantId, { name: input.guestName ?? "Guest", phone: input.guestPhone })).id : undefined);

    return tx.gymClassBooking.create({
      data: {
        tenantId,
        propertyId: gymClass.propertyId,
        classId,
        memberId: input.memberId,
        guestId,
        guestName: input.guestName,
      },
      include: { class: true, member: true, guest: true },
    });
  });
}

const VALID_BOOKING_TRANSITIONS: Record<GymClassBookingStatus, GymClassBookingStatus[]> = {
  BOOKED: ["ATTENDED", "NO_SHOW", "CANCELLED"],
  ATTENDED: [],
  NO_SHOW: [],
  CANCELLED: [],
};

export class InvalidClassBookingTransitionError extends Error {
  constructor(from: GymClassBookingStatus, to: GymClassBookingStatus) {
    super(`Cannot move a class booking from ${from} to ${to}`);
  }
}

async function transitionBooking(tenantId: string, id: string, to: GymClassBookingStatus, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.gymClassBooking.findUniqueOrThrow({ where: { id } });
    assertPropertyContextMatch(booking.propertyId, contextPropertyId);
    if (!VALID_BOOKING_TRANSITIONS[booking.status].includes(to)) throw new InvalidClassBookingTransitionError(booking.status, to);
    return tx.gymClassBooking.update({ where: { id }, data: { status: to } });
  });
}

export const markAttended = (tenantId: string, id: string, contextPropertyId?: string) => transitionBooking(tenantId, id, "ATTENDED", contextPropertyId);
export const markClassNoShow = (tenantId: string, id: string, contextPropertyId?: string) => transitionBooking(tenantId, id, "NO_SHOW", contextPropertyId);
export const cancelClassBooking = (tenantId: string, id: string, contextPropertyId?: string) => transitionBooking(tenantId, id, "CANCELLED", contextPropertyId);
