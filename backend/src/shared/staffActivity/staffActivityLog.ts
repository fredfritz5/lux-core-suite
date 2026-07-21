import type { Prisma } from "@prisma/client";

interface LogStaffActivityInput {
  tenantId: string;
  propertyId: string;
  userId: string;
  action: string;
  refLabel?: string;
}

// Called inside the same transaction as the real action it's recording —
// a room passing inspection, a guest being checked in — so the log can
// never exist without the action it describes actually having happened.
export async function logStaffActivity(
  tx: Prisma.TransactionClient,
  input: LogStaffActivityInput,
): Promise<void> {
  await tx.staffActivityLog.create({ data: input });
}
