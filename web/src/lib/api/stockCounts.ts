import { api } from "./client";
import type { StockCount, StockCountLine, StockCountStatus } from "./types";

export function listStockCounts(filters: { businessUnitId?: string; status?: StockCountStatus } = {}) {
  const params = new URLSearchParams();
  if (filters.businessUnitId) params.set("businessUnitId", filters.businessUnitId);
  if (filters.status) params.set("status", filters.status);
  const qs = params.toString();
  return api.get<StockCount[]>(qs ? `/stock-counts?${qs}` : "/stock-counts");
}

export function getStockCount(id: string) {
  return api.get<StockCount>(`/stock-counts/${id}`);
}

export function startStockCount(input: { businessUnitId?: string; notes?: string }) {
  return api.post<StockCount>("/stock-counts", input);
}

export function recordCountedQuantity(stockCountId: string, itemId: string, actualQuantity: number, varianceReason?: string) {
  return api.post<StockCountLine>(`/stock-counts/${stockCountId}/lines`, { itemId, actualQuantity, varianceReason });
}

export function completeStockCount(id: string) {
  return api.post<StockCount>(`/stock-counts/${id}/complete`);
}

export function cancelStockCount(id: string) {
  return api.post<StockCount>(`/stock-counts/${id}/cancel`);
}
