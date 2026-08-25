import { Router } from "express";
import { getDashboardReport, getOtaChannelReport } from "./reportingService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";

const router = Router();

router.get(
  "/reports/dashboard",
  requireAuth,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const report = await getDashboardReport(req.auth!.tenantId, propertyId);
    res.json(report);
  }),
);

router.get(
  "/reports/ota-channels",
  requireAuth,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const propertyId = typeof req.query.propertyId === "string" ? req.query.propertyId : undefined;
    const report = await getOtaChannelReport(req.auth!.tenantId, propertyId);
    res.json(report);
  }),
);

export default router;
