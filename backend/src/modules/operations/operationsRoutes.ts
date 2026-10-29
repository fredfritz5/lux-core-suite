import { Router } from "express";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { attachPropertyContext, resolveCreatePropertyId, NoPropertySelectedError, AmbiguousPropertySelectionError } from "../../shared/http/propertyContext.js";
import { localDateString, isValidTimeZone } from "../../shared/time/zonedTime.js";
import { requireAuth } from "../auth/authMiddleware.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import { listPending } from "../approvals/approvalService.js";
import { listSessions } from "../cashierSessions/cashierSessionService.js";
import { getReservationFolio } from "../reservations/folioService.js";

// P3-05 - what needs a manager's attention at THIS branch right now. Not a dashboard of invented KPIs: each block is a plain
// count (or short list) of real records, and a block is included ONLY if the caller holds the key that opens that area - a manager
// who cannot see cashiers simply gets no cashier block (and a block that is absent is never shown as "0").
// "Today" is the property's own local calendar date when its time zone is set, otherwise the UTC date (and the answer says so).
const router = Router();

router.get(
  "/operations/exceptions",
  requireAuth,
  attachPropertyContext,
  asyncHandler(async (req, res) => {
    let propertyId: string;
    try {
      propertyId = await resolveCreatePropertyId(req.auth!.tenantId, req.propertyContext?.propertyId);
    } catch (error) {
      if (error instanceof NoPropertySelectedError || error instanceof AmbiguousPropertySelectionError) {
        res.status(400).json({ error: "Select a branch first.", code: "PROPERTY_REQUIRED" });
        return;
      }
      throw error;
    }
    const auth = req.auth!;
    const can = (key: Resource, unit: string | null = "accommodation") => hasPermissionInContext(auth, propertyId, key, unit ? { businessUnitId: unit } : undefined);
    const out: Record<string, unknown> = { propertyId };

    const property = await withTenant(auth.tenantId, (tx) => tx.property.findUnique({ where: { id: propertyId }, select: { timezone: true } }));
    const tz = property?.timezone && isValidTimeZone(property.timezone) ? property.timezone : null;
    const today = tz ? localDateString(new Date(), tz) : new Date().toISOString().slice(0, 10);
    const dayStart = new Date(`${today}T00:00:00.000Z`);
    const dayEnd = new Date(dayStart.getTime() + 86_400_000);
    out.today = { date: today, basis: tz ? `property time zone (${tz})` : "UTC (no property time zone set)" };

    if (await can("accommodation.reservations.view")) {
      out.stays = await withTenant(auth.tenantId, async (tx) => {
        const w = { propertyId };
        const [arrivals, departures, overdueDepartures, lateArrivals, inHouse] = await Promise.all([
          tx.reservation.count({ where: { ...w, status: "CONFIRMED", checkIn: { gte: dayStart, lt: dayEnd } } }),
          tx.reservation.count({ where: { ...w, status: "CHECKED_IN", checkOut: { gte: dayStart, lt: dayEnd } } }),
          tx.reservation.count({ where: { ...w, status: "CHECKED_IN", checkOut: { lt: dayStart } } }),
          tx.reservation.count({ where: { ...w, status: "CONFIRMED", checkIn: { lt: dayStart } } }),
          tx.reservation.count({ where: { ...w, status: "CHECKED_IN" } }),
        ]);
        // Departures (today or overdue) that still owe money: the folio decides, nothing is estimated here.
        const due = await tx.reservation.findMany({ where: { ...w, status: "CHECKED_IN", checkOut: { lt: dayEnd } }, select: { id: true, room: { select: { label: true } } }, take: 40 });
        const owing: { reservationId: string; room: string; outstanding: number }[] = [];
        for (const d of due) {
          const folio = await getReservationFolio(auth.tenantId, d.id, tx);
          if (folio.outstanding > 0.005) owing.push({ reservationId: d.id, room: d.room.label, outstanding: folio.outstanding });
        }
        return { arrivalsToday: arrivals, departuresToday: departures, overdueDepartures, lateArrivalsNotCheckedIn: lateArrivals, inHouse, checkoutsWithBalance: owing };
      });
    }
    if ((await can("housekeeping")) || (await can("housekeeping_assign"))) {
      out.rooms = await withTenant(auth.tenantId, async (tx) => {
        const count = (status: string) => tx.room.count({ where: { propertyId, status: status as never } });
        const unassignedDirty = await tx.room.count({ where: { propertyId, status: "DIRTY", assignedToStaffId: null, assignedToUserId: null } });
        return { dirty: await count("DIRTY"), unassignedDirty, cleaning: await count("CLEANING"), awaitingInspection: await count("INSPECTION"), outOfService: await count("OUT_OF_SERVICE"), outOfOrder: await count("OUT_OF_ORDER") };
      });
    }
    if ((await can("maintenance_manage", null)) || (await can("maintenance_report", null))) {
      out.maintenance = await withTenant(auth.tenantId, async (tx) => ({
        open: await tx.maintenanceTask.count({ where: { propertyId, status: { in: ["REPORTED", "ASSIGNED", "IN_PROGRESS"] } } }),
        unassigned: await tx.maintenanceTask.count({ where: { propertyId, status: "REPORTED" } }),
        blocked: await tx.maintenanceTask.count({ where: { propertyId, status: { in: ["ASSIGNED", "IN_PROGRESS"] }, blockedReason: { not: null } } }),
      }));
    }
    // Approvals the caller can ACTUALLY decide here (the same resolver the inbox uses); absent if there are none to decide.
    const pending = await listPending(auth, propertyId);
    if (pending.items.length > 0) out.approvals = { waitingForYou: pending.items.length };
    if ((await can("cashier.session.review", null)) || (await can("cashier.session.view", null))) {
      const review = await listSessions(auth, propertyId, { status: "CLOSED", discrepancy: "PENDING_REVIEW", limit: 50 });
      const open = await listSessions(auth, propertyId, { status: "OPEN", limit: 50 });
      out.cashiers = { discrepanciesToReview: review.items.length, openSessions: open.items.length };
    }
    res.json(out);
  }),
);

export default router;
