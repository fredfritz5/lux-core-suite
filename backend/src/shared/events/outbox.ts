import type { Prisma } from "@prisma/client";

export async function publishEvent(
  tx: Prisma.TransactionClient,
  tenantId: string,
  type: string,
  payload: Prisma.InputJsonObject,
): Promise<void> {
  await tx.eventLog.create({
    data: { tenantId, type, payload },
  });
}
