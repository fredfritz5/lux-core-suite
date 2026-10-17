import { Router } from "express";
import { getDashboardReport, getManagementSummary, getOtaChannelReport, getAccommodationSalesReport, getRestaurantSalesReport, getBarSalesReport, getCoffeeShopSalesReport, getSpaSalesReport, getConferenceEventsReport, getGymSalesReport, getTransportationSalesReport, getPoolRecreationSalesReport, getLaundryServicesSalesReport } from "./reportingService.js";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requirePermission } from "../permissions/permissionMiddleware.js";
import { attachPropertyContext } from "../../shared/http/propertyContext.js";

const router = Router();

// Default window: today, matching every other report in this file's own
// existing fixed-window defaults — from/to are still fully caller-
// overridable, unlike the older reports.
function resolveDateRange(req: { query: Record<string, unknown> }): { from: Date; to: Date } {
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : new Date(new Date().setHours(0, 0, 0, 0));
  const to = typeof req.query.to === "string" ? new Date(req.query.to) : new Date();
  return { from, to };
}

// EPIC1 gap-closure (user feedback, 2026-08-30) — Accommodation's first
// dedicated, date-range Reports page, same "reports" gate as every
// other Business Unit's own report below.
router.get(
  "/reports/accommodation/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getAccommodationSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

// EPIC 1 gap-closure — Restaurant's first dedicated report, gated behind
// the same "reports" resource every other cross-BU report already uses.
router.get(
  "/reports/restaurant/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getRestaurantSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

router.get(
  "/reports/bar/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getBarSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

router.get(
  "/reports/coffee-shop/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getCoffeeShopSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

router.get(
  "/reports/spa/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getSpaSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

router.get(
  "/reports/conference-events/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getConferenceEventsReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

router.get(
  "/reports/gym/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getGymSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

router.get(
  "/reports/transportation/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getTransportationSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

router.get(
  "/reports/pool-recreation/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getPoolRecreationSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

router.get(
  "/reports/laundry-services/sales",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const { from, to } = resolveDateRange(req);
    const report = await getLaundryServicesSalesReport(req.auth!.tenantId, { propertyId: req.propertyContext?.propertyId, from, to });
    res.json(report);
  }),
);

// WP-8A1 (PF-10b) — these two read req.query.propertyId directly with no
// property context at all: a branch-restricted GM/Accountant holding
// `reports` could request any branch's figures, or omit the parameter
// to receive tenant-wide totals. Both now run the same fail-closed
// attachPropertyContext every other report above uses and read ONLY
// req.propertyContext.propertyId: a restricted user is forced to their
// own branch (another branch via query/body/x-property-id → 403;
// omitted/empty → own branch, never tenant-wide; unknown id → 404);
// "all properties" (undefined) is reachable only by an unrestricted
// (bypass) role.
router.get(
  "/reports/dashboard",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const report = await getDashboardReport(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(report);
  }),
);

// P1 — the management workspaces' authoritative "collected" figure (see
// getManagementSummary for the exact, labelled basis). Same chain and the
// same `reports` key as /reports/dashboard, which already exposes all-unit
// collections to report holders: no new authority. Property scope comes
// only from attachPropertyContext (restricted users: own branch; another
// branch → 403; Owner: one branch or the whole tenant).
router.get(
  "/reports/management-summary",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const summary = await getManagementSummary(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(summary);
  }),
);

router.get(
  "/reports/ota-channels",
  requireAuth,
  attachPropertyContext,
  requirePermission("reports"),
  asyncHandler(async (req, res) => {
    const report = await getOtaChannelReport(req.auth!.tenantId, req.propertyContext?.propertyId);
    res.json(report);
  }),
);

export default router;
