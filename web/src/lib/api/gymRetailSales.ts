import { api } from "./client";

export interface GymRetailSale {
  id: string;
  inventoryItemId: string;
  quantity: string;
  unitPrice: string;
  memberId: string | null;
  guestName: string | null;
  staffId: string | null;
  createdAt: string;
  inventoryItem?: { id: string; name: string; unit: string };
  member?: { id: string; fullName: string } | null;
}

export function listRetailSales() {
  return api.get<GymRetailSale[]>("/gym/retail-sales");
}

export function sellRetailProduct(input: {
  inventoryItemId: string;
  quantity: number;
  unitPrice: number;
  memberId?: string;
  guestName?: string;
  method: "CASH" | "CARD";
}) {
  return api.post<GymRetailSale & { paymentPending?: boolean; checkoutUrl?: string; paymentId?: string }>("/gym/retail-sales", input);
}
