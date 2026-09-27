import type { MediaCategory, Prisma } from "@prisma/client";

// WP-3 (media route property/branch isolation) — MediaAsset has no
// propertyId column at all (confirmed directly against schema.prisma):
// just tenantId, category, and a polymorphic linkedToId ("a room id, a
// facility id, a guest id for a profile photo, or null for a tenant-wide
// asset like a homepage hero image" — the model's own comment). Property
// ownership for most categories therefore has to be *derived*, per
// category, from whatever linkedToId actually points at — there is no
// single column to compare the way every other WP in this program has
// been able to (assertPropertyContextMatch against a real propertyId
// field). This module is that derivation, built without any schema
// change, per Phase 3's own classification of this package (EXTEND, no
// migration expected) and confirmed workable by checking each of the
// categories below actually has a required propertyId column on its
// target model.
//
// Two categories of MediaCategory:
//   - Genuinely tenant-wide (never property-scoped, regardless of
//     linkedToId): confirmed from actual frontend call sites, not
//     guessed — GALLERY is uploaded from the tenant Settings page
//     (dashboard.settings.tsx), HERO from the guest-facing public
//     homepage (both organization-level, no property selection
//     involved). OTHER and PROFILE have no frontend caller at all today
//     (PROFILE would be a guest profile photo — Guest itself has no
//     propertyId in this schema, so even if built later it couldn't be
//     property-scoped the way the other categories are) — both treated
//     the same conservative way as GALLERY/HERO rather than guessed at.
//   - Property-scoped via linkedToId: every other category, each
//     resolved against its own target table's required propertyId
//     column.
const TENANT_WIDE_CATEGORIES = new Set<MediaCategory>(["GALLERY", "HERO", "OTHER", "PROFILE"]);

export function isTenantWideCategory(category: MediaCategory): boolean {
  return TENANT_WIDE_CATEGORIES.has(category);
}

// Resolves what linkedToId actually points at, for every property-scoped
// category, scoped to tenantId so a cross-tenant id can never resolve to
// anything (the same tenant-isolation discipline as every other lookup
// in this codebase, not a new exception). Returns undefined when the
// category is tenant-wide (nothing to resolve) or the linked row simply
// doesn't exist (a stale/invalid/cross-tenant id) — both cases the
// caller must treat as "no property could be proven," never as "assume
// tenant-wide," which is the exact fail-closed distinction this package
// exists to enforce.
export async function resolveLinkedPropertyId(
  tx: Prisma.TransactionClient,
  tenantId: string,
  category: MediaCategory,
  linkedToId: string | undefined,
): Promise<string | undefined> {
  if (!linkedToId || isTenantWideCategory(category)) return undefined;

  switch (category) {
    case "ROOM":
      return (await tx.room.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "FACILITY":
      return (await tx.facility.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "RESTAURANT_MENU_ITEM":
      return (await tx.menuItem.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "SPA_TREATMENT":
      return (await tx.spaTreatment.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "SPA_THERAPIST":
      return (await tx.spaTherapist.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "GYM_TRAINER":
      return (await tx.gymTrainer.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "COFFEE_MENU_ITEM":
      return (await tx.coffeeShopMenuItem.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "BAR_DRINK":
      return (await tx.barDrink.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "POOL_AREA":
      return (await tx.poolArea.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "POOL_INSTRUCTOR":
      return (await tx.poolInstructor.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "VEHICLE":
      return (await tx.vehicle.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "DRIVER":
      return (await tx.driver.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    case "CONFERENCE_VENUE":
      return (await tx.conferenceVenue.findFirst({ where: { id: linkedToId, tenantId }, select: { propertyId: true } }))?.propertyId;
    default:
      return undefined;
  }
}

// The reverse direction, for listing a whole category scoped to one
// property (e.g. "every ROOM photo belonging to Property A") when the
// caller didn't ask for one specific linkedToId. Empty array (never
// "everything") for a tenant-wide category or an unrecognized one — the
// same fail-closed default as resolveLinkedPropertyId, applied to a set
// instead of a single id.
export async function listLinkedIdsForProperty(
  tx: Prisma.TransactionClient,
  tenantId: string,
  category: MediaCategory,
  propertyId: string,
): Promise<string[]> {
  if (isTenantWideCategory(category)) return [];

  switch (category) {
    case "ROOM":
      return (await tx.room.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "FACILITY":
      return (await tx.facility.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "RESTAURANT_MENU_ITEM":
      return (await tx.menuItem.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "SPA_TREATMENT":
      return (await tx.spaTreatment.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "SPA_THERAPIST":
      return (await tx.spaTherapist.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "GYM_TRAINER":
      return (await tx.gymTrainer.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "COFFEE_MENU_ITEM":
      return (await tx.coffeeShopMenuItem.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "BAR_DRINK":
      return (await tx.barDrink.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "POOL_AREA":
      return (await tx.poolArea.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "POOL_INSTRUCTOR":
      return (await tx.poolInstructor.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "VEHICLE":
      return (await tx.vehicle.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "DRIVER":
      return (await tx.driver.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    case "CONFERENCE_VENUE":
      return (await tx.conferenceVenue.findMany({ where: { tenantId, propertyId }, select: { id: true } })).map((r) => r.id);
    default:
      return [];
  }
}
