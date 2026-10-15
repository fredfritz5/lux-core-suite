import { Router } from "express";
import { z } from "zod";
import { withTenant } from "../../shared/db/tenantContext.js";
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
        return tx.property.create({ data: { tenantId, ...parsed.data } });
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
    const scope = await getUserBranchScope(req.auth!);
    if (scope.kind === "NO_ACCESS") {
      res.json([]);
      return;
    }
    const properties = await withTenant(tenantId, (tx) =>
      tx.property.findMany({
        where: scope.restricted ? { id: scope.ownPropertyId! } : undefined,
        orderBy: { createdAt: "asc" },
      }),
    );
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
      const property = await withTenant(tenantId, (tx) =>
        tx.property.update({ where: { id: req.params.id }, data: parsed.data }),
      );
      res.json(property);
    } catch (error) {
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
      throw error;
    }
  }),
);

export default router;
