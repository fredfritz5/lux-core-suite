import type { Prisma } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { recordGenericPayment, initiateGatewayPayment } from "../payments/paymentService.js";
import { recordMovement } from "../inventory/inventoryService.js";
import { getConfig } from "../businessUnits/businessUnitService.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

// Tax/service-charge rates come from Gym's own settings page
// (dashboard.gym.settings.tsx) via the same generic
// BusinessUnitInstallation.settings bag every unit uses — see
// barOrderService.getBarOrderBalance's identical fix for the full
// reasoning (Restaurant gap-closure, applied here for parity).
async function applyTaxAndServiceCharge(tenantId: string, subtotal: number): Promise<number> {
  const settings = (await getConfig(tenantId, "gym")) ?? {};
  const taxRatePercent = Number(settings.taxRatePercent) || 0;
  const serviceChargePercent = Number(settings.serviceChargePercent) || 0;
  const taxAmount = round2(subtotal * (taxRatePercent / 100));
  const serviceChargeAmount = round2(subtotal * (serviceChargePercent / 100));
  return round2(subtotal + taxAmount + serviceChargeAmount);
}

// EPIC 1 gap-closure — a retail product sale (supplements, gear),
// distinct from a membership/class/PT sale. Decrements the shared
// Inventory ledger, same choke point (recordMovement) Spa's
// sellRetailProduct already uses.

export function listRetailSales(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.gymRetailSale.findMany({
      where: propertyId ? { propertyId } : undefined,
      include: { inventoryItem: { select: { id: true, name: true, unit: true } }, member: { select: { id: true, fullName: true } } },
      orderBy: { createdAt: "desc" },
    }),
  );
}

export class RetailItemPropertyMismatchError extends Error {
  constructor(propertyId: string) {
    super(`The selected product does not belong to property ${propertyId}`);
  }
}

interface SellRetailInput {
  inventoryItemId: string;
  quantity: number;
  unitPrice: number;
  memberId?: string;
  guestName?: string;
  staffId?: string;
  method: "CASH" | "CARD";
}

export async function sellRetailProduct(tenantId: string, propertyId: string, input: SellRetailInput) {
  // Inventory movement + sale row are created inside the transaction as
  // before; the CARD branch below makes a slow external HTTP call to
  // Razzo Pay (initiateGatewayPayment) and must happen outside it — same
  // split payBarOrder/payKitchenOrder already use.
  const { sale, amount } = await withTenant(tenantId, async (tx: Prisma.TransactionClient) => {
    const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: input.inventoryItemId }, select: { propertyId: true } });
    if (item.propertyId !== propertyId) throw new RetailItemPropertyMismatchError(propertyId);

    await recordMovement(tx, tenantId, input.inventoryItemId, "CONSUMED", -Math.abs(input.quantity), { department: "GYM", note: "Gym retail sale" }, propertyId);

    const sale = await tx.gymRetailSale.create({
      data: {
        tenantId,
        propertyId,
        inventoryItemId: input.inventoryItemId,
        quantity: input.quantity,
        unitPrice: input.unitPrice,
        memberId: input.memberId,
        guestName: input.guestName,
        staffId: input.staffId,
      },
      include: { inventoryItem: true, member: true },
    });

    const amount = await applyTaxAndServiceCharge(tenantId, input.unitPrice * input.quantity);
    return { sale, amount };
  });

  if (input.method === "CARD") {
    const payment = await initiateGatewayPayment({
      tenantId,
      propertyId,
      businessUnitId: "gym",
      referenceType: "gym_retail_sale",
      referenceId: sale.id,
      amount,
      method: "CARD",
      transactionDesc: `Gym Retail Sale ${sale.id}`,
    });
    // Inventory is already decremented and the sale row already created
    // above, same as CASH — only the payment itself is pending until the
    // gateway confirms it (mirrors gymMemberService.sellMembership's
    // equivalent choice).
    return { ...sale, paymentPending: true, checkoutUrl: payment.checkoutUrl ?? undefined, paymentId: payment.id };
  }

  await recordGenericPayment(tenantId, {
    propertyId,
    businessUnitId: "gym",
    amount,
    method: "CASH",
    referenceType: "gym_retail_sale",
    referenceId: sale.id,
  });

  return sale;
}
