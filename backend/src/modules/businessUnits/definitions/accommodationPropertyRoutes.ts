import { Router } from "express";
import { z } from "zod";
import { RoomCategory, BedType, RoomAmenity, RoomStatus, Prisma, AccommodationUnitKind, UnitFurnishing, AccommodationOperatingModel } from "@prisma/client";
import { withTenant } from "../../../shared/db/tenantContext.js";
import { asyncHandler } from "../../../shared/http/asyncHandler.js";
import { requireAuth } from "../../auth/authMiddleware.js";
import { requirePermission } from "../../permissions/permissionMiddleware.js";
import { hasPermission } from "../../permissions/permissionService.js";
import { assertPropertyContextMatch, attachPropertyContext, PropertyMismatchError } from "../../../shared/http/propertyContext.js";
import { resolveStaffIdForUser } from "../../staff/staffService.js";
import {
  createUnits,
  decorateUnitsWithEligibility,
  presentUnit,
  updateUnit,
  type UnitAttributes,
} from "../../accommodation/unitService.js";
import { InventoryValidationError, RoomStatusNotEditableError } from "../../accommodation/inventoryErrors.js";
import { createRoomType } from "../../accommodation/roomTypeService.js";
import { QuickSetupError, quickSetupUnits } from "../../accommodation/quickSetupService.js";

function isNotFoundError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025";
}

function isForeignKeyError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003";
}

// EPIC1 Phase 10 gap-closure — rooms.@@unique([propertyId, label]) is the
// actual prevention; this just turns the raw P2002 into a message a staff
// member can act on instead of a generic 500.
function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

// Room labels sort naturally ("1, 2, 3, 9, 10, 11, 20, 100"), not
// lexicographically ("1, 10, 100, 2, 20, 3") — the DB's own
// orderBy: { label: "asc" } is a plain string sort, so this re-sorts the
// (small, per-property) result in memory rather than reaching for a
// Postgres natural-sort extension for what's a single query's worth of
// rows. Splits each label into alternating digit/non-digit runs and
// compares digit runs numerically — "K1" < "K2" < "K10", "101" < "102".
function naturalCompare(a: string, b: string): number {
  const chunk = /(\d+|\D+)/g;
  const aParts = a.match(chunk) ?? [a];
  const bParts = b.match(chunk) ?? [b];
  const len = Math.max(aParts.length, bParts.length);
  for (let i = 0; i < len; i++) {
    const ap = aParts[i] ?? "";
    const bp = bParts[i] ?? "";
    if (ap === bp) continue;
    const aNum = /^\d+$/.test(ap) ? Number(ap) : null;
    const bNum = /^\d+$/.test(bp) ? Number(bp) : null;
    if (aNum !== null && bNum !== null) return aNum - bNum;
    return ap < bp ? -1 : 1;
  }
  return 0;
}

// Room Types and Rooms — relocated from tenantRoutes.ts (which used to
// hold these alongside genuine Organization-level concerns like tenant
// signup and Staff CRUD). A room/room-type only means anything to an
// organization that rents out physical rooms — that's the Accommodation
// business unit specifically, not every organization on the platform, so
// these routes are owned and mounted by Accommodation's own definition
// (see ../accommodation.ts) via gateRouter, unlike Property CRUD itself
// (Platform Consolidation Phase B moved that to
// ../../properties/propertyRoutes.ts, mounted always-on in server.ts —
// a Property is a physical location, not an Accommodation-specific
// concept, and gating its creation behind Accommodation being installed
// was a real regression this split fixes).
const router = Router();

// Every field below optional except propertyId/name/basePrice — a room
// type is still creatable with just those three the way it always was;
// everything else is enrichment a property can fill in immediately or
// come back to later. Shared between create and update so the two never
// silently drift apart on what's a valid value.
const roomTypeDetailSchema = z.object({
  category: z.nativeEnum(RoomCategory).optional(),
  description: z.string().optional(),
  weekendPrice: z.coerce.number().positive().optional(),
  holidayPrice: z.coerce.number().positive().optional(),
  extraAdultCharge: z.coerce.number().nonnegative().optional(),
  extraChildCharge: z.coerce.number().nonnegative().optional(),
  maxAdults: z.coerce.number().int().positive().optional(),
  maxChildren: z.coerce.number().int().nonnegative().optional(),
  maxOccupancy: z.coerce.number().int().positive().optional(),
  numberOfBeds: z.coerce.number().int().positive().optional(),
  bedConfiguration: z.array(z.nativeEnum(BedType)).optional(),
  sizeSqm: z.coerce.number().positive().optional(),
  sizeSqft: z.coerce.number().positive().optional(),
  amenities: z.array(z.nativeEnum(RoomAmenity)).optional(),
  includesLaundry: z.boolean().optional(),
  smokingAllowed: z.boolean().optional(),
  petsAllowed: z.boolean().optional(),
  partiesAllowed: z.boolean().optional(),
  extraBedAllowed: z.boolean().optional(),
  childrenAllowed: z.boolean().optional(),
  visibility: z.boolean().optional(),
  minStay: z.coerce.number().int().positive().optional(),
  maxStay: z.coerce.number().int().positive().optional(),
  instantBooking: z.boolean().optional(),
  advanceBookingWindowDays: z.coerce.number().int().nonnegative().optional(),
  cancellationPolicy: z.string().optional(),
  refundPolicy: z.string().optional(),
  videoTourUrl: z.string().url().optional(),
  tour360Url: z.string().url().optional(),
});

router.post(
  "/room-types",
  requireAuth,
  // Branch isolation — was writing parsed.data.propertyId straight to the
  // database with no check; attachPropertyContext both validates it
  // against the tenant and enforces the caller's own branch restriction
  // (see propertyContext.ts), and the handler below uses the enforced
  // value rather than the raw body field.
  attachPropertyContext,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        propertyId: z.string(),
        name: z.string().min(1),
        basePrice: z.coerce.number().positive(),
      })
      .and(roomTypeDetailSchema)
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!req.propertyContext?.propertyId) {
      res.status(400).json({ error: "Select a property before creating a room type." });
      return;
    }

    const tenantId = req.auth!.tenantId;
    // UX-5: the shared service the Excel import and quick setup also use.
    const { propertyId: _ignoredBodyProperty, ...roomTypeData } = parsed.data;
    const roomType = await createRoomType({ tenantId, propertyId: req.propertyContext.propertyId, data: roomTypeData });
    res.status(201).json(roomType);
  }),
);

router.get(
  "/room-types",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const roomTypes = await withTenant(tenantId, (tx) =>
      tx.roomType.findMany({ where: propertyId ? { propertyId } : undefined, orderBy: { createdAt: "asc" } }),
    );
    res.json(roomTypes);
  }),
);

router.patch(
  "/room-types/:id",
  requireAuth,
  // This route's own assertPropertyContextMatch call below was silently
  // inert without this — req.propertyContext was always undefined with no
  // middleware populating it, so the check never actually ran.
  attachPropertyContext,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ name: z.string().min(1).optional(), basePrice: z.coerce.number().positive().optional() })
      .and(roomTypeDetailSchema)
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    try {
      const roomType = await withTenant(tenantId, async (tx) => {
        const existing = await tx.roomType.findUniqueOrThrow({ where: { id: req.params.id }, select: { propertyId: true } });
        assertPropertyContextMatch(existing.propertyId, req.propertyContext?.propertyId);
        return tx.roomType.update({ where: { id: req.params.id }, data: parsed.data });
      });
      res.json(roomType);
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Room type not found" });
        return;
      }
      throw error;
    }
  }),
);

// P2 Package 1 (A2) — the unit attributes every room writer accepts. All
// optional; nullable ones can be cleared with null. propertyId is never
// taken from here: it is the enforced req.propertyContext.propertyId.
const unitDetailSchema = z.object({
  name: z.string().optional(),
  floor: z.string().optional(),
  wing: z.string().optional(),
  buildingId: z.string().min(1).nullable().optional(),
  unitKind: z.nativeEnum(AccommodationUnitKind).optional(),
  furnishing: z.nativeEnum(UnitFurnishing).nullable().optional(),
  bedrooms: z.coerce.number().int().min(0).max(50).nullable().optional(),
  bathrooms: z.coerce.number().min(0).max(50).multipleOf(0.5).nullable().optional(),
  sizeSqm: z.coerce.number().positive().max(100000).nullable().optional(),
  parentUnitId: z.string().min(1).nullable().optional(),
  isSellable: z.boolean().optional(),
  accessInstructions: z.string().max(2000).nullable().optional(),
});
const eligibleModelsSchema = z.array(z.nativeEnum(AccommodationOperatingModel)).max(5).optional();

function unitAttributes(data: z.infer<typeof unitDetailSchema>): UnitAttributes {
  const { name, floor, wing, buildingId, unitKind, furnishing, bedrooms, bathrooms, sizeSqm, parentUnitId, isSellable, accessInstructions } = data;
  return { name, floor, wing, buildingId, unitKind, furnishing, bedrooms, bathrooms, sizeSqm, parentUnitId, isSellable, accessInstructions };
}

// Shared refusal mapping for every unit writer (INV-01 / INV-02 / composite
// and building consistency) — a 400/409 the operator can act on, never a 500.
function respondInventoryError(res: import("express").Response, error: unknown): boolean {
  if (error instanceof InventoryValidationError) {
    res.status(400).json({ error: error.message, code: error.code });
    return true;
  }
  if (error instanceof RoomStatusNotEditableError) {
    res.status(409).json({ error: error.message, code: "ROOM_STATUS_USE_STATE_MACHINE" });
    return true;
  }
  return false;
}

async function canSeeAccessInstructions(req: import("express").Request): Promise<boolean> {
  return hasPermission(req.auth!.tenantId, req.auth!.role, "accommodation.inventory.manage");
}

router.post(
  "/rooms",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.inventory.manage"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ propertyId: z.string(), roomTypeId: z.string(), label: z.string().min(1), eligibleModels: eligibleModelsSchema })
      .and(unitDetailSchema)
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!req.propertyContext?.propertyId) {
      res.status(400).json({ error: "Select a property before creating a room." });
      return;
    }

    const tenantId = req.auth!.tenantId;
    try {
      const [room] = await createUnits({
        tenantId,
        propertyId: req.propertyContext.propertyId,
        roomTypeId: parsed.data.roomTypeId,
        labels: [parsed.data.label],
        attributes: unitAttributes(parsed.data),
        eligibleModels: parsed.data.eligibleModels,
        actorStaffId: await resolveStaffIdForUser(tenantId, req.auth!.userId),
      });
      res.status(201).json(presentUnit(room, await canSeeAccessInstructions(req)));
    } catch (error) {
      if (respondInventoryError(res, error)) return;
      if (isUniqueConstraintError(error)) {
        res.status(409).json({ error: `A room labeled "${parsed.data.label}" already exists at this property.` });
        return;
      }
      throw error;
    }
  }),
);

// Bulk creation takes an explicit array of labels rather than a
// count-and-pattern generator — the frontend's "quick-fill" helper (a
// prefix + starting number + count) builds that array client-side, which
// keeps this endpoint's own validation simple (each label just a
// non-empty string) and lets an owner freely hand-edit any label — a
// gap in numbering, a non-numeric label — before submitting.
router.post(
  "/rooms/bulk",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.inventory.manage"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        propertyId: z.string(),
        roomTypeId: z.string(),
        labels: z.array(z.string().min(1)).min(1).max(200),
        eligibleModels: eligibleModelsSchema,
      })
      .and(unitDetailSchema)
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!req.propertyContext?.propertyId) {
      res.status(400).json({ error: "Select a property before creating rooms." });
      return;
    }

    const { roomTypeId, labels, eligibleModels } = parsed.data;
    const propertyId = req.propertyContext.propertyId;
    const tenantId = req.auth!.tenantId;
    // Duplicates within the pasted/generated batch itself (e.g. the
    // "quick-fill" prefix+count helper re-run with an overlapping range)
    // would otherwise surface as an opaque P2002 naming neither label.
    const seen = new Set<string>();
    const batchDuplicate = labels.find((label) => (seen.has(label) ? true : (seen.add(label), false)));
    if (batchDuplicate) {
      res.status(400).json({ error: `"${batchDuplicate}" appears more than once in this list.` });
      return;
    }
    try {
      const rooms = await createUnits({
        tenantId,
        propertyId,
        roomTypeId,
        labels,
        attributes: unitAttributes(parsed.data),
        eligibleModels,
        actorStaffId: await resolveStaffIdForUser(tenantId, req.auth!.userId),
      });
      const canSee = await canSeeAccessInstructions(req);
      res.status(201).json(rooms.map((room) => presentUnit(room, canSee)));
    } catch (error) {
      if (respondInventoryError(res, error)) return;
      if (isUniqueConstraintError(error)) {
        res.status(409).json({ error: "One or more of these room labels already exist at this property." });
        return;
      }
      throw error;
    }
  }),
);

// UX-5 — "12 Standard Rooms and 8 Deluxe Rooms" in one all-or-nothing step.
// Same domain services as every other writer (see quickSetupService.ts). The
// property is the enforced req.propertyContext one, never the body's.
const quickSetupSchema = z.object({
  propertyId: z.string(),
  groups: z
    .array(
      z
        .object({
          roomTypeId: z.string().min(1).optional(),
          name: z.string().trim().min(1).max(120).optional(),
          basePrice: z.coerce.number().positive().max(99999999.99).optional(),
          maxAdults: z.coerce.number().int().positive().max(50).optional(),
          maxChildren: z.coerce.number().int().nonnegative().max(50).optional(),
          count: z.coerce.number().int().min(1).max(200),
          // Printable label text only; control characters never reach a room label.
          // eslint-disable-next-line no-control-regex
          labelPrefix: z.string().max(20).regex(/^[^ -]*$/).optional(),
          startNumber: z.coerce.number().int().min(0).max(99999).optional(),
        })
        .refine((g) => Boolean(g.roomTypeId) !== Boolean(g.name), { message: "Choose an existing room type or enter a name for a new one." })
        .refine((g) => !g.name || g.basePrice !== undefined, { message: "A new room type needs a nightly rate." }),
    )
    .min(1)
    .max(20),
});

router.post(
  "/rooms/quick-setup",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.inventory.manage"),
  asyncHandler(async (req, res) => {
    const parsed = quickSetupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    if (!req.propertyContext?.propertyId) {
      res.status(400).json({ error: "Select a property before adding rooms." });
      return;
    }
    if (parsed.data.groups.reduce((n, g) => n + g.count, 0) > 200) {
      res.status(400).json({ error: "Add at most 200 units at a time." });
      return;
    }
    const tenantId = req.auth!.tenantId;
    try {
      const result = await quickSetupUnits({
        tenantId,
        propertyId: req.propertyContext.propertyId,
        groups: parsed.data.groups,
        actorStaffId: await resolveStaffIdForUser(tenantId, req.auth!.userId),
        canCreateRoomTypes: await hasPermission(tenantId, req.auth!.role, "properties"),
      });
      res.status(201).json(result);
    } catch (error) {
      if (error instanceof QuickSetupError) {
        res.status(error.status).json({ error: error.message, code: error.code, ...(error.conflicts ? { conflicts: error.conflicts } : {}) });
        return;
      }
      if (respondInventoryError(res, error)) return;
      if (isUniqueConstraintError(error)) {
        res.status(409).json({ error: "One of these room numbers was taken a moment ago. Nothing was added; try again.", code: "LABEL_CONFLICT" });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/rooms",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    const decorated = await withTenant(tenantId, async (tx) => {
      const rooms = await tx.room.findMany({
        where: propertyId ? { propertyId } : undefined,
        include: {
          roomType: true,
          property: true,
          building: true,
          assignedTo: { select: { id: true, email: true } },
          assignedToStaff: { select: { id: true, fullName: true } },
        },
        orderBy: { label: "asc" },
      });
      return decorateUnitsWithEligibility(tx, rooms);
    });
    const canSee = await canSeeAccessInstructions(req);
    // Response shape is the existing room shape plus additive fields
    // (building, unit attributes, eligibleModels) — no existing field changes.
    const sorted = [...decorated].sort((a, b) => naturalCompare(a.room.label, b.room.label));
    res.json(sorted.map(({ room, eligibleModels }) => ({ ...presentUnit(room, canSee), eligibleModels })));
  }),
);

router.patch(
  "/rooms/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.inventory.manage"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        roomTypeId: z.string().optional(),
        label: z.string().min(1).optional(),
        // INV-02 — kept in the schema only so the existing room editor,
        // which resubmits the current status, keeps working; any real status
        // change is refused by updateUnit (409). Status transitions go
        // through roomStatusRoutes (state machine) only.
        status: z.nativeEnum(RoomStatus).optional(),
      })
      .and(unitDetailSchema)
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    try {
      const room = await updateUnit({
        tenantId,
        roomId: req.params.id,
        contextPropertyId: req.propertyContext?.propertyId,
        roomTypeId: parsed.data.roomTypeId,
        label: parsed.data.label,
        status: parsed.data.status,
        attributes: unitAttributes(parsed.data),
      });
      res.json(presentUnit(room, await canSeeAccessInstructions(req)));
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Room not found" });
        return;
      }
      if (respondInventoryError(res, error)) return;
      if (isUniqueConstraintError(error)) {
        res.status(409).json({ error: `A room labeled "${parsed.data.label}" already exists at this property.` });
        return;
      }
      throw error;
    }
  }),
);

class RoomHasComponentsError extends Error {}

router.delete(
  "/rooms/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("accommodation.inventory.manage"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    try {
      await withTenant(tenantId, async (tx) => {
        const existing = await tx.room.findUniqueOrThrow({ where: { id: req.params.id }, select: { propertyId: true } });
        assertPropertyContextMatch(existing.propertyId, req.propertyContext?.propertyId);
        // A composite parent cannot be removed out from under its components.
        if ((await tx.room.count({ where: { parentUnitId: req.params.id } })) > 0) throw new RoomHasComponentsError();
        await tx.room.delete({ where: { id: req.params.id } });
      });
      res.status(204).end();
    } catch (error) {
      if (isNotFoundError(error) || error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Room not found" });
        return;
      }
      if (error instanceof RoomHasComponentsError) {
        res.status(409).json({ error: "This unit has component units. Detach or delete its components first." });
        return;
      }
      // A room with real history (reservations, folio charges, ...) can't
      // be hard-deleted without orphaning that history — same "archive,
      // don't destroy" principle as everywhere else records have real
      // transactions behind them. Mark it OUT_OF_SERVICE/OUT_OF_ORDER via
      // the housekeeping/maintenance status actions instead (the generic
      // PATCH above no longer changes status — INV-02).
      if (isForeignKeyError(error)) {
        res.status(409).json({ error: "This room has reservation history and can't be deleted. Mark it Out of Service instead." });
        return;
      }
      throw error;
    }
  }),
);

export default router;
