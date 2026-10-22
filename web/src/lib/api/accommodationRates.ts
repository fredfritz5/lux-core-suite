import { api } from "./client";
import type { AccommodationOperatingModel, Room, RoomType } from "./types";

export type RateBasis = "NIGHTLY" | "WEEKLY" | "MONTHLY";
export type RatePlanStatus = "DRAFT" | "ACTIVE" | "ARCHIVED";

export interface AccommodationRatePrice {
  id: string;
  startDate: string;
  endDate: string | null;
  daysOfWeek: number;
  amount: string;
  priority: number;
}

export interface AccommodationRatePlan {
  id: string;
  propertyId: string;
  roomTypeId: string | null;
  roomId: string | null;
  model: AccommodationOperatingModel;
  code: string;
  name: string;
  basis: RateBasis;
  currency: string;
  status: RatePlanStatus;
  validFrom: string | null;
  validTo: string | null;
  minStayNights: number | null;
  maxStayNights: number | null;
  weeklyRemainderNightlyAmount: string | null;
  cancellationTerms: Record<string, unknown> | null;
  prices: AccommodationRatePrice[];
  roomType?: Pick<RoomType, "id" | "name"> | null;
  room?: Pick<Room, "id" | "label"> | null;
}

export interface AccommodationQuote {
  id: string;
  operatingModel: AccommodationOperatingModel;
  ratePlanId: string;
  checkIn: string;
  checkOut: string;
  currency: string;
  accommodationTotal: string;
  discountTotal: string;
  feeTotal: string;
  taxTotal: string;
  total: string;
  rateBreakdown: Array<{ description: string; amount: string; periodStart: string; periodEnd: string }>;
  policySnapshot: Record<string, unknown>;
  expiresAt: string;
}

const q = (propertyId: string) => `?propertyId=${encodeURIComponent(propertyId)}`;

export const accommodationRateKeys = {
  all: ["accommodation-rate-plans"] as const,
  plans: (propertyId: string) => ["accommodation-rate-plans", propertyId] as const,
};

export function listAccommodationRatePlans(propertyId: string) {
  return api.get<AccommodationRatePlan[]>(`/accommodation/rate-plans${q(propertyId)}`);
}

export function createAccommodationRatePlan(propertyId: string, input: {
  model: AccommodationOperatingModel; code: string; name: string; basis: RateBasis; currency: "KES";
  roomTypeId?: string; roomId?: string; validFrom?: string; validTo?: string;
  minStayNights?: number; maxStayNights?: number; weeklyRemainderNightlyAmount?: string;
}) {
  return api.post<AccommodationRatePlan>(`/accommodation/rate-plans${q(propertyId)}`, input);
}

export function addAccommodationRatePrice(propertyId: string, id: string, input: {
  startDate: string; endDate?: string; daysOfWeek: number; amount: string; priority: number;
}) {
  return api.post<AccommodationRatePrice>(`/accommodation/rate-plans/${id}/prices${q(propertyId)}`, input);
}

export function updateAccommodationRatePlan(propertyId: string, id: string, input: {
  name?: string; validFrom?: string | null; validTo?: string | null; minStayNights?: number | null;
  maxStayNights?: number | null; weeklyRemainderNightlyAmount?: string | null;
}) {
  return api.patch<AccommodationRatePlan>(`/accommodation/rate-plans/${id}${q(propertyId)}`, input);
}

export function setAccommodationRatePlanStatus(propertyId: string, id: string, status: RatePlanStatus) {
  return api.patch<AccommodationRatePlan>(`/accommodation/rate-plans/${id}/status${q(propertyId)}`, { status });
}

export function createAccommodationQuote(propertyId: string, input: {
  roomId: string; operatingModel: AccommodationOperatingModel; ratePlanId: string; checkIn: string; checkOut: string;
}) {
  return api.post<AccommodationQuote>(`/accommodation/quotes${q(propertyId)}`, input);
}
