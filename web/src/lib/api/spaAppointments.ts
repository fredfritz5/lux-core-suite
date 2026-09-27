import { api } from "./client";

export type SpaAppointmentStatus =
  | "BOOKED"
  | "CONFIRMED"
  | "CHECKED_IN"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "PAID"
  | "CANCELLED"
  | "NO_SHOW";

export interface SpaAppointment {
  id: string;
  propertyId: string;
  treatmentId: string;
  therapistId: string | null;
  roomId: string | null;
  accommodationRoomId: string | null;
  reservationId: string | null;
  guestName: string | null;
  guestId: string | null;
  staffId: string | null;
  startTime: string;
  endsAt: string;
  status: SpaAppointmentStatus;
  price: string;
  notes: string | null;
  specialRequests: string | null;
  voidedAt: string | null;
  voidedByStaffId: string | null;
  voidReason: string | null;
  createdAt: string;
  treatment?: { id: string; name: string };
  therapist?: { id: string; name: string } | null;
  room?: { id: string; name: string } | null;
  accommodationRoom?: { id: string; label: string } | null;
  guest?: { id: string; name: string; phone: string | null } | null;
  staff?: { id: string; fullName: string } | null;
}

export function listAppointments() {
  return api.get<SpaAppointment[]>("/spa/appointments");
}

export function createAppointment(input: {
  treatmentId: string;
  therapistId?: string;
  roomId?: string;
  // Bill to a hotel guest's room — distinct from roomId (this unit's own
  // SpaTreatmentRoom).
  accommodationRoomId?: string;
  guestName?: string;
  guestPhone?: string;
  startTime: string;
  notes?: string;
  specialRequests?: string;
}) {
  return api.post<SpaAppointment>("/spa/appointments", input);
}

export function confirmAppointment(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/confirm`, {});
}
export function checkInAppointment(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/check-in`, {});
}
export function startAppointment(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/start`, {});
}
export function completeAppointment(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/complete`, {});
}
export function cancelAppointment(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/cancel`, {});
}
export function markNoShow(id: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/no-show`, {});
}
export function payAppointment(id: string, method: "CASH" | "CARD") {
  return api.patch<SpaAppointment & { paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>(`/spa/appointments/${id}/pay`, { method });
}
export function voidAppointment(id: string, reason?: string) {
  return api.patch<SpaAppointment>(`/spa/appointments/${id}/void`, { reason });
}

// --- Package purchases ---

export interface SpaPackagePurchase {
  id: string;
  propertyId: string;
  packageId: string;
  guestName: string | null;
  guestId: string | null;
  staffId: string | null;
  redemptionsRemaining: number;
  purchasedAt: string;
  expiresAt: string | null;
  package?: { id: string; name: string; price: string };
  guest?: { id: string; name: string } | null;
}

export function listPackagePurchases() {
  return api.get<SpaPackagePurchase[]>("/spa/package-purchases");
}

export function sellPackage(input: {
  packageId: string;
  guestName?: string;
  guestPhone?: string;
  method: "CASH" | "CARD";
  expiresAt?: string;
}) {
  return api.post<SpaPackagePurchase & { paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>("/spa/package-purchases", input);
}

// --- Retail sales ---

export interface SpaRetailSale {
  id: string;
  propertyId: string;
  inventoryItemId: string;
  quantity: string;
  unitPrice: string;
  guestName: string | null;
  guestId: string | null;
  staffId: string | null;
  createdAt: string;
  inventoryItem?: { id: string; name: string; unit: string };
  guest?: { id: string; name: string } | null;
}

export function listRetailSales() {
  return api.get<SpaRetailSale[]>("/spa/retail-sales");
}

export function sellRetailProduct(input: {
  inventoryItemId: string;
  quantity: number;
  unitPrice: number;
  guestName?: string;
  guestPhone?: string;
  method: "CASH" | "CARD";
}) {
  return api.post<SpaRetailSale & { paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>("/spa/retail-sales", input);
}
