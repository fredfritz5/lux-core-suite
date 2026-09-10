import { api } from "./client";
import type { InventoryTransfer, InventoryTransferStatus } from "./types";

export function listInventoryTransfers(filters: { businessUnitId?: string; status?: InventoryTransferStatus } = {}) {
  const params = new URLSearchParams();
  if (filters.businessUnitId) params.set("businessUnitId", filters.businessUnitId);
  if (filters.status) params.set("status", filters.status);
  const qs = params.toString();
  return api.get<InventoryTransfer[]>(qs ? `/inventory-transfers?${qs}` : "/inventory-transfers");
}

export function requestTransfer(input: {
  fromBusinessUnitId: string;
  toBusinessUnitId: string;
  itemId: string;
  quantity: number;
  notes?: string;
}) {
  return api.post<InventoryTransfer>("/inventory-transfers", input);
}

export function respondToTransfer(id: string, accept: boolean) {
  return api.post<InventoryTransfer>(`/inventory-transfers/${id}/respond`, { accept });
}

export function issueTransfer(id: string) {
  return api.post<InventoryTransfer>(`/inventory-transfers/${id}/issue`);
}

export function receiveTransfer(id: string, toItemId: string) {
  return api.post<InventoryTransfer>(`/inventory-transfers/${id}/receive`, { toItemId });
}

export function cancelTransfer(id: string) {
  return api.post<InventoryTransfer>(`/inventory-transfers/${id}/cancel`);
}
