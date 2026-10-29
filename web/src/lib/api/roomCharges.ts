import { api } from "./client";

// P2-06 shared charge-to-room. One contract for every selling unit; the server decides (property, stay, status, authority).
export type ChargeSourceType = "kitchen_order" | "bar_order" | "coffee_shop_order";

export interface RoomChargeLookup {
  roomId: string;
  roomLabel: string;
  eligible: boolean;
  reservationId: string | null;
  guestName: string | null;
}

export interface RoomChargePosting {
  id: string;
  sourceType: string;
  sourceId: string;
  businessUnitId: string;
  reservationId: string;
  amount: string;
  status: "POSTED" | "REVERSED";
  effectiveStatus: string;
  folioLineMatches?: boolean | null;
  paymentCollected: false;
}

export function lookupChargeableRoom(roomId: string, sourceType: ChargeSourceType) {
  return api.get<RoomChargeLookup>(`/room-charges/lookup?roomId=${encodeURIComponent(roomId)}&sourceType=${sourceType}`);
}

// idempotencyKey: generate ONE per confirmation (not per click) so a double tap or a retry can never charge twice.
export function chargeToRoom(input: { sourceType: ChargeSourceType; sourceId: string; reservationId: string; idempotencyKey: string }) {
  return api.post<RoomChargePosting>("/room-charges", input);
}
