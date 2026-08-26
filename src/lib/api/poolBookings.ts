import { api } from "./client";

export type PoolBookingStatus = "OPEN" | "COMPLETED" | "PAID" | "CANCELLED";
export type PoolBookingItemKind = "ACTIVITY" | "CABANA";

export interface PoolBookingItem {
  id: string;
  kind: PoolBookingItemKind;
  activityId: string | null;
  cabanaId: string | null;
  quantity: number;
  unitPrice: string;
  activity?: { id: string; name: string } | null;
  cabana?: { id: string; name: string } | null;
}

export interface PoolBooking {
  id: string;
  propertyId: string;
  guestName: string | null;
  staffId: string | null;
  status: PoolBookingStatus;
  notes: string | null;
  createdAt: string;
  items: PoolBookingItem[];
}

export function listBookings() {
  return api.get<PoolBooking[]>("/pool-recreation/bookings");
}

export function createBooking(input: {
  guestName?: string;
  notes?: string;
  items: { kind: PoolBookingItemKind; activityId?: string; cabanaId?: string; quantity: number }[];
}) {
  return api.post<PoolBooking>("/pool-recreation/bookings", input);
}

export function completeBooking(id: string) {
  return api.patch<PoolBooking>(`/pool-recreation/bookings/${id}/complete`, {});
}
export function cancelBooking(id: string) {
  return api.patch<PoolBooking>(`/pool-recreation/bookings/${id}/cancel`, {});
}
export function payBooking(id: string, method: "CASH" | "CARD") {
  return api.patch<PoolBooking>(`/pool-recreation/bookings/${id}/pay`, { method });
}
