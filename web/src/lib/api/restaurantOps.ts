import { api } from "./client";

// Phase 4 - typed contract for the Restaurant role-workspace read models (GET /restaurant/*). Every one of these is a read of
// existing records; nothing here is a second order engine. The kitchen display deliberately has no guest, room or money fields.
export interface KitchenTicketLine { id: string; name: string; variant: string | null; quantity: number; station: string | null; modifiers: string[] }
export interface KitchenTicket {
  id: string; ref: string; status: "PENDING" | "PREPARING" | "READY"; orderType: string; table: string | null; server: string | null;
  notes: string | null; isOnHold: boolean; holdReason: string | null; createdAt: string; waitingMinutes: number; lines: KitchenTicketLine[];
}
export interface KitchenDisplay { propertyId: string; supervisor: boolean; scopedToMyStations: boolean; stations: { id: string; name: string }[]; tickets: KitchenTicket[]; asOf: string }
export const getKitchenDisplay = () => api.get<KitchenDisplay>("/restaurant/kitchen-display");

export type TableStatus = "AVAILABLE" | "OCCUPIED" | "RESERVED" | "CLEANING" | "OUT_OF_SERVICE";
export interface FloorTable {
  id: string; name: string; capacity: number; status: TableStatus; areaId: string; area: string; areaServer: string | null;
  openOrders: { id: string; ref: string; status: string; isOnHold: boolean; server: string | null; items: number; ageMinutes: number }[];
  nextBooking: { startsAt: string; partySize: number } | null;
}
export interface ServiceFloor { propertyId: string; areas: { id: string; name: string; server: string | null }[]; tables: FloorTable[]; workload: { name: string; open: number }[]; asOf: string }
export const getServiceFloor = () => api.get<ServiceFloor>("/restaurant/service-floor");
export const setTableServiceStatus = (id: string, status: Exclude<TableStatus, "OUT_OF_SERVICE">, expectedStatus: TableStatus) =>
  api.patch<{ id: string; name: string; status: TableStatus }>(`/restaurant/tables/${id}/service-status`, { status, expectedStatus });

export interface Bill {
  id: string; ref: string; status: string; orderType: string; table: string | null; guestName: string; server: string | null; ageMinutes: number;
  readyToSettle: boolean; hasPendingPayment: boolean; totalDue: number; totalPaid: number; balance: number;
}
export const listRestaurantBills = () => api.get<{ propertyId: string; bills: Bill[]; asOf: string }>("/restaurant/bills");

export interface RestaurantOperations {
  propertyId: string;
  today: { date: string; basis: string };
  service: {
    openOrders: number; pending: number; preparing: number; ready: number; servedAwaitingPayment: number; onHold: number;
    longestWaiting: { id: string; ref: string; status: string; table: string | null; server: string | null; ageMinutes: number }[];
    tables: Record<string, number>;
  };
  today_sales: { collected: number; payments: number; pendingPayments: number; basis: string };
  cashiers?: { openSessions: number; discrepanciesToReview: number };
  approvals?: { waitingForYou: number };
}
export const getRestaurantOperations = () => api.get<RestaurantOperations>("/restaurant/operations");

/** A fresh idempotency key for one user intention (one "Send to kitchen", one "Take payment"). */
export function newRequestKey(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  return c && "randomUUID" in c ? c.randomUUID() : `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
