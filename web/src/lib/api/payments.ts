import { api } from "./client";
import type { Payment, PaymentStatus } from "./types";

// Restaurant Business Unit Program, Phase 16 (Master POS rollup) —
// businessUnitId/status/from/to are all optional filters; omitting all of
// them keeps the exact previous "every payment at this property" behavior.
export function listPayments(
  propertyId?: string,
  filters: { businessUnitId?: string; status?: PaymentStatus; from?: string; to?: string } = {},
) {
  const params = new URLSearchParams();
  if (propertyId) params.set("propertyId", propertyId);
  if (filters.businessUnitId) params.set("businessUnitId", filters.businessUnitId);
  if (filters.status) params.set("status", filters.status);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  const qs = params.toString();
  return api.get<Payment[]>(`/payments${qs ? `?${qs}` : ""}`);
}

export interface BusinessUnitPaymentTotal {
  businessUnitId: string;
  total: number;
  count: number;
}

export function getPaymentTotalsByBusinessUnit(propertyId?: string, filters: { from?: string; to?: string } = {}) {
  const params = new URLSearchParams();
  if (propertyId) params.set("propertyId", propertyId);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  const qs = params.toString();
  return api.get<BusinessUnitPaymentTotal[]>(`/payments/totals-by-business-unit${qs ? `?${qs}` : ""}`);
}

export function payWithMpesa(reservationId: string, input: { phoneNumber: string; amount: number }) {
  return api.post<Payment>(`/reservations/${reservationId}/pay/mpesa`, input);
}

export function payWithCash(reservationId: string, input: { amount: number }) {
  return api.post<Payment>(`/reservations/${reservationId}/pay/cash`, input);
}

export function payWithCard(reservationId: string, input: { amount: number }) {
  return api.post<Payment>(`/reservations/${reservationId}/pay/card`, input);
}
