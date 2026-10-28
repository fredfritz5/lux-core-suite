import type { Prisma } from "@prisma/client";

// P2-01 — payment attribution to a cashier session.
//
// EVIDENCE RULE: a payment is attributed only when ALL of these are true at the moment its row is created, inside the
// same transaction: (1) an authenticated staff member is collecting it (the verified request context, or an explicit
// receiver); (2) that staff member has an OPEN cashier session; (3) the session is for the SAME property and the SAME
// Business Unit as the payment. Otherwise the pointer stays NULL — nothing is guessed, inferred later or backfilled.
//
// The session row is locked FOR SHARE here: a concurrent close (which takes FOR UPDATE) therefore waits for this payment
// to commit — and then counts it — or, if the close won, this lookup finds no open session and the payment is simply
// unattributed. A payment can never land in a session that is closing. The database guard trigger
// (payments_cashier_session_guard) re-checks all of this independently.
export async function attributeToCashierSession(
  tx: Prisma.TransactionClient,
  tenantId: string,
  input: { userId: string | undefined; propertyId: string; businessUnitId: string },
): Promise<string | null> {
  if (!input.userId) return null;
  const staff = await tx.staff.findFirst({ where: { userId: input.userId }, select: { id: true } });
  if (!staff) return null;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM cashier_sessions
    WHERE "tenantId" = ${tenantId} AND "openedByStaffId" = ${staff.id} AND status = 'OPEN'
      AND "propertyId" = ${input.propertyId} AND "businessUnitId" = ${input.businessUnitId}
    FOR SHARE`;
  return rows[0]?.id ?? null;
}
