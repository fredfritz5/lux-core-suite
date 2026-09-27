import { api } from "./client";
import type {
  GuestServiceCategory,
  GuestServiceRequest,
  KitchenOrder,
  LaundryRequest,
  MenuItem,
  Reservation,
  ReservationFolio,
} from "./types";
import type { PortalSectionContribution, BusinessUnitSummary } from "./businessUnits";

export function listMyReservations() {
  return api.get<Reservation[]>("/guest/reservations");
}

// The guest-facing counterpart to getMyBusinessUnits (staff-only) — a
// guest has their own session, so this hits its own route. Drives which
// Business-Unit-contributed portal sections account.index.tsx shows (e.g.
// Accommodation's "Your Room").
export function getMyGuestBusinessUnits() {
  return api.get<Pick<BusinessUnitSummary, "id" | "name" | "customerPortal">[]>("/guest/business-units");
}

export type { PortalSectionContribution };

export function getMyReservationFolio(reservationId: string) {
  return api.get<ReservationFolio>(`/guest/reservations/${reservationId}/folio`);
}

export function cancelMyReservation(reservationId: string) {
  return api.patch<Reservation>(`/guest/reservations/${reservationId}/cancel`);
}

export function checkOutMyReservation(reservationId: string) {
  return api.patch<Reservation>(`/guest/reservations/${reservationId}/checkout`);
}

export function payMyReservationWithMpesa(reservationId: string, input: { phoneNumber: string; amount: number }) {
  return api.post<{ id: string; status: string }>(`/guest/reservations/${reservationId}/pay/mpesa`, input);
}

export function payMyReservationWithCard(reservationId: string, input: { amount: number }) {
  return api.post<{ id: string; status: string; checkoutUrl: string | null }>(`/guest/reservations/${reservationId}/pay/card`, input);
}

// listMyFacilityBookings/createMyFacilityBooking retired here —
// Facilities-migration Phase 3: the generic cross-Business-Unit Facility
// booking model's guest-portal consumer (account.facilities.tsx) is gone;
// every Business Unit it used to cover (Spa/Gym/Pool/Conference/Dining)
// now has its own real dedicated guest booking flow instead. The backend
// /guest/facility-bookings route and the Facility/FacilityBooking tables
// themselves are untouched — this only removes the now-unused frontend
// wrapper.

// --- Room Service ---

export function getMyHotelMenu() {
  return api.get<MenuItem[]>("/guest/menu");
}

export function placeMyKitchenOrder(input: {
  items: { menuItemId: string; quantity: number; optionIds?: string[] }[];
  notes?: string;
}) {
  return api.post<KitchenOrder>("/guest/kitchen-orders", input);
}

export function listMyKitchenOrders() {
  return api.get<KitchenOrder[]>("/guest/kitchen-orders");
}

// --- Dining (Restaurant Business Unit) ---
// Read-only guest view of the Restaurant's menu — Phase 1's guest-facing
// extension point. No cart, no ordering: that's real integration work
// (order placement, folio attribution) deliberately deferred past this
// phase. Room Service (above) remains the only way a guest actually orders
// food; this just lets them browse the restaurant's own menu.

export interface GuestMenuItem {
  id: string;
  name: string;
  description: string | null;
  price: string;
  imageUrl: string | null;
}

export interface GuestMenuCategory {
  id: string;
  name: string;
  description: string | null;
  items: GuestMenuItem[];
}

export function getMyRestaurantMenu() {
  return api.get<GuestMenuCategory[]>("/guest/restaurant/menu");
}

// --- Laundry ---

export function createMyLaundryRequest(input: { itemsDescription: string }) {
  return api.post<LaundryRequest>("/guest/laundry-requests", input);
}

export function listMyLaundryRequests() {
  return api.get<LaundryRequest[]>("/guest/laundry-requests");
}

// --- Bar & Lounge (Phase 6, 2026-08-31) ---
// Same reuse pattern as Room Service above: the backend routes
// (createBarOrder etc.) already existed for staff, guestPortalRoutes.ts
// just supplies them with the guest's own active room/stay. Guest-facing
// types stay deliberately minimal (name/price/category), not the full
// staff-side BarDrink/BarOrder shape (variants, discounts, void tracking
// aren't guest concerns) — same convention every other section in this
// file already follows.

export interface GuestBarDrink {
  id: string;
  name: string;
  description: string | null;
  price: string;
  isAlcoholic: boolean;
  imageUrl: string | null;
  category?: { id: string; name: string };
}

export interface GuestBarOrderItem {
  id: string;
  quantity: number;
  unitPrice: string;
  drink?: { id: string; name: string } | null;
}

export interface GuestBarOrder {
  id: string;
  status: "OPEN" | "PREPARING" | "SERVED" | "PAID" | "VOIDED" | "CANCELLED";
  notes: string | null;
  createdAt: string;
  items: GuestBarOrderItem[];
}

export function listMyBarDrinks() {
  return api.get<GuestBarDrink[]>("/guest/bar/drinks");
}

export function placeMyBarOrder(input: { items: { drinkId: string; quantity: number }[]; notes?: string }) {
  return api.post<GuestBarOrder>("/guest/bar/orders", input);
}

export function listMyBarOrders() {
  return api.get<GuestBarOrder[]>("/guest/bar/orders");
}

// --- Coffee Shop / Cafeteria (Phase 6, 2026-08-31) ---
// Same reuse pattern as Bar above.

export interface GuestCoffeeShopMenuItem {
  id: string;
  name: string;
  description: string | null;
  price: string;
  imageUrl: string | null;
  category?: { id: string; name: string };
}

export interface GuestCoffeeShopOrderItem {
  id: string;
  quantity: number;
  unitPrice: string;
  menuItem?: { id: string; name: string } | null;
}

export interface GuestCoffeeShopOrder {
  id: string;
  status: "OPEN" | "PREPARING" | "SERVED" | "PAID" | "VOIDED" | "CANCELLED";
  notes: string | null;
  createdAt: string;
  items: GuestCoffeeShopOrderItem[];
}

export function listMyCoffeeShopMenu() {
  return api.get<GuestCoffeeShopMenuItem[]>("/guest/coffee-shop/menu");
}

export function placeMyCoffeeShopOrder(input: { items: { menuItemId: string; quantity: number }[]; notes?: string }) {
  return api.post<GuestCoffeeShopOrder>("/guest/coffee-shop/orders", input);
}

export function listMyCoffeeShopOrders() {
  return api.get<GuestCoffeeShopOrder[]>("/guest/coffee-shop/orders");
}

// --- Spa & Wellness (Phase 6, 2026-08-31) ---
// A spa booking doesn't collect payment at booking time — the guest
// reserves a slot, pays at the spa counter/on completion — so this is a
// booking flow (treatment + time), not a cart. No therapist picker: the
// backend has no guest-facing GET /guest/spa/therapists route, so the
// guest books "any therapist" (therapistId stays unset) rather than
// choosing one.

export interface GuestSpaTreatment {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  price: string;
  imageUrl: string | null;
  category?: { id: string; name: string };
}

export interface GuestSpaAppointment {
  id: string;
  startTime: string;
  endsAt: string;
  status: "BOOKED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED" | "NO_SHOW";
  price: string;
  specialRequests: string | null;
  createdAt: string;
  treatment?: { id: string; name: string };
  therapist?: { id: string; name: string } | null;
}

export function listMySpaTreatments() {
  return api.get<GuestSpaTreatment[]>("/guest/spa/treatments");
}

export function bookMySpaAppointment(input: { treatmentId: string; startTime: string; specialRequests?: string }) {
  return api.post<GuestSpaAppointment>("/guest/spa/appointments", input);
}

export function listMySpaAppointments() {
  return api.get<GuestSpaAppointment[]>("/guest/spa/appointments");
}

// --- Conference & Events ---

export interface GuestConferenceVenue {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  seatingConfigurations: { id: string; name: string; capacity: number }[];
}

export interface GuestConferenceBooking {
  id: string;
  clientName: string;
  startTime: string;
  endTime: string;
  status: "INQUIRY" | "QUOTED" | "TENTATIVE" | "CONFIRMED" | "IN_PROGRESS" | "COMPLETED" | "PAID" | "CANCELLED";
  quotedPrice: string;
  quoteValidUntil: string | null;
  notes: string | null;
  createdAt: string;
  venue?: { id: string; name: string };
  seatingConfiguration?: { id: string; name: string } | null;
}

export function listConferenceVenues() {
  return api.get<GuestConferenceVenue[]>("/guest/conference/venues");
}

export function createConferenceEnquiry(input: {
  venueId: string;
  seatingConfigurationId?: string;
  startTime: string;
  endTime: string;
  notes?: string;
}) {
  return api.post<GuestConferenceBooking>("/guest/conference/enquiries", input);
}

export function listMyConferenceBookings() {
  return api.get<GuestConferenceBooking[]>("/guest/conference/bookings");
}

// --- Gym & Fitness ---

export interface GuestGymPlan {
  id: string;
  name: string;
  description: string | null;
  price: string;
  durationDays: number;
}

export interface GuestGymTrainer {
  id: string;
  name: string;
  bio: string | null;
  specialties: string[];
  imageUrl: string | null;
}

export interface GuestGymMembership {
  id: string;
  fullName: string;
  status: "PENDING" | "ACTIVE" | "FROZEN" | "EXPIRED" | "SUSPENDED" | "CANCELLED";
  startDate: string;
  endDate: string;
  createdAt: string;
  plan?: { id: string; name: string; price: string };
}

export interface GuestGymClassBooking {
  id: string;
  classId: string;
  status: "BOOKED" | "ATTENDED" | "NO_SHOW" | "CANCELLED";
  createdAt: string;
  class?: { id: string; name: string; startTime: string; endTime: string };
}

export interface GuestGymClass {
  id: string;
  name: string;
  description: string | null;
  capacity: number;
  startTime: string;
  endTime: string;
  trainer?: { id: string; name: string } | null;
  bookings?: { id: string; status: string }[];
}

export function listGymClasses() {
  return api.get<GuestGymClass[]>("/guest/gym/classes");
}

export function listGymMembershipPlans() {
  return api.get<GuestGymPlan[]>("/guest/gym/membership-plans");
}

export function listGymTrainers() {
  return api.get<GuestGymTrainer[]>("/guest/gym/trainers");
}

export function requestGymMembership(input: { planId: string; startDate: string; endDate: string }) {
  return api.post<GuestGymMembership>("/guest/gym/membership-requests", input);
}

export function listMyGymMembership() {
  return api.get<GuestGymMembership[]>("/guest/gym/my-membership");
}

export function bookGymClass(classId: string) {
  return api.post<GuestGymClassBooking>(`/guest/gym/classes/${classId}/book`, {});
}

export function listMyGymBookings() {
  return api.get<GuestGymClassBooking[]>("/guest/gym/my-bookings");
}

// --- Airport Transfers & Transportation ---

export interface GuestTransferService {
  id: string;
  name: string;
  description: string | null;
  price: string;
  estimatedDurationMinutes: number | null;
  category?: { id: string; name: string };
  pickupLocation?: { id: string; name: string } | null;
  dropoffLocation?: { id: string; name: string } | null;
}

export interface GuestTransferBooking {
  id: string;
  scheduledTime: string;
  status: "REQUESTED" | "CONFIRMED" | "ASSIGNED" | "EN_ROUTE" | "ARRIVED" | "IN_PROGRESS" | "COMPLETED" | "PAID" | "CANCELLED";
  price: string;
  notes: string | null;
  createdAt: string;
  service?: { id: string; name: string };
  pickupLocation?: { id: string; name: string } | null;
  dropoffLocation?: { id: string; name: string } | null;
}

export function listTransferServices() {
  return api.get<GuestTransferService[]>("/guest/transportation/services");
}

export function createTransferBooking(input: {
  serviceId: string;
  pickupLocationId?: string;
  dropoffLocationId?: string;
  scheduledTime: string;
  notes?: string;
}) {
  return api.post<GuestTransferBooking>("/guest/transportation/bookings", input);
}

export function listMyTransferBookings() {
  return api.get<GuestTransferBooking[]>("/guest/transportation/bookings");
}

// --- Pool & Recreation ---

export interface GuestPoolActivity {
  id: string;
  name: string;
  description: string | null;
  price: string;
  durationMinutes: number | null;
  capacity: number | null;
}

export interface GuestPoolCabana {
  id: string;
  name: string;
  capacity: number;
  price: string;
}

export interface GuestPoolEquipmentItem {
  id: string;
  name: string;
  rentalPrice: string;
}

export interface GuestPoolCatalog {
  activities: GuestPoolActivity[];
  cabanas: GuestPoolCabana[];
  equipment: GuestPoolEquipmentItem[];
}

export interface GuestPoolBooking {
  id: string;
  status: "OPEN" | "COMPLETED" | "PAID" | "CANCELLED";
  notes: string | null;
  createdAt: string;
  items: {
    id: string;
    kind: "ACTIVITY" | "CABANA" | "EQUIPMENT";
    quantity: number;
    unitPrice: string;
    scheduledTime: string | null;
    activity?: { id: string; name: string } | null;
    cabana?: { id: string; name: string } | null;
    equipmentItem?: { id: string; name: string } | null;
  }[];
}

export function getPoolCatalog() {
  return api.get<GuestPoolCatalog>("/guest/pool/catalog");
}

export function createPoolBooking(input: {
  notes?: string;
  items: { kind: "ACTIVITY" | "CABANA" | "EQUIPMENT"; activityId?: string; cabanaId?: string; equipmentItemId?: string; quantity: number; scheduledTime?: string }[];
}) {
  return api.post<GuestPoolBooking>("/guest/pool/bookings", input);
}

export function listMyPoolBookings() {
  return api.get<GuestPoolBooking[]>("/guest/pool/bookings");
}

// --- Laundry Services (new, real system — retires the old /guest/laundry-requests) ---

export interface GuestLaundryService {
  id: string;
  name: string;
  description: string | null;
  price: string;
  turnaroundHours: number;
  category?: { id: string; name: string };
}

export interface GuestLaundryOrder {
  id: string;
  status:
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
  notes: string | null;
  createdAt: string;
  items: { id: string; quantity: number; unitPrice: string; service?: { id: string; name: string } }[];
}

export function getLaundryServicesCatalog() {
  return api.get<GuestLaundryService[]>("/guest/laundry-services/catalog");
}

export function createLaundryServicesOrder(input: { notes?: string; items: { serviceId: string; quantity: number }[] }) {
  return api.post<GuestLaundryOrder>("/guest/laundry-services/orders", input);
}

export function listMyLaundryServicesOrders() {
  return api.get<GuestLaundryOrder[]>("/guest/laundry-services/orders");
}

// --- Housekeeping + Concierge requests ---

export function createMyServiceRequest(input: { category: GuestServiceCategory; type: string; details?: string }) {
  return api.post<GuestServiceRequest>("/guest/service-requests", input);
}

export function listMyServiceRequests(category?: GuestServiceCategory) {
  return api.get<GuestServiceRequest[]>(
    category ? `/guest/service-requests?category=${category}` : "/guest/service-requests",
  );
}

// --- Notifications (Phase 6.3, 2026-08-31) ---
// The guest portal's own feed — separate from staff's IN_APP notification
// bell, scoped to just this guest's own rows (see notificationService.ts's
// listMyNotifications). Not tied to any single Business Unit: a completed
// Housekeeping/Concierge request today, potentially anything else with a
// guestId tomorrow.

export interface GuestNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export function listMyNotifications() {
  return api.get<GuestNotification[]>("/guest/notifications");
}

export function markNotificationRead(id: string) {
  return api.post<void>(`/guest/notifications/${id}/read`);
}
