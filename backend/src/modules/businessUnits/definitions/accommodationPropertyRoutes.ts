import { Router } from "express";
import { z } from "zod";
import { RoomCategory, BedType, RoomAmenity } from "@prisma/client";
import { withTenant } from "../../../shared/db/tenantContext.js";
import { asyncHandler } from "../../../shared/http/asyncHandler.js";
import { requireAuth } from "../../auth/authMiddleware.js";
import { requirePermission } from "../../permissions/permissionMiddleware.js";
import { deleteProperty, PropertyHasHistoryError } from "../../tenants/propertyService.js";

// Properties, Room Types, and Rooms — relocated from tenantRoutes.ts
// (which used to hold these alongside genuine Organization-level concerns
// like tenant signup and Staff CRUD). Property/Room/RoomType only mean
// anything to an organization that rents out physical rooms — that's the
// Accommodation business unit specifically, not every organization on the
// platform, so these routes are owned and mounted by Accommodation's own
// definition (see ../accommodation.ts) instead of being always-on. Every
// handler below is unchanged from its original tenantRoutes.ts form —
// this is a relocation, not a rewrite. Gating on Accommodation being
// installed happens where this router is mounted (see
// ../accommodation.ts's use of gateRouter), not in this file.
const router = Router();

router.post(
  "/properties",
  requireAuth,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = z.object({ name: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    const property = await withTenant(tenantId, (tx) =>
      tx.property.create({ data: { tenantId, name: parsed.data.name } }),
    );
    res.status(201).json(property);
  }),
);

router.get(
  "/properties",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const properties = await withTenant(tenantId, (tx) =>
      tx.property.findMany({ orderBy: { createdAt: "asc" } }),
    );
    res.json(properties);
  }),
);

router.delete(
  "/properties/:id",
  requireAuth,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    try {
      await deleteProperty(req.auth!.tenantId, req.params.id);
      res.status(204).end();
    } catch (error) {
      if (error instanceof PropertyHasHistoryError) {
        res.status(409).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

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

    const tenantId = req.auth!.tenantId;
    const roomType = await withTenant(tenantId, (tx) =>
      tx.roomType.create({ data: { tenantId, ...parsed.data } }),
    );
    res.status(201).json(roomType);
  }),
);

router.get(
  "/room-types",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const roomTypes = await withTenant(tenantId, (tx) =>
      tx.roomType.findMany({ where: propertyId ? { propertyId } : undefined, orderBy: { createdAt: "asc" } }),
    );
    res.json(roomTypes);
  }),
);

router.patch(
  "/room-types/:id",
  requireAuth,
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
    const roomType = await withTenant(tenantId, (tx) =>
      tx.roomType.update({ where: { id: req.params.id }, data: parsed.data }),
    );
    res.json(roomType);
  }),
);

const roomDetailSchema = z.object({
  name: z.string().optional(),
  floor: z.string().optional(),
  wing: z.string().optional(),
});

router.post(
  "/rooms",
  requireAuth,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({ propertyId: z.string(), roomTypeId: z.string(), label: z.string().min(1) })
      .and(roomDetailSchema)
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    const room = await withTenant(tenantId, (tx) =>
      tx.room.create({ data: { tenantId, ...parsed.data } }),
    );
    res.status(201).json(room);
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
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        propertyId: z.string(),
        roomTypeId: z.string(),
        labels: z.array(z.string().min(1)).min(1).max(200),
      })
      .and(roomDetailSchema)
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const { propertyId, roomTypeId, labels, ...shared } = parsed.data;
    const tenantId = req.auth!.tenantId;
    const rooms = await withTenant(tenantId, (tx) =>
      tx.room.createManyAndReturn({
        data: labels.map((label) => ({ tenantId, propertyId, roomTypeId, label, ...shared })),
      }),
    );
    res.status(201).json(rooms);
  }),
);

router.get(
  "/rooms",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const rooms = await withTenant(tenantId, (tx) =>
      tx.room.findMany({
        where: propertyId ? { propertyId } : undefined,
        include: {
          roomType: true,
          property: true,
          assignedTo: { select: { id: true, email: true } },
        },
        orderBy: { label: "asc" },
      }),
    );
    res.json(rooms);
  }),
);

export default router;
