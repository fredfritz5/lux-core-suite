import { api } from "./client";

export type GymClassBookingStatus = "BOOKED" | "ATTENDED" | "NO_SHOW" | "CANCELLED";

export interface GymClassBooking {
  id: string;
  classId: string;
  memberId: string | null;
  guestId: string | null;
  guestName: string | null;
  status: GymClassBookingStatus;
  createdAt: string;
  member?: { id: string; fullName: string } | null;
  guest?: { id: string; name: string } | null;
}

export interface GymClass {
  id: string;
  name: string;
  description: string | null;
  trainerId: string | null;
  capacity: number;
  startTime: string;
  endTime: string;
  price: string | null;
  isActive: boolean;
  createdAt: string;
  trainer?: { id: string; name: string } | null;
  bookings?: GymClassBooking[];
}

export function listClasses() {
  return api.get<GymClass[]>("/gym/classes");
}

export function createClass(input: {
  name: string;
  description?: string;
  trainerId?: string;
  capacity?: number;
  startTime: string;
  endTime: string;
  price?: number;
}) {
  return api.post<GymClass>("/gym/classes", input);
}

export function updateClass(id: string, input: Partial<{ name: string; description: string; capacity: number; isActive: boolean }>) {
  return api.patch<GymClass>(`/gym/classes/${id}`, input);
}

export function deleteClass(id: string) {
  return api.delete<void>(`/gym/classes/${id}`);
}

export function bookClass(id: string, input: { memberId?: string; guestName?: string; guestPhone?: string }) {
  return api.post<GymClassBooking>(`/gym/classes/${id}/book`, input);
}

export function markClassAttended(bookingId: string) {
  return api.patch<GymClassBooking>(`/gym/class-bookings/${bookingId}/attended`, {});
}
export function markClassNoShow(bookingId: string) {
  return api.patch<GymClassBooking>(`/gym/class-bookings/${bookingId}/no-show`, {});
}
export function cancelClassBooking(bookingId: string) {
  return api.patch<GymClassBooking>(`/gym/class-bookings/${bookingId}/cancel`, {});
}
