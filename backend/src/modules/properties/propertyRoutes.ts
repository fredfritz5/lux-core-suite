import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { accessiblePropertyIds, loadAccessSnapshot } from "../permissions/accessSnapshot.js";
import { recordAuditEvent, summarizeChanges, type FieldTreatment } from "../../shared/audit/auditLog.js";

const PROPERTY_AUDIT_FIELDS: Record<string, FieldTreatment> = {
  name: "plain",
  address: "plain",
  phone: "phone",
  email: "email",
  status: "plain",
};
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { deleteProperty, PropertyHasHistoryError } from "../tenants/propertyService.js";
import { assertBranchLimit, BranchLimitExceededError } from "../subscriptions/subscriptionService.js";
import {
  assertPropertyContextMatch,
  attachPropertyContext,
  getUserBranchScope,
  PropertyMismatchError,
} from "../../shared/http/propertyContext.js";

// Platform Consolidation Phase B — Property CRUD, genuinely platform-level
// and mounted directly in server.ts (not wrapped in gateRouter). A
// Property represents a physical operating location; a Business Unit
// represents an operational business/service — these are not the same
// thing, and an organization must be able to create a Property regardless
// of which (if any) Business Units it has installed. This was previously
// relocated into accommodationPropertyRoutes.ts and gated behind
// gateRouter("accommodation", ...) during the Business Unit refactor — a
// real regression (a standalone Spa/Restaurant/Gym org got a 403 trying to
// create a Property at all). This file restores it to always-on.
//
// RoomType/Room CRUD stay in accommodationPropertyRoutes.ts and stay
// Accommodation-gated — a room only means something to an organization
// that rents out physical rooms, unlike a Property itself.
const router = Router();

router.post(
  "/properties",
  requireAuth,
  // Creating a new branch changes the organization's portfolio and its
  // subscription footprint. A branch GM may manage rooms inside their
  // existing branch, but may not create another branch.
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    const parsed = z
      .object({
        name: z.string().min(1),
        address: z.string().optional(),
        phone: z.string().optional(),
        email: z.string().email(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }

    const tenantId = req.auth!.tenantId;
    try {
      const property = await withTenant(tenantId, async (tx) => {
        await assertBranchLimit(tenantId, 1, tx);
        const created = await tx.property.create({ data: { tenantId, ...parsed.data } });
        // P1 — audited in the same transaction (rolls back together).
        await recordAuditEvent(tx, tenantId, {
          action: "property.created",
          resourceType: "property",
          resourceId: created.id,
          propertyId: created.id,
          changes: summarizeChanges(null, created, PROPERTY_AUDIT_FIELDS),
        });
        return created;
      });
      res.status(201).json(property);
    } catch (error) {
      if (error instanceof BranchLimitExceededError) {
        res.status(400).json({ error: error.message });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/properties",
  requireAuth,
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    // Branch isolation: a user restricted to one branch (see
    // getUserBranchScope) must not even see that other branches exist —
    // the PropertySwitcher and every "which branch" dropdown reads this
    // list directly, so filtering here is what keeps them from being
    // offered a branch attachPropertyContext would then reject anyway.
    // WP-8C — a restricted login sees every branch it may operate in: its
    // primary branch plus each branch where it holds an active role assignment
    // (and none other). Offering a branch here never authorizes it; the server
    // re-checks the branch and the role on every request.
    const snapshot = await loadAccessSnapshot(req.auth!);
    const restricted = snapshot.primaryScope.kind !== "UNRESTRICTED";
    const allowedIds = restricted ? accessiblePropertyIds(snapshot) : undefined;
    if (restricted && allowedIds!.length === 0) {
      res.json([]);
      return;
    }
    const properties = await withTenant(tenantId, (tx) =>
      tx.property.findMany({
        where: allowedIds ? { id: { in: allowedIds } } : undefined,
        orderBy: { createdAt: "asc" },
      }),
    );
    // The login's primary branch first: the web app defaults a restricted user to the first entry.
    const primary = snapshot.primaryScope.ownPropertyId;
    if (primary) properties.sort((x, y) => Number(y.id === primary) - Number(x.id === primary));
    res.json(properties);
  }),
);

const updatePropertySchema = z.object({
  name: z.string().min(1).optional(),
  address: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().email().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

router.patch(
  "/properties/:id",
  requireAuth,
  attachPropertyContext,
  requirePermission("properties"),
  asyncHandler(async (req, res) => {
    const parsed = updatePropertySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenantId = req.auth!.tenantId;
    try {
      // A restricted user is forced to their own property by
      // attachPropertyContext. Comparing the target id before the update
      // prevents a GM from renaming or deactivating another branch by
      // guessing its id. An Owner in portfolio scope has no property
      // context and may deliberately administer any branch.
      assertPropertyContextMatch(req.params.id, req.propertyContext?.propertyId);
      const property = await withTenant(tenantId, async (tx) => {
        const before = await tx.property.findUniqueOrThrow({ where: { id: req.params.id } });
        const updated = await tx.property.update({ where: { id: req.params.id }, data: parsed.data });
        // P1 — only fields that actually changed are recorded; contact
        // details are masked by summarizeChanges.
        const changes = summarizeChanges(before, parsed.data, PROPERTY_AUDIT_FIELDS);
        if (changes.length > 0) {
          await recordAuditEvent(tx, tenantId, {
            action: "property.updated",
            resourceType: "property",
            resourceId: updated.id,
            propertyId: updated.id,
            changes,
          });
        }
        return updated;
      });
      res.json(property);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        res.status(404).json({ error: "Property not found" });
        return;
      }
      if (error instanceof PropertyMismatchError) {
        res.status(404).json({ error: "Property not found" });
        return;
      }
      throw error;
    }
  }),
);

router.delete(
  "/properties/:id",
  requireAuth,
  // Removing a branch is an organization-level ownership decision. It is
  // never delegated by the room/property configuration permission.
  requireRole("OWNER"),
  asyncHandler(async (req, res) => {
    try {
      await deleteProperty(req.auth!.tenantId, req.params.id);
      res.status(204).end();
    } catch (error) {
      if (error instanceof PropertyHasHistoryError) {
        res.status(409).json({ error: error.message });
        return;
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
        res.status(404).json({ error: "Property not found" });
        return;
      }
      // P1 — a branch that still has staff, payments, shifts or other
      // records referencing it is protected by ON DELETE RESTRICT foreign
      // keys. That used to surface as a raw 500; it is a normal, expected
      // refusal, so say so. Nothing was deleted (the transaction rolled back).
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2003") {
        res.status(409).json({
          error: "This branch still has staff, payments or other records attached to it, so it can't be deleted. Deactivate it instead.",
        });
        return;
      }
      throw error;
    }
  }),
);

export default router;
