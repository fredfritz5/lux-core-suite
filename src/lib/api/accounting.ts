import { api } from "./client";
import type { AccountingSummary, Expense, ExpenseCategory } from "./types";

export function listExpenses() {
  return api.get<Expense[]>("/expenses");
}

export function createExpense(input: { category: ExpenseCategory; description: string; amount: number }) {
  return api.post<Expense>("/expenses", input);
}

export function getAccountingSummary() {
  return api.get<AccountingSummary>("/accounting/summary");
}
