import { api } from "./client";
import type { Payment } from "./types";

export function listPayments(propertyId?: string) {
  return api.get<Payment[]>(propertyId ? `/payments?propertyId=${propertyId}` : "/payments");
}

export function payWithMpesa(
  reservationId: string,
  input: { phoneNumber: string; amount: number },
) {
  return api.post<Payment>(`/reservations/${reservationId}/pay/mpesa`, input);
}

export function payWithCash(reservationId: string, input: { amount: number }) {
  return api.post<Payment>(`/reservations/${reservationId}/pay/cash`, input);
}
