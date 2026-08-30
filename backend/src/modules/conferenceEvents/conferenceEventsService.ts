import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { listMediaAssetsForLinkedIds } from "../media/mediaService.js";
import type { ConferenceVenueAmenity } from "@prisma/client";

export class ParentPropertyMismatchError extends Error {}

// --- Venues ---

// EPIC1 Phase 10 gap-closure — CONFERENCE_VENUE joins the same
// "photograph a physical space" pattern PoolArea/Facility already use
// (poolAreaService.listAreas's identical shape).
export async function listVenues(tenantId: string, propertyId?: string) {
  const venues = await withTenant(tenantId, (tx) =>
    tx.conferenceVenue.findMany({
      where: { tenantId, propertyId },
      orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
      include: { seatingConfigurations: { orderBy: { createdAt: "asc" } } },
    }),
  );

  const imageByVenueId = await listMediaAssetsForLinkedIds(
    tenantId,
    "CONFERENCE_VENUE",
    venues.map((v) => v.id),
  );

  return venues.map((v) => ({ ...v, imageUrl: imageByVenueId.get(v.id) ?? null }));
}

export function createVenue(
  tenantId: string,
  propertyId: string,
  input: { name: string; description?: string; capacity: number; displayOrder?: number; amenities?: ConferenceVenueAmenity[] },
) {
  return withTenant(tenantId, (tx) =>
    tx.conferenceVenue.create({
      data: {
        tenantId,
        propertyId,
        name: input.name,
        description: input.description,
        capacity: input.capacity,
        displayOrder: input.displayOrder ?? 0,
        amenities: input.amenities,
      },
    }),
  );
}

export async function updateVenue(
  tenantId: string,
  id: string,
  input: {
    name?: string;
    description?: string;
    capacity?: number;
    displayOrder?: number;
    isActive?: boolean;
    amenities?: ConferenceVenueAmenity[];
  },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.conferenceVenue.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    return tx.conferenceVenue.update({ where: { id }, data: input });
  });
}

// A seating configuration has no meaning outside its one venue, so it
// cascades away with it — same reasoning as SpaPackageItem, not
// Restaurant's independently-meaningful tables (which block deletion
// instead). No guard class needed here.
export async function deleteVenue(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.conferenceVenue.findUniqueOrThrow({ where: { id }, select: { propertyId: true } });
    assertPropertyContextMatch(existing.propertyId, contextPropertyId);
    await tx.conferenceSeatingConfiguration.deleteMany({ where: { venueId: id } });
    await tx.conferenceVenue.delete({ where: { id } });
  });
}

// --- Seating Configurations ---

export async function addSeatingConfiguration(
  tenantId: string,
  venueId: string,
  input: { name: string; capacity: number },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const venue = await tx.conferenceVenue.findUniqueOrThrow({ where: { id: venueId }, select: { propertyId: true } });
    assertPropertyContextMatch(venue.propertyId, contextPropertyId);
    return tx.conferenceSeatingConfiguration.create({
      data: { tenantId, propertyId: venue.propertyId, venueId, name: input.name, capacity: input.capacity },
    });
  });
}

export async function removeSeatingConfiguration(tenantId: string, venueId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const venue = await tx.conferenceVenue.findUniqueOrThrow({ where: { id: venueId }, select: { propertyId: true } });
    assertPropertyContextMatch(venue.propertyId, contextPropertyId);
    return tx.conferenceSeatingConfiguration.deleteMany({ where: { id, venueId } });
  });
}

// --- Dashboard ---
// Deliberately no booking/revenue metrics — no booking engine exists yet
// this phase (matches every prior unit's getDashboardStats).
export async function getDashboardStats(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [venues, seatingConfigurationCount] = await Promise.all([
      tx.conferenceVenue.findMany({ where: { tenantId, propertyId, isActive: true }, select: { capacity: true } }),
      tx.conferenceSeatingConfiguration.count({ where: { tenantId, propertyId } }),
    ]);

    return {
      venueCount: venues.length,
      seatingConfigurationCount,
      totalCapacity: venues.reduce((sum, v) => sum + v.capacity, 0),
    };
  });
}
