import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordAuditEvent } from "../../shared/audit/auditLog.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";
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
  invalidateBusinessUnitCache,
} from "./businessUnitService.js";
import { isBusinessUnitEntitled, getSubscription } from "../subscriptions/subscriptionService.js";

const router = Router();

// The full registry â€” every unit that exists in code, regardless of any
// tenant's install state. Static, platform-wide metadata (no tenant
// context involved at all â€” same shape for every caller), so this is
// deliberately always-on, not requireAuth-gated, matching
// GET /subscription-plans's same reasoning. This is what the signup
// onboarding wizard's "what do you operate?" step calls before the
// visitor has any session â€” it 401'd (and stuck the wizard's Business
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

// What THIS tenant has installed and ACTIVE â€” drives the frontend's
// dynamic nav merge (see src/lib/role-nav.tsx's useNavForRole). A
// SUSPENDED or DISABLED unit is deliberately excluded here, same as never
// installed at all â€” its routes 403 either way, so there's no point
// showing a nav link to it. Any signed-in staff member can call this about
// their own organization, same bar as GET /my-permissions.
//
// ?propertyId= is the Current Property Context (Phase C), resolved through
// attachPropertyContext â€” which, beyond confirming the property belongs to
// the caller's own tenant, is also the branch-isolation enforcement point
// (see that function's own comment): a branch-restricted staff member
// whose ?propertyId= disagrees with their own assignment is rejected
// outright (403), not silently served the other branch's install list.
// EPIC1 gap-closure (2026-09-01) â€” this route predated that branch-
// isolation fix and was never updated to use it, so it was still only
// checking tenant ownership via the older, narrower resolvePropertyContext
// â€” found via live testing (a branch-restricted staff account could
// successfully request a *different* branch's active Business Units by
// passing its id directly).
router.get(
  "/my-business-units",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    const units = await listActiveForNav(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(units.map(({ routers: _routers, ...metadata }) => metadata));
  }),
);

// Owner-facing activation â€” until Phase C this called installUnit with NO
// entitlement check at all, so any Owner with business_units_manage could
// install any registered unit regardless of subscription (a real gap found
// during Phase C's audit, directly contradicting the Subscription phase's
// "entitlement is enforced server-side, never trust the frontend" design).
// Fixed here: not entitled -> 403 upgrade_required, never reaches
// installUnit. propertyId, when given, installs scoped to exactly that
// property (validated + branch-isolation-enforced via attachPropertyContext
// â€” see that function's own comment, and /my-business-units above for the
// matching 2026-09-01 gap-closure this route needed the same fix for)
// rather than tenant-wide.
router.post(
  "/business-units/:id/install",
  requireAuth,
  attachPropertyContext,
  requirePermission("business_units_manage"),
  asyncHandler(async (req, res) => {
    const tenantId = req.auth!.tenantId;
    const propertyId = req.propertyContext?.propertyId;
    try {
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

      // P1 â€” installation and its audit row commit together.
      await withTenant(tenantId, async (tx) => {
        await installUnit(tenantId, req.params.id, "ACTIVE", tx, propertyId);
        await recordAuditEvent(tx, tenantId, {
          action: "business_unit.installed",
          resourceType: "business_unit",
          resourceId: req.params.id,
          propertyId: propertyId ?? null,
          businessUnitId: req.params.id,
          changes: [{ field: "status", to: "ACTIVE" }],
          metadata: { scope: propertyId ? "branch" : "organization" },
        });
      });
      // Invalidate again after commit: the in-transaction invalidation can be
      // refilled by a concurrent reader before this transaction commits.
      invalidateBusinessUnitCache(tenantId);
      res.status(201).json({ installed: true });
    } catch (error) {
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
  attachPropertyContext,
  requirePermission("business_units_manage"),
  asyncHandler(async (req, res) => {
    const parsed = setStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.flatten() });
      return;
    }
    try {
      const tenantId = req.auth!.tenantId;
      const propertyId = req.propertyContext?.propertyId;
      await withTenant(tenantId, async (tx) => {
        const result = await setStatus(tenantId, req.params.id, parsed.data.status, propertyId, tx);
        // P1 â€” audited only when an installation row actually changed.
        if (result.updated > 0 && result.previousStatus !== parsed.data.status) {
          await recordAuditEvent(tx, tenantId, {
            action: "business_unit.status_changed",
            resourceType: "business_unit",
            resourceId: req.params.id,
            propertyId: propertyId ?? null,
            businessUnitId: req.params.id,
            changes: [{ field: "status", from: result.previousStatus, to: parsed.data.status }],
          });
        }
      });
      invalidateBusinessUnitCache(tenantId);
      res.json({ status: parsed.data.status });
    } catch (error) {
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
