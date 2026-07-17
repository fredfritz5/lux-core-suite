import { api } from "./client";
import type { Payment } from "./types";

export function listPayments() {
  return api.get<Payment[]>("/payments");
}

export function payWithMpesa(reservationId: string, input: { phoneNumber: string; amount: number }) {
  return api.post<Payment>(`/reservations/${reservationId}/pay/mpesa`, input);
}

export function payWithCash(reservationId: string, input: { amount: number }) {
  return api.post<Payment>(`/reservations/${reservationId}/pay/cash`, input);
}
