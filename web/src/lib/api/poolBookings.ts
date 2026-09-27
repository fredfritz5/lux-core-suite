import { api } from "./client";

export type PoolBookingStatus = "OPEN" | "COMPLETED" | "PAID" | "CANCELLED";
export type PoolBookingItemKind = "ACTIVITY" | "CABANA" | "EQUIPMENT";

export interface PoolBookingItem {
  id: string;
  kind: PoolBookingItemKind;
  activityId: string | null;
  cabanaId: string | null;
  equipmentItemId: string | null;
  quantity: number;
  unitPrice: string;
  scheduledTime: string | null;
  endsAt: string | null;
  activity?: { id: string; name: string } | null;
  cabana?: { id: string; name: string } | null;
  equipmentItem?: { id: string; name: string } | null;
}

export interface PoolBooking {
  id: string;
  propertyId: string;
  guestName: string | null;
  guestId: string | null;
  staffId: string | null;
  status: PoolBookingStatus;
  notes: string | null;
  roomId: string | null;
  reservationId: string | null;
  createdAt: string;
  items: PoolBookingItem[];
  guest?: { id: string; name: string; phone: string | null } | null;
  room?: { id: string; label: string } | null;
}

export function listBookings() {
  return api.get<PoolBooking[]>("/pool-recreation/bookings");
}

export function createBooking(input: {
  guestName?: string;
  notes?: string;
  items: { kind: PoolBookingItemKind; activityId?: string; cabanaId?: string; equipmentItemId?: string; quantity: number; scheduledTime?: string }[];
  roomId?: string;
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
  return api.patch<PoolBooking & { paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>(`/pool-recreation/bookings/${id}/pay`, { method });
}
export function payBookingWithMpesa(id: string, phoneNumber: string) {
  return api.patch<{ id: string }>(`/pool-recreation/bookings/${id}/pay`, { method: "MPESA", phoneNumber });
}
