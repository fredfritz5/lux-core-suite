import { Router } from "express";
import { getDashboardReport } from "./reportingService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth, requireRole } from "../auth/authMiddleware.js";

const router = Router();

router.get(
  "/reports/dashboard",
  requireAuth,
  requireRole("OWNER", "GM"),
  asyncHandler(async (req, res) => {
    const report = await getDashboardReport(req.auth!.tenantId);
    res.json(report);
  }),
);

export default router;
