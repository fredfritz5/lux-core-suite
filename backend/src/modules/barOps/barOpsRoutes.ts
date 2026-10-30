import { Router } from "express";
import type { Request, Response } from "express";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { attachPropertyContext, resolveCreatePropertyId, NoPropertySelectedError, AmbiguousPropertySelectionError } from "../../shared/http/propertyContext.js";
import { localDateString, isValidTimeZone } from "../../shared/time/zonedTime.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requireAnyPermission, requirePermission } from "../permissions/permissionMiddleware.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { getBarOrderBalances } from "../bar/barOrderService.js";
import { listPending } from "../approvals/approvalService.js";
import { listSessions } from "../cashierSessions/cashierSessionService.js";

// Phase 5 - read models for the Bar role workspaces. Nothing here is a second order engine: every number is read from the existing
// bar_orders / payments / inventory records, and every state change still goes through the existing Bar services. Each view shows ONLY
// what its audience needs: the bartender's queue carries no guest, room or money information; the bills view is the cashier's.
const router = Router();

const PREP_OPEN: ("OPEN" | "PREPARING")[] = ["OPEN", "PREPARING"];
const UNPAID: ("OPEN" | "PREPARING" | "SERVED")[] = ["OPEN", "PREPARING", "SERVED"];
const minutesSince = (d: Date) => Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));

async function propertyOrRespond(req: Request, res: Response): Promise<string | null> {
  try {
    return await resolveCreatePropertyId(req.auth!.tenantId, req.propertyContext?.propertyId);
  } catch (error) {
    if (error instanceof NoPropertySelectedError || error instanceof AmbiguousPropertySelectionError) {
      res.status(400).json({ error: "Select a branch first.", code: "PROPERTY_REQUIRED" });
      return null;
    }
    throw error;
  }
}

// ------------------------------------------------------------------------------------------------ bartender queue
// What must be made. Ticket fields only: reference, where it is for (table / seat / counter / room service), the server's name, notes,
// how long it has waited, and each line with its quantity, variant and modifiers.
router.get(
  "/bar/display",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.progress"),
  asyncHandler(async (req, res) => {
    const propertyId = await propertyOrRespond(req, res);
    if (!propertyId) return;
    const tickets = await withTenant(req.auth!.tenantId, async (tx) => {
      const orders = await tx.barOrder.findMany({
        where: { propertyId, status: { in: PREP_OPEN } },
        orderBy: { createdAt: "asc" },
        take: 100,
        select: {
          id: true, status: true, notes: true, isOnHold: true, holdReason: true, createdAt: true, roomId: true,
          table: { select: { name: true } }, seat: { select: { name: true } },
          staff: { select: { fullName: true } },
          items: { where: { voidedAt: null }, select: { id: true, quantity: true, variantName: true, comboName: true, drink: { select: { name: true } }, modifiers: { select: { name: true } }, comboSelections: { select: { itemName: true } } } },
        },
      });
      return orders
        .filter((o) => o.items.length > 0)
        .map((o) => ({
          id: o.id,
          ref: o.id.slice(-5).toUpperCase(),
          status: o.status,
          place: o.table ? `Table ${o.table.name}` : o.seat ? `Seat ${o.seat.name}` : o.roomId ? "Room service" : "Counter",
          server: o.staff?.fullName ?? null,
          notes: o.notes ?? null,
          isOnHold: o.isOnHold,
          holdReason: o.holdReason ?? null,
          createdAt: o.createdAt,
          waitingMinutes: minutesSince(o.createdAt),
          lines: o.items.map((i) => ({ id: i.id, name: i.drink?.name ?? i.comboName ?? "Drink", variant: i.variantName ?? null, quantity: i.quantity, modifiers: [...i.modifiers.map((m) => m.name), ...i.comboSelections.map((c) => c.itemName)] })),
        }));
    });
    res.json({ propertyId, tickets, asOf: new Date().toISOString() });
  }),
);

// ------------------------------------------------------------------------------------------------ cashier bills
// Open Bar bills with their live totals, computed by the same function the pay route uses (one transaction for the whole list).
router.get(
  "/bar/bills",
  requireAuth,
  attachPropertyContext,
  requirePermission("bar.orders.settle"),
  asyncHandler(async (req, res) => {
    const propertyId = await propertyOrRespond(req, res);
    if (!propertyId) return;
    const tenantId = req.auth!.tenantId;
    const orders = await withTenant(tenantId, (tx) =>
      tx.barOrder.findMany({
        where: { propertyId, status: { in: UNPAID }, reservationId: null },
        orderBy: { createdAt: "asc" },
        take: 40,
        select: { id: true, status: true, guestName: true, createdAt: true, roomId: true, table: { select: { name: true } }, seat: { select: { name: true } }, staff: { select: { fullName: true } } },
      }),
    );
    const pendingRows = await withTenant(tenantId, (tx) =>
      tx.payment.groupBy({ by: ["referenceId"], where: { propertyId, referenceType: "bar_order", status: "PENDING", referenceId: { in: orders.map((o) => o.id) } }, _count: true }),
    );
    const pending = new Set(pendingRows.map((p) => p.referenceId));
    const balances = await getBarOrderBalances(tenantId, orders.map((o) => o.id), propertyId);
    const bills = orders.map((o) => {
      const b = balances.get(o.id)!;
      return {
        id: o.id, ref: o.id.slice(-5).toUpperCase(), status: o.status,
        place: o.table ? `Table ${o.table.name}` : o.seat ? `Seat ${o.seat.name}` : "Counter",
        guestName: o.guestName ?? null, server: o.staff?.fullName ?? null, ageMinutes: minutesSince(o.createdAt),
        readyToSettle: o.status === "SERVED" && b.balance > 0, hasPendingPayment: pending.has(o.id),
        totalDue: b.totalDue, totalPaid: b.totalPaid, balance: b.balance,
      };
    });
    res.json({ propertyId, bills, asOf: new Date().toISOString() });
  }),
);

// ------------------------------------------------------------------------------------------------ manager operations
router.get(
  "/bar/operations",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("bar.dashboard.view"),
  asyncHandler(async (req, res) => {
    const propertyId = await propertyOrRespond(req, res);
    if (!propertyId) return;
    const auth = req.auth!;
    const can = (key: Resource) => hasPermissionInContext(auth, propertyId, key, { businessUnitId: "bar" });
    const property = await withTenant(auth.tenantId, (tx) => tx.property.findUnique({ where: { id: propertyId }, select: { timezone: true } }));
    const tz = property?.timezone && isValidTimeZone(property.timezone) ? property.timezone : null;
    const today = tz ? localDateString(new Date(), tz) : new Date().toISOString().slice(0, 10);
    const dayStart = new Date(`${today}T00:00:00.000Z`);
    const out: Record<string, unknown> = { propertyId, today: { date: today, basis: tz ? `property time zone (${tz})` : "UTC (no property time zone set)" } };

    out.service = await withTenant(auth.tenantId, async (tx) => {
      const open = await tx.barOrder.findMany({ where: { propertyId, status: { in: UNPAID } }, select: { id: true, status: true, createdAt: true, isOnHold: true, roomId: true, table: { select: { name: true } }, seat: { select: { name: true } }, staff: { select: { fullName: true } } } });
      const count = (s: string) => open.filter((o) => o.status === s).length;
      const oldest = open.filter((o) => o.status === "OPEN" || o.status === "PREPARING").sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).slice(0, 8);
      return {
        openTabs: open.length, waitingForPreparation: count("OPEN"), preparing: count("PREPARING"), servedAwaitingPayment: count("SERVED"), onHold: open.filter((o) => o.isOnHold).length,
        longestWaiting: oldest.map((o) => ({ id: o.id, ref: o.id.slice(-5).toUpperCase(), status: o.status, place: o.table ? `Table ${o.table.name}` : o.seat ? `Seat ${o.seat.name}` : o.roomId ? "Room service" : "Counter", server: o.staff?.fullName ?? null, ageMinutes: minutesSince(o.createdAt) })),
      };
    });
    out.today_sales = await withTenant(auth.tenantId, async (tx) => {
      const agg = await tx.payment.aggregate({ where: { propertyId, businessUnitId: "bar", status: "COMPLETED", createdAt: { gte: dayStart } }, _sum: { amount: true }, _count: true });
      const pending = await tx.payment.count({ where: { propertyId, businessUnitId: "bar", status: "PENDING", createdAt: { gte: dayStart } } });
      return { collected: Number(agg._sum.amount ?? 0), payments: agg._count, pendingPayments: pending, basis: "Completed payments recorded today for this branch's Bar. Room-charge postings are receivables, not collections, and are not included." };
    });
    // Stock: food & beverage items at or below their par level at this branch. Stock is shared with the Restaurant at the same branch (one
    // inventory); this is a count of real records, not a Bar-only ledger.
    if ((await can("bar.drinks.view")) || (await can("bar.orders.manage"))) {
      out.stock = await withTenant(auth.tenantId, async (tx) => {
        const items = await tx.inventoryItem.findMany({ where: { propertyId, category: "FOOD_BEVERAGE" }, select: { name: true, currentQuantity: true, parLevel: true } });
        const low = items.filter((i) => Number(i.parLevel) > 0 && Number(i.currentQuantity) <= Number(i.parLevel));
        return { trackedItems: items.length, atOrBelowPar: low.length, examples: low.slice(0, 5).map((i) => i.name), basis: "Food and beverage stock at this branch (shared with the Restaurant)." };
      });
    }
    out.staffOnDuty = await withTenant(auth.tenantId, (tx) =>
      tx.staffShift.count({ where: { propertyId, date: dayStart, actualClockIn: { not: null }, actualClockOut: null, staff: { primaryBusinessUnitId: "bar" } } }),
    );
    if ((await can("cashier.session.view")) || (await can("cashier.session.review")) || (await can("bar.orders.settle"))) {
      const review = await listSessions(auth, propertyId, { status: "CLOSED", discrepancy: "PENDING_REVIEW", limit: 50, businessUnitId: "bar" }).catch(() => ({ items: [] as unknown[] }));
      const open = await listSessions(auth, propertyId, { status: "OPEN", limit: 50, businessUnitId: "bar" }).catch(() => ({ items: [] as unknown[] }));
      out.cashiers = { openSessions: open.items.length, discrepanciesToReview: review.items.length };
    }
    const pending = await listPending(auth, propertyId);
    const mine = pending.items.filter((a: { businessUnitId?: string | null }) => !a.businessUnitId || a.businessUnitId === "bar");
    if (mine.length > 0) out.approvals = { waitingForYou: mine.length };
    res.json(out);
  }),
);

export default router;
