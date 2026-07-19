import { withTenant } from "../../shared/db/tenantContext.js";

export async function listExpenses(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.expense.findMany({ where: propertyId ? { propertyId } : undefined, orderBy: { createdAt: "desc" } }),
  );
}

export async function createExpense(
  tenantId: string,
  input: {
    propertyId: string;
    category: "SUPPLIES" | "UTILITIES" | "PAYROLL" | "MAINTENANCE" | "OTHER";
    description: string;
    amount: number;
  },
) {
  return withTenant(tenantId, (tx) => tx.expense.create({ data: { tenantId, ...input } }));
}

// Payment has no propertyId of its own — it's always tied to a reservation,
// which has one — so property-scoping revenue means filtering through that
// relation rather than a direct column.
export async function getAccountingSummary(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const [revenue, expenses] = await Promise.all([
      tx.payment.aggregate({
        _sum: { amount: true },
        where: { status: "COMPLETED", ...(propertyId ? { reservation: { propertyId } } : {}) },
      }),
      tx.expense.aggregate({
        _sum: { amount: true },
        where: propertyId ? { propertyId } : undefined,
      }),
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
