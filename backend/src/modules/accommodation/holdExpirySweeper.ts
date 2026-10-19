import { prisma } from "../../shared/db/prisma.js";
import { expireStaleHolds } from "./holdService.js";

// P2 Package 1 (A3a) — tidies up expired holds nobody has competed for.
// NOT needed for correctness: an expired hold is released by the ledger
// writer inside any transaction that claims the same unit, so a booking is
// never blocked by an expired hold even if this job never runs. This keeps
// hold lists and reports honest. Same tenant iteration pattern as the OTA
// poller (tenants has no RLS; every tenant's own rows go through
// withTenant).
const SWEEP_INTERVAL_MS = 60 * 1000;

export async function sweepExpiredHolds(): Promise<number> {
  const tenants = await prisma.tenant.findMany({ select: { id: true } });
  let total = 0;
  for (const { id } of tenants) {
    try {
      total += await expireStaleHolds(id);
    } catch (error) {
      console.error(`[hold-sweeper] failed for tenant ${id}`, error);
    }
  }
  return total;
}

export function startHoldExpirySweeper(): void {
  setInterval(() => {
    sweepExpiredHolds()
      .then((n) => {
        if (n > 0) console.log(`[hold-sweeper] expired ${n} hold(s)`);
      })
      .catch((err) => console.error("[hold-sweeper] sweep error", err));
  }, SWEEP_INTERVAL_MS);
  console.log("[hold-sweeper] started");
}
