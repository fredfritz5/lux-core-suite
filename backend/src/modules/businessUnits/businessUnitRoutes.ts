import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { resolvePropertyContext, PropertyNotFoundError } from "../../shared/http/propertyContext.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import {
  listCatalog,
  listInstalled,
  listActiveForNav,
  installUnit,
  setStatus,
  getConfig,
  setConfig,
  BusinessUnitNotFoundError,
  BusinessUnitAlreadyInstalledError,
} from "./businessUnitService.js";
import { isBusinessUnitEntitled, getSubscription } from "../subscriptions/subscriptionService.js";

const router = Router();

const propertyIdQuerySchema = z.object({ propertyId: z.string().min(1).optional() });

// The full registry — every unit that exists in code, regardless of any
// tenant's install state. Static, platform-wide metadata (no tenant
// context involved at all — same shape for every caller), so this is
// deliberately always-on, not requireAuth-gated, matching
// GET /subscription-plans's same reasoning. This is what the signup
// onboarding wizard's "what do you operate?" step calls before the
// visitor has any session — it 401'd (and stuck the wizard's Business
// Unit step in a permanent loading/retry loop, never showing anything to
// select) when this was auth-gated. GET /my-business-units (a specific
// tenant's actual installs) is the one that genuinely needs auth, and
// still does.
router.get(
  "/business-units",
  asyncHandler(async (_req, res) => {
    res.json(listCatalog().map(({ routers: _routers, ...metadata }) => metadata));
  }),
);

// What THIS tenant has installed and ACTIVE — drives the frontend's
// dynamic nav merge (see src/lib/role-nav.tsx's useNavForRole). A
// SUSPENDED or DISABLED unit is deliberately excluded here, same as never
// installed at all — its routes 403 either way, so there's no point
// showing a nav link to it. Any signed-in staff member can call this about
// their own organization, same bar as GET /my-permissions.
//
// ?propertyId= is the Current Property Context (Phase C) — resolved
// through resolvePropertyContext so a signed-in user can never pull
// another tenant's property's install list by guessing an id; an unowned
// id 404s rather than silently falling back to "all properties."
router.get(
  "/my-business-units",
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsedQuery = propertyIdQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      res.status(400).json({ error: parsedQuery.error.flatten() });
      return;
    }
    try {
      const propertyId = await resolvePropertyContext(req.auth!.tenantId, parsedQuery.data.propertyId);
      const units = await listActiveForNav(req.auth!.tenantId, propertyId);
      res.json(units.map(({ routers: _routers, ...metadata }) => metadata));
    } catch (error) {
      if (error instanceof PropertyNotFoundError) {
        res.status(404).json({ error: "Property not found" });
        return;
      }
      throw error;
    }
  }),
);

const installSchema = z.object({ propertyId: z.string().min(1).optional() });

// Owner-facing activation — until Phase C this called installUnit with NO
// entitlement check at all, so any Owner with business_units_manage could
// install any registered unit regardless of subscription (a real gap found
// during Phase C's audit, directly contradicting the Subscription phase's
// "entitlement is enforced server-side, never trust the frontend" design).
// Fixed here: not entitled -> 403 upgrade_required, never reaches
// installUnit. propertyId, when given, installs scoped to exactly that
// property (validated via resolvePropertyContext, same as the nav route
// above) rather than tenant-wide.
router.post(
  "/business-units/:id/install",
  requireAuth,
  requirePermission("business_units_manage"),
  asyncHandler(async (req, res) => {
    const parsed = installSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    const tenantId = req.auth!.tenantId;
    try {
      const propertyId = await resolvePropertyContext(tenantId, parsed.data.propertyId);

      const entitled = await isBusinessUnitEntitled(tenantId, req.params.id);
      if (!entitled) {
        const subscription = await getSubscription(tenantId);
        res.status(403).json({
          error: "upgrade_required",
          message: subscription
            ? `Your current plan ("${subscription.plan.name}") doesn't include this Business Unit.`
            : "Your current plan doesn't include this Business Unit.",
          planName: subscription?.plan.name ?? null,
        });
        return;
      }

      await installUnit(tenantId, req.params.id, "ACTIVE", undefined, propertyId);
      res.status(201).json({ installed: true });
    } catch (error) {
      if (error instanceof PropertyNotFoundError) {
        res.status(404).json({ error: "Property not found" });
        return;
      }
      if (error instanceof BusinessUnitNotFoundError) {
        res.status(404).json({ error: `No business unit registered with id "${req.params.id}"` });
        return;
      }
      if (error instanceof BusinessUnitAlreadyInstalledError) {
        res.status(409).json({ error: "Already installed" });
        return;
      }
      throw error;
    }
  }),
);

const setStatusSchema = z.object({ status: z.enum(["ACTIVE", "SUSPENDED", "DISABLED"]), propertyId: z.string().min(1).optional() });

router.patch(
  "/business-units/:id",
  requireAuth,
  requirePermission("business_units_manage"),
  asyncHandler(async (req, res) => {
    const parsed = setStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const propertyId = await resolvePropertyContext(req.auth!.tenantId, parsed.data.propertyId);
      await setStatus(req.auth!.tenantId, req.params.id, parsed.data.status, propertyId);
      res.json({ status: parsed.data.status });
    } catch (error) {
      if (error instanceof PropertyNotFoundError) {
        res.status(404).json({ error: "Property not found" });
        return;
      }
      if (error instanceof BusinessUnitNotFoundError) {
        res.status(404).json({ error: `No business unit registered with id "${req.params.id}"` });
        return;
      }
      throw error;
    }
  }),
);

router.get(
  "/business-units/:id/config",
  requireAuth,
  requirePermission("business_units_manage"),
  asyncHandler(async (req, res) => {
    try {
      const settings = await getConfig(req.auth!.tenantId, req.params.id);
      res.json({ settings });
    } catch (error) {
      if (error instanceof BusinessUnitNotFoundError) {
        res.status(404).json({ error: `No business unit registered with id "${req.params.id}"` });
        return;
      }
      throw error;
    }
  }),
);

const setConfigSchema = z.object({ settings: z.record(z.string(), z.unknown()) });

router.patch(
  "/business-units/:id/config",
  requireAuth,
  requirePermission("business_units_manage"),
  asyncHandler(async (req, res) => {
    const parsed = setConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      await setConfig(req.auth!.tenantId, req.params.id, parsed.data.settings);
      res.json({ settings: parsed.data.settings });
    } catch (error) {
      if (error instanceof BusinessUnitNotFoundError) {
        res.status(404).json({ error: `No business unit registered with id "${req.params.id}"` });
        return;
      }
      throw error;
    }
  }),
);

export default router;
