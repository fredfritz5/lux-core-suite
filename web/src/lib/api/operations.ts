import { api } from "./client";

// P3-05 - what needs a manager's attention at this branch right now. Real counts only; a block is ABSENT when the caller's
// permissions do not open that area (never shown as zero).
export interface OperationsExceptions {
  propertyId: string;
  today: { date: string; basis: string };
  stays?: {
    arrivalsToday: number;
    departuresToday: number;
    overdueDepartures: number;
    lateArrivalsNotCheckedIn: number;
    inHouse: number;
    checkoutsWithBalance: { reservationId: string; room: string; outstanding: number }[];
  };
  rooms?: { dirty: number; unassignedDirty: number; cleaning: number; awaitingInspection: number; outOfService: number; outOfOrder: number };
  maintenance?: { open: number; unassigned: number; blocked: number };
  approvals?: { waitingForYou: number };
  cashiers?: { discrepanciesToReview: number; openSessions: number };
}

export function getOperationsExceptions(propertyId?: string) {
  return api.get<OperationsExceptions>(`/operations/exceptions${propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : ""}`);
}
