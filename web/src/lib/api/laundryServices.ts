import { api } from "./client";

export interface LaundryServiceCategory {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  displayOrder: number;
  createdAt: string;
  _count?: { services: number };
}

export interface LaundryService {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  price: string;
  turnaroundHours: number;
  isActive: boolean;
  isAvailable: boolean;
  displayOrder: number;
  createdAt: string;
  category?: { id: string; name: string };
}

export interface LaundryServicesDashboardStats {
  categoryCount: number;
  totalServices: number;
  activeServices: number;
}

export function getLaundryServicesDashboard() {
  return api.get<LaundryServicesDashboardStats>("/laundry-services/dashboard");
}

export function listServiceCategories() {
  return api.get<LaundryServiceCategory[]>("/laundry-services/categories");
}
export function createServiceCategory(input: { name: string; description?: string; displayOrder?: number }) {
  return api.post<LaundryServiceCategory>("/laundry-services/categories", input);
}
export function updateServiceCategory(
  id: string,
  input: Partial<{ name: string; description: string; displayOrder: number; isActive: boolean }>,
) {
  return api.patch<LaundryServiceCategory>(`/laundry-services/categories/${id}`, input);
}
export function deleteServiceCategory(id: string) {
  return api.delete<void>(`/laundry-services/categories/${id}`);
}

export function listServices(categoryId?: string) {
  return api.get<LaundryService[]>(categoryId ? `/laundry-services/services?categoryId=${categoryId}` : "/laundry-services/services");
}
export function createService(input: {
  categoryId: string;
  name: string;
  description?: string;
  price: number;
  turnaroundHours: number;
  displayOrder?: number;
}) {
  return api.post<LaundryService>("/laundry-services/services", input);
}
export function updateService(
  id: string,
  input: Partial<{
    name: string;
    description: string;
    price: number;
    turnaroundHours: number;
    categoryId: string;
    displayOrder: number;
    isActive: boolean;
    isAvailable: boolean;
  }>,
) {
  return api.patch<LaundryService>(`/laundry-services/services/${id}`, input);
}
export function deleteService(id: string) {
  return api.delete<void>(`/laundry-services/services/${id}`);
}

// --- Orders (EPIC 1 gap-closure) ---

export type LaundryOrderStatus =
  | "REQUESTED"
  | "RECEIVED"
  | "INSPECTION"
  | "SORTING"
  | "WASHING"
  | "DRYING"
  | "IRONING"
  | "FOLDING"
  | "QUALITY_CHECK"
  | "READY"
  | "COLLECTED"
  | "DELIVERED"
  | "CANCELLED";

export interface LaundryOrderItem {
  id: string;
  serviceId: string;
  quantity: number;
  unitPrice: string;
  service?: { id: string; name: string };
}

export interface LaundryOrder {
  id: string;
  propertyId: string;
  guestName: string | null;
  guestId: string | null;
  roomId: string | null;
  reservationId: string | null;
  staffId: string | null;
  status: LaundryOrderStatus;
  notes: string | null;
  createdAt: string;
  items: LaundryOrderItem[];
  guest?: { id: string; name: string; phone: string | null } | null;
  room?: { id: string; label: string } | null;
}

export function listOrders() {
  return api.get<LaundryOrder[]>("/laundry-services/orders");
}

export function createOrder(input: {
  guestName?: string;
  guestPhone?: string;
  notes?: string;
  roomId?: string;
  startAtReceived?: boolean;
  items: { serviceId: string; quantity: number }[];
}) {
  return api.post<LaundryOrder>("/laundry-services/orders", input);
}

export function receiveOrder(id: string) {
  return api.patch<LaundryOrder>(`/laundry-services/orders/${id}/receive`, {});
}
export function advanceStage(id: string) {
  return api.patch<LaundryOrder>(`/laundry-services/orders/${id}/advance`, {});
}
export function markCollected(id: string) {
  return api.patch<LaundryOrder>(`/laundry-services/orders/${id}/collected`, {});
}
export function markDelivered(id: string) {
  return api.patch<LaundryOrder>(`/laundry-services/orders/${id}/delivered`, {});
}
export function cancelOrder(id: string) {
  return api.patch<LaundryOrder>(`/laundry-services/orders/${id}/cancel`, {});
}
export function payOrder(id: string, method: "CASH" | "CARD") {
  return api.patch<LaundryOrder & { paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>(`/laundry-services/orders/${id}/pay`, { method });
}
export function payOrderWithMpesa(id: string, phoneNumber: string) {
  return api.patch<{ id: string }>(`/laundry-services/orders/${id}/pay`, { method: "MPESA", phoneNumber });
}
