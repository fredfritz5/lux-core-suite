import { getActiveLlmAdapter } from "./llmAdapter.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { listGuestRequestsQueue } from "../guestRequests/guestRequestsService.js";

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function todayIso(): string {
  return startOfToday().toISOString().slice(0, 10);
}

// Every number here comes from a real query against this session's own
// modules — Reservations, Inventory, Guest Requests, Staff, Maintenance —
// gathered once, handed to the model as plain facts, and turned into
// readable prose. The model never sees raw database rows and never writes
// anything back; this is advisory only, the same "never act autonomously
// without a human in the loop" posture as Housekeeping Priority below.
export async function generateDailyOpsSummary(tenantId: string, propertyId?: string): Promise<string> {
  const today = startOfToday();
  const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);

  const facts = await withTenant(tenantId, async (tx) => {
    const propertyFilter = propertyId ? { propertyId } : {};

    const [arrivals, departures, inHouseCount, paymentsToday, lowStockItems, openMaintenance, absentToday] =
      await Promise.all([
        tx.reservation.count({
          where: { ...propertyFilter, status: "CONFIRMED", checkIn: { gte: today, lt: tomorrow } },
        }),
        tx.reservation.count({
          where: { ...propertyFilter, status: "CHECKED_IN", checkOut: { gte: today, lt: tomorrow } },
        }),
        tx.reservation.count({ where: { ...propertyFilter, status: "CHECKED_IN" } }),
        // Phase D3 — filters on Payment's own propertyId column directly
        // (every payment has one now), not through the reservation
        // relation, which is null for every non-reservation payment (Bar,
        // Coffee Shop, Spa, and 5 more units) and would silently drop
        // their revenue from a property-scoped daily ops summary — same
        // fix as accountingService.getAccountingSummary.
        tx.payment.aggregate({
          _sum: { amount: true },
          where: { status: "COMPLETED", createdAt: { gte: today }, ...propertyFilter },
        }),
        tx.inventoryItem.findMany({
          where: { ...propertyFilter },
          select: { name: true, currentQuantity: true, parLevel: true, unit: true },
        }),
        tx.maintenanceTask.count({
          where: { ...propertyFilter, status: { notIn: ["COMPLETED", "CANCELLED"] } },
        }),
        tx.staffShift.count({
          where: { ...propertyFilter, date: today, status: "ABSENT" },
        }),
      ]);

    const lowStock = lowStockItems.filter((i) => Number(i.currentQuantity) <= Number(i.parLevel));

    return {
      arrivals,
      departures,
      inHouseCount,
      revenueToday: Number(paymentsToday._sum.amount ?? 0),
      lowStockCount: lowStock.length,
      lowStockNames: lowStock.slice(0, 5).map((i) => i.name),
      openMaintenance,
      absentToday,
    };
  });

  const openGuestRequests = (await listGuestRequestsQueue(tenantId, { propertyId })).filter((r) => r.isOpen).length;

  const system =
    "You are an operations assistant for an independent hotel in Kenya. Write a short, plain-English daily briefing " +
    "for the General Manager from the facts given — 3 to 5 sentences, no headers, no bullet points, no markdown. " +
    "Only state what the facts actually say. If everything looks routine, say so briefly rather than inventing concern.";

  const factsText = [
    `Today's date: ${todayIso()}`,
    `Arrivals expected today: ${facts.arrivals}`,
    `Departures expected today: ${facts.departures}`,
    `Guests currently in house: ${facts.inHouseCount}`,
    `Revenue collected today: KSh ${facts.revenueToday.toLocaleString()}`,
    `Open guest requests across all departments: ${openGuestRequests}`,
    `Inventory items at or below their par level: ${facts.lowStockCount}${facts.lowStockNames.length ? ` (${facts.lowStockNames.join(", ")})` : ""}`,
    `Open maintenance issues: ${facts.openMaintenance}`,
    `Staff marked absent today: ${facts.absentToday}`,
  ].join("\n");

  const adapter = await getActiveLlmAdapter();
  return adapter.generateReply(system, [{ role: "user", content: factsText }]);
}

// Read-only room state, tenant's own already-established urgency signal
// (arriving today or not) — the model orders and explains, it never
// writes a status change. A GM/Housekeeping lead still acts on it by hand,
// the same as every other advisory feature in this module.
export async function generateHousekeepingPriority(tenantId: string, propertyId?: string): Promise<string> {
  const rooms = await withTenant(tenantId, async (tx) => {
    const pending = await tx.room.findMany({
      where: { ...(propertyId ? { propertyId } : {}), status: { in: ["DIRTY", "CLEANING", "INSPECTION"] } },
      select: { label: true, status: true, id: true },
    });

    const today = startOfToday();
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
    const arrivingToday = await tx.reservation.findMany({
      where: { status: "CONFIRMED", checkIn: { gte: today, lt: tomorrow }, roomId: { in: pending.map((r) => r.id) } },
      select: { roomId: true },
    });
    const arrivingRoomIds = new Set(arrivingToday.map((r) => r.roomId));

    return pending.map((r) => ({
      label: r.label,
      status: r.status,
      arrivalToday: arrivingRoomIds.has(r.id),
    }));
  });

  if (rooms.length === 0) {
    return "Every room is already clean or in inspection — nothing pending right now.";
  }

  const system =
    "You are a housekeeping supervisor's assistant for an independent hotel. Given a list of rooms awaiting " +
    "cleaning or inspection, suggest the order to work them in and explain briefly why — rooms with a guest " +
    "arriving today should generally come first. Plain text, a short ordered list with a one-line reason per " +
    "room, no markdown headers.";

  const roomsText = rooms
    .map((r) => `Room ${r.label}: status ${r.status}${r.arrivalToday ? ", guest arriving today" : ""}`)
    .join("\n");

  const adapter = await getActiveLlmAdapter();
  return adapter.generateReply(system, [{ role: "user", content: roomsText }]);
}
