import { api } from "./client";

// Phase 5 - typed contract for the Bar role-workspace read models (GET /bar/*). Every one of these is a read of existing records; nothing
// here is a second order engine. The bartender's queue deliberately has no guest, room or money fields.
export interface BarTicketLine { id: string; name: string; variant: string | null; quantity: number; modifiers: string[] }
export interface BarTicket {
  id: string; ref: string; status: "OPEN" | "PREPARING"; place: string; server: string | null; notes: string | null;
  isOnHold: boolean; holdReason: string | null; createdAt: string; waitingMinutes: number; lines: BarTicketLine[];
}
export interface BarDisplay { propertyId: string; tickets: BarTicket[]; asOf: string }
export const getBarDisplay = () => api.get<BarDisplay>("/bar/display");

export interface BarBill {
  id: string; ref: string; status: string; place: string; guestName: string | null; server: string | null; ageMinutes: number;
  readyToSettle: boolean; hasPendingPayment: boolean; totalDue: number; totalPaid: number; balance: number;
}
export const listBarBills = () => api.get<{ propertyId: string; bills: BarBill[]; asOf: string }>("/bar/bills");

export interface BarOperations {
  propertyId: string;
  today: { date: string; basis: string };
  service: {
    openTabs: number; waitingForPreparation: number; preparing: number; servedAwaitingPayment: number; onHold: number;
    longestWaiting: { id: string; ref: string; status: string; place: string; server: string | null; ageMinutes: number }[];
  };
  today_sales: { collected: number; payments: number; pendingPayments: number; basis: string };
  stock?: { trackedItems: number; atOrBelowPar: number; examples: string[]; basis: string };
  staffOnDuty: number;
  cashiers?: { openSessions: number; discrepanciesToReview: number };
  approvals?: { waitingForYou: number };
}
export const getBarOperations = () => api.get<BarOperations>("/bar/operations");
