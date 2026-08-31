import { api, API_URL } from "./client";
import type { AccountingSummary, Expense, ExpenseCategory, RevenueByDepartment } from "./types";

export function listExpenses(propertyId?: string, businessUnitId?: string) {
  const params = new URLSearchParams();
  if (propertyId) params.set("propertyId", propertyId);
  if (businessUnitId) params.set("businessUnitId", businessUnitId);
  const qs = params.toString();
  return api.get<Expense[]>(qs ? `/expenses?${qs}` : "/expenses");
}

export function createExpense(input: {
  propertyId: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  businessUnitId?: string;
}) {
  return api.post<Expense>("/expenses", input);
}

export function getAccountingSummary(propertyId?: string, businessUnitId?: string) {
  const params = new URLSearchParams();
  if (propertyId) params.set("propertyId", propertyId);
  if (businessUnitId) params.set("businessUnitId", businessUnitId);
  const qs = params.toString();
  return api.get<AccountingSummary>(qs ? `/accounting/summary?${qs}` : "/accounting/summary");
}

export function getRevenueByDepartment(propertyId?: string) {
  return api.get<RevenueByDepartment>(
    propertyId ? `/accounting/revenue-by-department?propertyId=${propertyId}` : "/accounting/revenue-by-department",
  );
}

// The one .xlsx export in the app (every other export is client-side
// CSV, see dashboard.reports.tsx) — this report is server-generated
// (via ExcelJS, from the same accounting aggregation query), so it's
// fetched as a binary blob and downloaded, not parsed as JSON like
// every other api.* call.
export async function exportRevenueByDepartment(propertyId?: string): Promise<void> {
  const qs = propertyId ? `?propertyId=${propertyId}` : "";
  const res = await fetch(`${API_URL}/accounting/revenue-by-department/export${qs}`, { credentials: "include" });
  if (!res.ok) throw new Error("Could not generate the report.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "revenue-by-department.xlsx";
  link.click();
  URL.revokeObjectURL(url);
}
