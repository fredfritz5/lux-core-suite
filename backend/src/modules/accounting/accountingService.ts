import { withTenant } from "../../shared/db/tenantContext.js";

export async function listExpenses(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.expense.findMany({ orderBy: { createdAt: "desc" } }));
}

export async function createExpense(
  tenantId: string,
  input: {
    category: "SUPPLIES" | "UTILITIES" | "PAYROLL" | "MAINTENANCE" | "OTHER";
    description: string;
    amount: number;
  },
) {
  return withTenant(tenantId, (tx) => tx.expense.create({ data: { tenantId, ...input } }));
}

export async function getAccountingSummary(tenantId: string) {
  return withTenant(tenantId, async (tx) => {
    const [revenue, expenses] = await Promise.all([
      tx.payment.aggregate({ _sum: { amount: true }, where: { status: "COMPLETED" } }),
      tx.expense.aggregate({ _sum: { amount: true } }),
    ]);

    const totalRevenue = Number(revenue._sum.amount ?? 0);
    const totalExpenses = Number(expenses._sum.amount ?? 0);

    return {
      totalRevenue,
      totalExpenses,
      netIncome: totalRevenue - totalExpenses,
    };
  });
}
