import { api } from "./client";
import type { DashboardReport } from "./types";

export function getDashboardReport(propertyId?: string) {
  return api.get<DashboardReport>(propertyId ? `/reports/dashboard?propertyId=${propertyId}` : "/reports/dashboard");
}

// EPIC1 gap-closure (user feedback, 2026-08-30) — Accommodation's first
// dedicated, date-range report (getDashboardReport above is the fixed
// "today"/"last 30 days" Overview widget). Accrual room-type/source
// breakdowns and occupancy/ADR/RevPAR, cash-basis totalSales/refunds/
// payment methods — see reportingService.getAccommodationSalesReport's
// own comment for why those two are expected to differ.
export interface AccommodationSalesReport {
  from: string;
  to: string;
  totalSales: number;
  totalDiscounts: number;
  totalRefunds: number;
  bookingsCount: number;
  earnedReservationsCount: number;
  cancelledCount: number;
  noShowCount: number;
  nightsSold: number;
  occupancy: number;
  adr: number;
  revpar: number;
  paymentMethods: { method: string; amount: number }[];
  salesByRoomType: { name: string; amount: number }[];
  salesBySource: { source: string; amount: number }[];
}

export function getAccommodationSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<AccommodationSalesReport>(`/reports/accommodation/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Restaurant's first dedicated report.
export interface RestaurantSalesReport {
  from: string;
  to: string;
  totalSales: number;
  totalDiscounts: number;
  totalRefunds: number;
  ordersCount: number;
  activeOrdersCount: number;
  cancelledCount: number;
  voidedCount: number;
  voidedLineCount: number;
  averageOrderValue: number;
  paymentMethods: { method: string; amount: number }[];
  topItems: { name: string; amount: number }[];
  salesByCategory: { name: string; amount: number }[];
  salesByTable: { label: string; amount: number; orders: number }[];
}

export function getRestaurantSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<RestaurantSalesReport>(`/reports/restaurant/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Bar's first dedicated report, same shape as
// Restaurant's.
export type BarSalesReport = RestaurantSalesReport;

export function getBarSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<BarSalesReport>(`/reports/bar/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Coffee Shop's first dedicated report, same shape.
export type CoffeeShopSalesReport = RestaurantSalesReport;

export function getCoffeeShopSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<CoffeeShopSalesReport>(`/reports/coffee-shop/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Spa's first dedicated report. Different shape from
// the cart-based BUs above: Spa has three transaction types (appointment,
// package purchase, retail sale), not one order type, so it's its own
// interface rather than reusing RestaurantSalesReport's shape.
export interface SpaSalesReport {
  from: string;
  to: string;
  totalSales: number;
  totalDiscounts: number;
  totalRefunds: number;
  appointmentsCount: number;
  paidAppointmentsCount: number;
  cancelledCount: number;
  noShowCount: number;
  voidedCount: number;
  packagesSoldCount: number;
  retailSalesCount: number;
  averageAppointmentValue: number;
  paymentMethods: { method: string; amount: number }[];
  salesByTreatment: { name: string; amount: number }[];
  salesByTherapist: { name: string; amount: number }[];
  salesByPackage: { name: string; amount: number; count: number }[];
  salesByProduct: { name: string; amount: number; quantity: number }[];
}

export function getSpaSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<SpaSalesReport>(`/reports/spa/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Conference & Events' first dedicated report.
// Single-booking shape, and the enquiry→quote→tentative→confirm→paid
// funnel is a first-class metric here (conversionRate), not just revenue.
export interface ConferenceEventsReport {
  from: string;
  to: string;
  totalSales: number;
  totalRefunds: number;
  enquiriesCount: number;
  paidCount: number;
  cancelledCount: number;
  conversionRate: number;
  countByStatus: Record<string, number>;
  paymentMethods: { method: string; amount: number }[];
  salesByVenue: { name: string; amount: number }[];
}

export function getConferenceEventsReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<ConferenceEventsReport>(`/reports/conference-events/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Gym & Fitness' first dedicated report. Four
// distinct transaction types sharing only Payment (membership/class/PT/
// retail), same multi-transaction-type shape as Spa's report.
export interface GymSalesReport {
  from: string;
  to: string;
  totalSales: number;
  totalRefunds: number;
  activeMembers: number;
  pendingMembers: number;
  newMembersCount: number;
  paidPtAppointmentsCount: number;
  retailSalesCount: number;
  classBookingsCount: number;
  classAttendedCount: number;
  paymentMethods: { method: string; amount: number }[];
  salesByPlan: { name: string; amount: number; count: number }[];
  salesByTrainer: { name: string; amount: number }[];
  salesByProduct: { name: string; amount: number; quantity: number }[];
}

export function getGymSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<GymSalesReport>(`/reports/gym/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Airport Transfers & Transportation's first
// dedicated report. Single-booking shape, like Conference/Spa.
export interface TransportationSalesReport {
  from: string;
  to: string;
  totalSales: number;
  totalRefunds: number;
  bookingsCount: number;
  paidCount: number;
  cancelledCount: number;
  roomChargeCount: number;
  countByStatus: Record<string, number>;
  paymentMethods: { method: string; amount: number }[];
  salesByService: { name: string; amount: number }[];
  salesByDriver: { name: string; amount: number }[];
}

export function getTransportationSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<TransportationSalesReport>(`/reports/transportation/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Pool & Recreation's first dedicated report.
// Cart-shaped, like Bar/Coffee Shop.
export interface PoolRecreationSalesReport {
  from: string;
  to: string;
  totalSales: number;
  totalRefunds: number;
  bookingsCount: number;
  activeBookingsCount: number;
  cancelledCount: number;
  averageBookingValue: number;
  paymentMethods: { method: string; amount: number }[];
  salesByActivity: { name: string; amount: number }[];
  salesByCabana: { name: string; amount: number }[];
  salesByEquipment: { name: string; amount: number }[];
}

export function getPoolRecreationSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<PoolRecreationSalesReport>(`/reports/pool-recreation/sales?${params.toString()}`);
}

// EPIC 1 gap-closure — Laundry Services' first dedicated report.
// Cart-shaped, like Bar/Coffee Shop/Pool.
export interface LaundryServicesSalesReport {
  from: string;
  to: string;
  totalSales: number;
  totalRefunds: number;
  ordersCount: number;
  activeOrdersCount: number;
  cancelledCount: number;
  roomChargeCount: number;
  countByStatus: Record<string, number>;
  paymentMethods: { method: string; amount: number }[];
  salesByService: { name: string; amount: number }[];
}

export function getLaundryServicesSalesReport(input: { from: string; to: string }) {
  const params = new URLSearchParams({ from: input.from, to: input.to });
  return api.get<LaundryServicesSalesReport>(`/reports/laundry-services/sales?${params.toString()}`);
}

// P1 — the management workspaces' single, labelled "collected" figure
// (GET /reports/management-summary, `reports`). Completed payments only,
// all Business Units, by payment record date (UTC). It is NOT accrual
// revenue and is deliberately not mixed with the Accommodation dashboard's
// ADR/RevPAR (DEF-04) or the stay-based Accommodation sales report — the
// UI labels the basis wherever it is shown. Scope is decided by the server
// (a branch-restricted user always gets their own branch only).
export interface MoneyWindow {
  total: number;
  count: number;
}

export interface ManagementSummaryUnitRow {
  businessUnitId: string;
  today: MoneyWindow;
  last7Days: MoneyWindow;
  last30Days: MoneyWindow;
}

export interface ManagementSummaryPropertyRow {
  propertyId: string;
  today: MoneyWindow;
  last7Days: MoneyWindow;
  last30Days: MoneyWindow;
  pendingPayments: number;
  refundedLast30Days: MoneyWindow;
  byBusinessUnit: ManagementSummaryUnitRow[];
}

export interface ManagementSummary {
  basis: { metric: "completed_payments"; label: string; description: string; timezone: string };
  generatedAt: string;
  scope: { propertyId: string | null };
  windows: Record<"today" | "last7Days" | "last30Days", { from: string; to: string }>;
  totals: {
    today: MoneyWindow;
    last7Days: MoneyWindow;
    last30Days: MoneyWindow;
    refundedLast30Days: MoneyWindow;
    pendingPayments: number;
  };
  byProperty: ManagementSummaryPropertyRow[];
}

export function getManagementSummary(propertyId?: string) {
  return api.get<ManagementSummary>(propertyId ? `/reports/management-summary?propertyId=${encodeURIComponent(propertyId)}` : "/reports/management-summary");
}
