import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";

// existingTx lets a caller that's already inside its own
// prisma.$transaction(...) (e.g. signup, which needs tenant creation +
// permission/role seeding + business unit installs to succeed or fail
// together) reuse that same connection instead of opening a second, nested
// one — Prisma doesn't support true nested $transaction calls on the same
// client, and set_config('...', true) is transaction-local anyway, so
// re-running it against an already-open outer transaction is both correct
// and necessary, not redundant. Every existing call site (just two
// positional args) is unaffected — existingTx is opt-in.
// options (Phase 5): a per-call transaction time limit for the rare operations that legitimately do a lot of work in one go (tenant
// bootstrap seeds every default role and permission). Everything else keeps Prisma's 5 s default on purpose: a short limit is what turns
// overload into a fast, clean failure instead of a long queue, so it is NOT raised globally. Ignored when an existing transaction is reused.
export async function withTenant<T>(
  tenantId: string,
  run: (tx: Prisma.TransactionClient) => Promise<T>,
  existingTx?: Prisma.TransactionClient,
  options?: { timeout?: number; maxWait?: number },
): Promise<T> {
  if (existingTx) {
    await existingTx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
    return run(existingTx);
  }
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT set_config('app.current_tenant_id', ${tenantId}, true)`;
    return run(tx);
  }, options);
}
