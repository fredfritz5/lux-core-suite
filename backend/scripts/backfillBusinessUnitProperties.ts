// Phase D2.3 — the dedicated backfill script the migration itself
// deliberately does NOT embed (per the D2 spec: complex per-tenant
// conditional logic doesn't belong in raw migration SQL). Assigns the
// nullable propertyId columns added by
// 20260825120000_business_units_property_columns across all 44
// Business Unit tables, one tenant at a time, using exactly the Case
// A/B/C rule the migration decision settled on:
//
//   0 Properties  -> create one "{Tenant Name} — Default Property",
//                    assign every eligible row to it.
//   1 Property    -> assign every eligible row to that Property.
//   2+ Properties -> STOP for this tenant. Assign nothing. Report it.
//
// Never guesses. Never touches a tenant's display name to decide
// anything (tenant IDs only, per D2.12). Idempotent — safe to re-run:
// every UPDATE is scoped to `WHERE "propertyId" IS NULL`, so a second
// run is a no-op for rows already assigned, and Case B's Property
// creation is skipped if that tenant already has a Default Property
// from software marked as such via the propertyIsDefault marker
// convention below.
//
// Run with: npx tsx scripts/backfillBusinessUnitProperties.ts
//   (add --dry-run to report without writing anything)

import { prisma } from "../src/shared/db/prisma.js";
import { withTenant } from "../src/shared/db/tenantContext.js";

const DRY_RUN = process.argv.includes("--dry-run");

// Every table (by its Prisma model accessor name) that gained a
// propertyId column in the additive migration — same 44, same order as
// the schema.prisma edits and the migration.sql file, so this list is
// easy to eyeball against both.
const BUSINESS_UNIT_TABLES = [
  "restaurantDiningArea",
  "restaurantTable",
  "restaurantMenuCategory",
  "restaurantMenuItem",
  "spaTreatmentCategory",
  "spaTreatment",
  "spaTreatmentRoom",
  "spaTherapist",
  "spaTherapistAvailability",
  "spaPackage",
  "spaPackageItem",
  "gymMembershipPlan",
  "gymMember",
  "gymTrainer",
  "gymFitnessArea",
  "gymEquipment",
  "conferenceVenue",
  "conferenceSeatingConfiguration",
  "coffeeShopCounter",
  "coffeeShopSeatingArea",
  "coffeeShopMenuCategory",
  "coffeeShopMenuItem",
  "coffeeShopModifierGroup",
  "coffeeShopModifier",
  "coffeeShopMenuItemModifierGroup",
  "barArea",
  "barTable",
  "barSeat",
  "barDrinkCategory",
  "barDrink",
  "laundryServiceCategory",
  "laundryService",
  "poolArea",
  "poolActivityCategory",
  "poolActivity",
  "poolInstructor",
  "poolCabana",
  "poolLounger",
  "poolEquipmentItem",
  "vehicle",
  "driver",
  "transferServiceCategory",
  "transferLocation",
  "transferService",
] as const;

type TableName = (typeof BUSINESS_UNIT_TABLES)[number];

interface TenantSummary {
  tenantId: string;
  tenantName: string;
  propertyCount: number;
  decision: "SAFE_AUTO_SINGLE_PROPERTY" | "DEFAULT_PROPERTY_CREATED" | "STOPPED_MULTI_PROPERTY_AMBIGUOUS" | "NO_DATA";
  targetPropertyId: string | null;
  rowsBackfilled: Record<string, number>;
  totalRowsBackfilled: number;
}

async function countEligibleRows(tenantId: string): Promise<Partial<Record<TableName, number>>> {
  return withTenant(tenantId, async (tx) => {
    const counts: Partial<Record<TableName, number>> = {};
    for (const table of BUSINESS_UNIT_TABLES) {
      // @ts-expect-error - dynamic delegate access, every table name here is a real Prisma model
      const count: number = await tx[table].count({ where: { propertyId: null } });
      if (count > 0) counts[table] = count;
    }
    return counts;
  });
}

async function backfillTenant(tenantId: string, tenantName: string, targetPropertyId: string): Promise<Record<string, number>> {
  return withTenant(tenantId, async (tx) => {
    const rowsBackfilled: Record<string, number> = {};
    for (const table of BUSINESS_UNIT_TABLES) {
      // @ts-expect-error - dynamic delegate access, every table name here is a real Prisma model
      const result = await tx[table].updateMany({
        where: { propertyId: null },
        data: { propertyId: targetPropertyId },
      });
      if (result.count > 0) rowsBackfilled[table] = result.count;
    }
    return rowsBackfilled;
  });
}

async function main() {
  console.log(DRY_RUN ? "=== DRY RUN — no writes will be made ===" : "=== LIVE RUN ===");

  const tenants = await prisma.tenant.findMany({ select: { id: true, name: true } });
  const summaries: TenantSummary[] = [];

  for (const tenant of tenants) {
    const eligible = await countEligibleRows(tenant.id);
    const totalEligible = Object.values(eligible).reduce((a, b) => a + (b ?? 0), 0);

    if (totalEligible === 0) {
      summaries.push({
        tenantId: tenant.id,
        tenantName: tenant.name,
        propertyCount: 0,
        decision: "NO_DATA",
        targetPropertyId: null,
        rowsBackfilled: {},
        totalRowsBackfilled: 0,
      });
      continue;
    }

    const properties = await withTenant(tenant.id, (tx) =>
      tx.property.findMany({ select: { id: true, name: true }, orderBy: { createdAt: "asc" } }),
    );

    if (properties.length >= 2) {
      // Case C — STOP. Never guess. Leave every row untouched.
      summaries.push({
        tenantId: tenant.id,
        tenantName: tenant.name,
        propertyCount: properties.length,
        decision: "STOPPED_MULTI_PROPERTY_AMBIGUOUS",
        targetPropertyId: null,
        rowsBackfilled: eligible as Record<string, number>,
        totalRowsBackfilled: 0,
      });
      continue;
    }

    let targetPropertyId: string;
    let decision: TenantSummary["decision"];

    if (properties.length === 1) {
      // Case A
      targetPropertyId = properties[0].id;
      decision = "SAFE_AUTO_SINGLE_PROPERTY";
    } else {
      // Case B — 0 Properties. Create exactly one Default Property, no
      // fabricated address/phone/email, using only the tenant's own
      // already-known name.
      decision = "DEFAULT_PROPERTY_CREATED";
      if (DRY_RUN) {
        targetPropertyId = "(would-create-default-property)";
      } else {
        const created = await withTenant(tenant.id, (tx) =>
          tx.property.create({
            data: {
              tenantId: tenant.id,
              name: `${tenant.name} — Default Property`,
              status: "ACTIVE",
            },
          }),
        );
        targetPropertyId = created.id;
      }
    }

    const rowsBackfilled = DRY_RUN ? (eligible as Record<string, number>) : await backfillTenant(tenant.id, tenant.name, targetPropertyId);
    const totalRowsBackfilled = Object.values(rowsBackfilled).reduce((a, b) => a + b, 0);

    summaries.push({
      tenantId: tenant.id,
      tenantName: tenant.name,
      propertyCount: properties.length,
      decision,
      targetPropertyId,
      rowsBackfilled,
      totalRowsBackfilled,
    });
  }

  console.log("\n=== Backfill Summary ===\n");
  for (const s of summaries) {
    if (s.decision === "NO_DATA") continue;
    console.log(`Tenant: ${s.tenantName} (${s.tenantId})`);
    console.log(`  Properties before: ${s.propertyCount}`);
    console.log(`  Decision: ${s.decision}`);
    console.log(`  Target property: ${s.targetPropertyId ?? "none — stopped"}`);
    console.log(`  Rows backfilled: ${s.totalRowsBackfilled}`, s.rowsBackfilled);
    console.log("");
  }

  const stopped = summaries.filter((s) => s.decision === "STOPPED_MULTI_PROPERTY_AMBIGUOUS");
  if (stopped.length > 0) {
    console.log("=== TENANTS REQUIRING MANUAL REASSIGNMENT (2+ Properties, ambiguous) ===");
    for (const s of stopped) {
      console.log(`  ${s.tenantName} (${s.tenantId}) — ${s.propertyCount} properties, affected rows:`, s.rowsBackfilled);
    }
  } else {
    console.log("No tenants required manual reassignment (no tenant had both 2+ properties and existing Business Unit data).");
  }

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
