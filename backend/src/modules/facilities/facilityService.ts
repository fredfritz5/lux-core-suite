import { Prisma, FacilityType, FacilityPricingMode } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { withFacilityLock, FacilityLockError } from "../../shared/redis/roomLock.js";
import { findOrCreateGuest, type GuestInput } from "../guests/guestService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

const EXCLUSION_VIOLATION_SQLSTATE = "23P01";

export class FacilityNotEnabledError extends Error {
  constructor(type: FacilityType) {
    super(`This tenant doesn't have ${type} enabled`);
  }
}

export class FacilityNotAvailableError extends Error {
  constructor(facilityId: string) {
    super(`Facility ${facilityId} is not available for the requested time`);
  }
}

export async function listFacilities(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.facility.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { property: true },
      orderBy: { createdAt: "desc" },
    }),
  );
}

interface CreateFacilityInput {
  propertyId: string;
  type: FacilityType;
  name: string;
  description?: string;
  capacity?: number;
  settings?: Record<string, unknown>;
  pricingMode?: FacilityPricingMode;
  basePrice: number;
}

// The type has to be one of this tenant's enabledFacilityTypes — Super
// Admin's plan-gating lever. Checked here in the service layer rather than
// the database, since which types are enabled can change independently of
// any facility already created.
export async function createFacility(tenantId: string, input: CreateFacilityInput) {
  return withTenant(tenantId, async (tx) => {
    const tenant = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    if (!tenant.enabledFacilityTypes.includes(input.type)) {
      throw new FacilityNotEnabledError(input.type);
    }
    return tx.facility.create({
      data: { tenantId, ...input, settings: input.settings as Prisma.InputJsonValue },
    });
  });
}

export async function deleteFacility(tenantId: string, facilityId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const facility = await tx.facility.findUniqueOrThrow({ where: { id: facilityId }, select: { propertyId: true } });
    assertPropertyContextMatch(facility.propertyId, contextPropertyId);
    return tx.facility.delete({ where: { id: facilityId } });
  });
}

// propertyId, when given, filters via the Facility relation (Booking
// itself has no propertyId column of its own) — lets a caller list every
// booking at one property, not just one they already know a facilityId
// for.
export async function listFacilityBookings(tenantId: string, facilityId?: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.facilityBooking.findMany({
      where: {
        facilityId,
        facility: propertyId ? { propertyId } : undefined,
      },
      include: { facility: true, guest: true },
      orderBy: { startsAt: "desc" },
    }),
  );
}

interface CreateFacilityBookingInput {
  tenantId: string;
  facilityId: string;
  guest: GuestInput;
  startsAt: Date;
  endsAt: Date;
  contextPropertyId?: string;
}

// The facility-booking counterpart to createReservation(): same shape
// (a fast-fail Redis lock in front of the real guarantee, the Postgres
// exclusion constraint that makes an overlapping booking impossible to
// commit regardless of which code path raced to insert it first).
export async function createFacilityBooking(input: CreateFacilityBookingInput) {
  return withFacilityLock(input.facilityId, () =>
    withTenant(input.tenantId, async (tx) => {
      const facility = await tx.facility.findUniqueOrThrow({ where: { id: input.facilityId }, select: { propertyId: true } });
      assertPropertyContextMatch(facility.propertyId, input.contextPropertyId);

      const guestRecord = await findOrCreateGuest(tx, input.tenantId, input.guest);

      try {
        return await tx.facilityBooking.create({
          data: {
            tenantId: input.tenantId,
            facilityId: input.facilityId,
            guestId: guestRecord.id,
            startsAt: input.startsAt,
            endsAt: input.endsAt,
          },
          include: { facility: true, guest: true },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientUnknownRequestError &&
          error.message.includes(EXCLUSION_VIOLATION_SQLSTATE)
        ) {
          throw new FacilityNotAvailableError(input.facilityId);
        }
        throw error;
      }
    }),
  );
}

export async function cancelFacilityBooking(tenantId: string, bookingId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const booking = await tx.facilityBooking.findUniqueOrThrow({
      where: { id: bookingId },
      include: { facility: { select: { propertyId: true } } },
    });
    assertPropertyContextMatch(booking.facility.propertyId, contextPropertyId);
    return tx.facilityBooking.update({ where: { id: bookingId }, data: { status: "CANCELLED" } });
  });
}

export async function checkFacilityAvailability(
  tenantId: string,
  facilityId: string,
  startsAt: Date,
  endsAt: Date,
): Promise<boolean> {
  return withTenant(tenantId, async (tx) => {
    const overlapping = await tx.facilityBooking.findFirst({
      where: {
        facilityId,
        status: "CONFIRMED",
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
      },
    });
    return !overlapping;
  });
}
