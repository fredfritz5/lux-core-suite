// Phase D3, step 1 continued — the dedicated backfill script for the
// nullable propertyId/businessUnitId columns added to `payments` by
// 20260826090000_d3_operational_foundation. Every existing Payment row
// has a reservationId today (it was a required column until this
// migration), so — unlike the D2 Business Unit backfill, which had to
// decide which Property a row belonged to — there is no ambiguity here:
// propertyId is simply copied from that row's own reservation, and
// businessUnitId is always "accommodation" (every historical payment
// was, by definition, a room charge — this generalization is what makes
// non-Accommodation charges possible going forward, not something that
// existed retroactively).
//
// Idempotent — scoped to `WHERE p."propertyId" IS NULL`, safe to re-run.
//
// Run with: npx tsx scripts/backfillPaymentPropertyAndBusinessUnit.ts
//   (add --dry-run to report without writing anything)

import { prisma } from "../src/shared/db/prisma.js";
import { withTenant } from "../src/shared/db/tenantContext.js";

const DRY_RUN = process.argv.includes("--dry-run");

async function main() {
  console.log(DRY_RUN ? "=== DRY RUN — no writes will be made ===" : "=== LIVE RUN ===");

  const tenants = await prisma.tenant.findMany({ select: { id: true, name: true } });
  let totalBackfilled = 0;

  for (const tenant of tenants) {
    const eligible = await withTenant(tenant.id, (tx) =>
      tx.payment.count({ where: { propertyId: null } }),
    );
    if (eligible === 0) continue;

    if (DRY_RUN) {
      console.log(`Tenant: ${tenant.name} (${tenant.id}) — ${eligible} payment(s) would be backfilled`);
      totalBackfilled += eligible;
      continue;
    }

    const updated = await withTenant(tenant.id, (tx) =>
      tx.$executeRaw`
        UPDATE "payments" p
        SET "propertyId" = r."propertyId", "businessUnitId" = 'accommodation'
        FROM "reservations" r
        WHERE p."reservationId" = r.id
          AND p."tenantId" = ${tenant.id}
          AND p."propertyId" IS NULL
      `,
    );
    console.log(`Tenant: ${tenant.name} (${tenant.id}) — backfilled ${updated} payment(s)`);
    totalBackfilled += updated;
  }

  console.log(`\n=== Total ${DRY_RUN ? "eligible" : "backfilled"}: ${totalBackfilled} ===`);

  const stillNull = await prisma.payment.count({ where: { propertyId: null } });
  console.log(`Payments still with NULL propertyId after this run: ${stillNull}${DRY_RUN ? " (dry run — expected to be unchanged)" : ""}`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
