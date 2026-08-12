import { api } from "./client";
import type { AccountingSummary, Expense, ExpenseCategory, RevenueByDepartment } from "./types";

export function listExpenses(propertyId?: string) {
  return api.get<Expense[]>(propertyId ? `/expenses?propertyId=${propertyId}` : "/expenses");
}

export function createExpense(input: {
  propertyId: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
}) {
  return api.post<Expense>("/expenses", input);
}

export function getAccountingSummary(propertyId?: string) {
  return api.get<AccountingSummary>(
    propertyId ? `/accounting/summary?propertyId=${propertyId}` : "/accounting/summary",
  );
}

export function getRevenueByDepartment(propertyId?: string) {
  return api.get<RevenueByDepartment>(
    propertyId
      ? `/accounting/revenue-by-department?propertyId=${propertyId}`
      : "/accounting/revenue-by-department",
  );
}
