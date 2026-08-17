import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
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

const router = Router();

// The full registry — every unit that exists in code, regardless of any
// tenant's install state. Used by Super Admin / Owner "what could I
// install" views.
router.get(
  "/business-units",
  requireAuth,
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
router.get(
  "/my-business-units",
  requireAuth,
  asyncHandler(async (req, res) => {
    const units = await listActiveForNav(req.auth!.tenantId);
    res.json(units.map(({ routers: _routers, ...metadata }) => metadata));
  }),
);

router.post(
  "/business-units/:id/install",
  requireAuth,
  requirePermission("business_units_manage"),
  asyncHandler(async (req, res) => {
    try {
      await installUnit(req.auth!.tenantId, req.params.id);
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

const setStatusSchema = z.object({ status: z.enum(["ACTIVE", "SUSPENDED", "DISABLED"]) });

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
      await setStatus(req.auth!.tenantId, req.params.id, parsed.data.status);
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
