import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../shared/http/asyncHandler.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { attachPropertyContext, resolveCreatePropertyId, NoPropertySelectedError, AmbiguousPropertySelectionError } from "../../shared/http/propertyContext.js";
import { localDateString, isValidTimeZone } from "../../shared/time/zonedTime.js";
import { requireAuth } from "../auth/authMiddleware.js";
import { requireAnyPermission, requirePermission, requestHasPermission } from "../permissions/permissionMiddleware.js";
import { hasPermissionInContext } from "../permissions/accessControl.js";
import type { Resource } from "../permissions/permissionCatalog.js";
import { resolveActingStaffId } from "../workAssignments/ownWork.js";
import { getOrderBalances } from "../kitchen/kitchenService.js";
import { listPending } from "../approvals/approvalService.js";
import { listSessions } from "../cashierSessions/cashierSessionService.js";
import type { Request, Response } from "express";

// Phase 4 - read models and one guarded write for the Restaurant role workspaces. Nothing here is a second order engine:
// every number is read from the existing kitchen_orders / payments / tables records, and every state change still goes
// through the existing services. Each view shows ONLY what its audience needs (the kitchen display carries no guest, room
// or money information; the floor view carries no money; the bills view is the cashier's).
const router = Router();

const KITCHEN_DISPLAY_KEYS: Resource[] = ["kitchen_orders", "kitchen_manage", "kitchen_menu", "kitchen.orders.progress"];
const OPEN: ("PENDING" | "PREPARING" | "READY")[] = ["PENDING", "PREPARING", "READY"];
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

// ------------------------------------------------------------------------------------------------ kitchen display
// Tickets the kitchen must act on. A worker assigned to specific stations sees only tickets (and only the lines) of those
// stations; a supervisor (kitchen_manage) and a worker with no station assignment see everything - the same rule the
// transition routes enforce, so the screen never offers a button the server will refuse.
router.get(
  "/restaurant/kitchen-display",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission(...KITCHEN_DISPLAY_KEYS),
  asyncHandler(async (req, res) => {
    const propertyId = await propertyOrRespond(req, res);
    if (!propertyId) return;
    const tenantId = req.auth!.tenantId;
    const supervisor = await requestHasPermission(req, "kitchen_manage");
    const staffId = supervisor ? null : await resolveActingStaffId(req.auth!).catch(() => null);
    const data = await withTenant(tenantId, async (tx) => {
      const mine = staffId ? await tx.kitchenStation.findMany({ where: { propertyId, assignedStaffId: staffId }, select: { id: true } }) : [];
      const myStations = new Set(mine.map((s) => s.id));
      const limited = myStations.size > 0;
      const orders = await tx.kitchenOrder.findMany({
        where: { propertyId, status: { in: OPEN } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true, status: true, orderType: true, notes: true, isOnHold: true, holdReason: true, createdAt: true,
          restaurantTable: { select: { name: true } },
          takenByStaff: { select: { fullName: true } },
          items: { select: { id: true, quantity: true, stationId: true, stationName: true, variantName: true, comboName: true, voidedAt: true, menuItem: { select: { name: true } }, options: { select: { name: true } }, comboSelections: { select: { itemName: true } } } },
        },
      });
      const stations = await tx.kitchenStation.findMany({ where: { propertyId }, select: { id: true, name: true } });
      const tickets = orders
        .map((o) => {
          const lines = o.items.filter((i) => !i.voidedAt && (!limited || (i.stationId && myStations.has(i.stationId))));
          return { o, lines };
        })
        .filter(({ lines }) => lines.length > 0)
        .map(({ o, lines }) => ({
          id: o.id,
          ref: o.id.slice(-5).toUpperCase(),
          status: o.status,
          orderType: o.orderType,
          table: o.restaurantTable?.name ?? null,
          server: o.takenByStaff?.fullName ?? null,
          notes: o.notes ?? null,
          isOnHold: o.isOnHold,
          holdReason: o.holdReason ?? null,
          createdAt: o.createdAt,
          waitingMinutes: minutesSince(o.createdAt),
          lines: lines.map((i) => ({
            id: i.id,
            name: i.menuItem?.name ?? i.comboName ?? "Item",
            variant: i.variantName ?? null,
            quantity: i.quantity,
            station: i.stationName ?? null,
            modifiers: [...i.options.map((x) => x.name), ...i.comboSelections.map((x) => x.itemName)],
          })),
        }));
      return { tickets, stations, scopedToMyStations: limited };
    });
    res.json({ propertyId, supervisor, ...data, asOf: new Date().toISOString() });
  }),
);

// ------------------------------------------------------------------------------------------------ service floor
// Tables with their open service, for hosts, captains and managers. No guest names and no money: seating and pacing only.
router.get(
  "/restaurant/service-floor",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.tables.view"),
  asyncHandler(async (req, res) => {
    const propertyId = await propertyOrRespond(req, res);
    if (!propertyId) return;
    const tenantId = req.auth!.tenantId;
    const data = await withTenant(tenantId, async (tx) => {
      // Sequential on purpose: queries inside one interactive transaction share a single connection, so Promise.all gains nothing
      // and, if the transaction expires, leaves the sibling queries rejecting on their own.
      const areas = await tx.restaurantDiningArea.findMany({
          where: { propertyId, isActive: true },
          orderBy: { displayOrder: "asc" },
          select: { id: true, name: true, assignedStaff: { select: { fullName: true } }, tables: { where: { isActive: true }, orderBy: { displayOrder: "asc" }, select: { id: true, name: true, capacity: true, status: true } } },
      });
      const openOrders = await tx.kitchenOrder.findMany({
          where: { propertyId, status: { in: [...OPEN, "DELIVERED"] }, restaurantTableId: { not: null } },
          select: { id: true, status: true, createdAt: true, isOnHold: true, restaurantTableId: true, takenByStaff: { select: { fullName: true } }, items: { where: { voidedAt: null }, select: { quantity: true } } },
      });
      const upcoming = await tx.restaurantTableReservation.findMany({ where: { propertyId, status: "CONFIRMED", startsAt: { gte: new Date(Date.now() - 3600_000) } }, orderBy: { startsAt: "asc" }, take: 30, select: { tableId: true, startsAt: true, partySize: true } });
      const byTable = new Map<string, typeof openOrders>();
      for (const o of openOrders) byTable.set(o.restaurantTableId!, [...(byTable.get(o.restaurantTableId!) ?? []), o]);
      const nextBooking = new Map<string, { startsAt: Date; partySize: number }>();
      for (const r of upcoming) if (!nextBooking.has(r.tableId)) nextBooking.set(r.tableId, { startsAt: r.startsAt, partySize: r.partySize });
      const tables = areas.flatMap((a) =>
        a.tables.map((t) => {
          const orders = byTable.get(t.id) ?? [];
          return {
            id: t.id, name: t.name, capacity: t.capacity, status: t.status, areaId: a.id, area: a.name, areaServer: a.assignedStaff?.fullName ?? null,
            openOrders: orders.map((o) => ({ id: o.id, ref: o.id.slice(-5).toUpperCase(), status: o.status, isOnHold: o.isOnHold, server: o.takenByStaff?.fullName ?? null, items: o.items.reduce((s, i) => s + i.quantity, 0), ageMinutes: minutesSince(o.createdAt) })),
            nextBooking: nextBooking.get(t.id) ?? null,
          };
        }),
      );
      // Waiter workload = open orders per taker, from the same open orders.
      const load = new Map<string, number>();
      for (const o of openOrders) { const n = o.takenByStaff?.fullName ?? "Unassigned"; load.set(n, (load.get(n) ?? 0) + 1); }
      return { areas: areas.map((a) => ({ id: a.id, name: a.name, server: a.assignedStaff?.fullName ?? null })), tables, workload: [...load.entries()].map(([name, open]) => ({ name, open })).sort((a, b) => b.open - a.open) };
    });
    res.json({ propertyId, ...data, asOf: new Date().toISOString() });
  }),
);

// A table's service status. Never OUT_OF_SERVICE (that is a table-set-up decision under tables.manage). Compare-and-set on the
// status the screen saw, so two staff acting on a stale view cannot both win; and a table with an unsettled order is never
// shown as free - "available" must not imply the bill was paid.
const serviceStatusSchema = z.object({ status: z.enum(["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING"]), expectedStatus: z.enum(["AVAILABLE", "OCCUPIED", "RESERVED", "CLEANING", "OUT_OF_SERVICE"]) });
router.patch(
  "/restaurant/tables/:id/service-status",
  requireAuth,
  attachPropertyContext,
  requireAnyPermission("restaurant.tables.manage", "restaurant.reservations.manage", "kitchen_manage"),
  asyncHandler(async (req, res) => {
    const parsed = serviceStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request", details: parsed.error.flatten() });
      return;
    }
    const tenantId = req.auth!.tenantId;
    const result = await withTenant(tenantId, async (tx) => {
      const table = await tx.restaurantTable.findFirst({ where: { id: req.params.id } });
      if (!table || (req.propertyContext?.propertyId && table.propertyId !== req.propertyContext.propertyId)) return { code: 404 as const };
      if (table.status === "OUT_OF_SERVICE") return { code: 409 as const, error: "This table is out of service. Ask a manager to return it to service." };
      if (parsed.data.status === "AVAILABLE" || parsed.data.status === "CLEANING") {
        const open = await tx.kitchenOrder.count({ where: { restaurantTableId: table.id, status: { in: [...OPEN, "DELIVERED"] } } });
        if (open > 0) return { code: 409 as const, error: "This table still has an unsettled order. Settle or cancel it first." };
      }
      const changed = await tx.restaurantTable.updateMany({ where: { id: table.id, status: parsed.data.expectedStatus }, data: { status: parsed.data.status } });
      if (changed.count !== 1) return { code: 409 as const, error: "Someone else changed this table. Refresh and try again." };
      return { code: 200 as const, table: await tx.restaurantTable.findUniqueOrThrow({ where: { id: table.id }, select: { id: true, name: true, status: true } }) };
    });
    if (result.code === 404) { res.status(404).json({ error: "Table not found" }); return; }
    if (result.code === 409) { res.status(409).json({ error: result.error }); return; }
    res.json(result.table);
  }),
);

// ------------------------------------------------------------------------------------------------ cashier bills
// Open Restaurant bills with their live totals, for the cashier. Computed by the same function the pay route uses, so what
// is shown is exactly what would be collected. A bill that is not DELIVERED yet is listed as "not ready to settle".
router.get(
  "/restaurant/bills",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.orders.settle"),
  asyncHandler(async (req, res) => {
    const propertyId = await propertyOrRespond(req, res);
    if (!propertyId) return;
    const tenantId = req.auth!.tenantId;
    const orders = await withTenant(tenantId, (tx) =>
      tx.kitchenOrder.findMany({
        where: { propertyId, status: { in: [...OPEN, "DELIVERED"] }, reservationId: null },
        orderBy: { createdAt: "asc" },
        take: 40,
        select: { id: true, status: true, orderType: true, guestName: true, createdAt: true, restaurantTable: { select: { name: true } }, takenByStaff: { select: { fullName: true } } },
      }),
    );
    const pendingByOrder = await withTenant(tenantId, (tx) =>
      tx.payment.groupBy({ by: ["referenceId"], where: { propertyId, referenceType: "kitchen_order", status: "PENDING", referenceId: { in: orders.map((o) => o.id) } }, _count: true }),
    );
    const pending = new Set(pendingByOrder.map((p) => p.referenceId));
    const balances = await getOrderBalances(tenantId, orders.map((o) => o.id), propertyId);
    const bills = [];
    for (const o of orders) {
      const b = balances.get(o.id)!;
      bills.push({
        id: o.id, ref: o.id.slice(-5).toUpperCase(), status: o.status, orderType: o.orderType, table: o.restaurantTable?.name ?? null,
        guestName: o.guestName, server: o.takenByStaff?.fullName ?? null, ageMinutes: minutesSince(o.createdAt),
        readyToSettle: o.status === "DELIVERED" && b.balance > 0, hasPendingPayment: pending.has(o.id),
        totalDue: b.totalDue, totalPaid: b.totalPaid, balance: b.balance,
      });
    }
    res.json({ propertyId, bills, asOf: new Date().toISOString() });
  }),
);

// ------------------------------------------------------------------------------------------------ manager operations
// Exceptions and current state for the Restaurant manager. Same rule as the branch panel: a block is included only when the
// caller holds the key that opens that area, and every figure is a count or sum of real records.
router.get(
  "/restaurant/operations",
  requireAuth,
  attachPropertyContext,
  requirePermission("restaurant.dashboard.view"),
  asyncHandler(async (req, res) => {
    const propertyId = await propertyOrRespond(req, res);
    if (!propertyId) return;
    const auth = req.auth!;
    const can = (key: Resource) => hasPermissionInContext(auth, propertyId, key, { businessUnitId: "restaurant" });
    const property = await withTenant(auth.tenantId, (tx) => tx.property.findUnique({ where: { id: propertyId }, select: { timezone: true } }));
    const tz = property?.timezone && isValidTimeZone(property.timezone) ? property.timezone : null;
    const today = tz ? localDateString(new Date(), tz) : new Date().toISOString().slice(0, 10);
    const dayStart = new Date(`${today}T00:00:00.000Z`);
    const out: Record<string, unknown> = { propertyId, today: { date: today, basis: tz ? `property time zone (${tz})` : "UTC (no property time zone set)" } };

    out.service = await withTenant(auth.tenantId, async (tx) => {
      const open = await tx.kitchenOrder.findMany({ where: { propertyId, status: { in: [...OPEN, "DELIVERED"] } }, select: { id: true, status: true, createdAt: true, isOnHold: true, restaurantTable: { select: { name: true } }, takenByStaff: { select: { fullName: true } } } });
      const count = (s: string) => open.filter((o) => o.status === s).length;
      const oldest = [...open].filter((o) => o.status === "PENDING" || o.status === "PREPARING" || o.status === "READY").sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).slice(0, 8);
      const tables = await tx.restaurantTable.groupBy({ by: ["status"], where: { propertyId, isActive: true }, _count: true });
      return {
        openOrders: open.length, pending: count("PENDING"), preparing: count("PREPARING"), ready: count("READY"), servedAwaitingPayment: count("DELIVERED"), onHold: open.filter((o) => o.isOnHold).length,
        longestWaiting: oldest.map((o) => ({ id: o.id, ref: o.id.slice(-5).toUpperCase(), status: o.status, table: o.restaurantTable?.name ?? null, server: o.takenByStaff?.fullName ?? null, ageMinutes: minutesSince(o.createdAt) })),
        tables: Object.fromEntries(tables.map((t) => [t.status, t._count])),
      };
    });
    out.today_sales = await withTenant(auth.tenantId, async (tx) => {
      const agg = await tx.payment.aggregate({ where: { propertyId, businessUnitId: "restaurant", status: "COMPLETED", createdAt: { gte: dayStart } }, _sum: { amount: true }, _count: true });
      const pending = await tx.payment.count({ where: { propertyId, businessUnitId: "restaurant", status: "PENDING", createdAt: { gte: dayStart } } });
      return { collected: Number(agg._sum.amount ?? 0), payments: agg._count, pendingPayments: pending, basis: "Completed payments recorded today for this branch's Restaurant. Room-charge postings are receivables, not collections, and are not included." };
    });
    if ((await can("cashier.session.view")) || (await can("cashier.session.review")) || (await can("restaurant.orders.settle"))) {
      const review = await listSessions(auth, propertyId, { status: "CLOSED", discrepancy: "PENDING_REVIEW", limit: 50, businessUnitId: "restaurant" }).catch(() => ({ items: [] as unknown[] }));
      const open = await listSessions(auth, propertyId, { status: "OPEN", limit: 50, businessUnitId: "restaurant" }).catch(() => ({ items: [] as unknown[] }));
      out.cashiers = { openSessions: open.items.length, discrepanciesToReview: review.items.length };
    }
    const pending = await listPending(auth, propertyId);
    const mine = pending.items.filter((a: { businessUnitId?: string | null }) => !a.businessUnitId || a.businessUnitId === "restaurant");
    if (mine.length > 0) out.approvals = { waitingForYou: mine.length };
    res.json(out);
  }),
);

export default router;
