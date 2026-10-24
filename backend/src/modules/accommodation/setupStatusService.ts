import type { AccommodationOperatingModel } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { resolveEffectiveModels } from "./accommodationModelService.js";
import { HOSPITALITY_MODELS, MODEL_CATALOG } from "./accommodationModels.js";
import { eligibleModelsOn, loadEligibility } from "./unitService.js";
import { todayUtcDate } from "./stayDates.js";

// P2 Package 1 (A1) — GET /accommodation/setup-status. Computed from live
// data on every call (Doc C §3: "not stored as a wizard blob"), so it stays
// truthful if the operator edits buildings or units elsewhere. Steps follow
// the nine-step Accommodation Setup checklist; steps whose backend does not
// exist yet (rates beyond base price, operational services) say so instead
// of pretending to be complete.

type StepStatus = "DONE" | "DEFAULTED" | "TODO" | "OPTIONAL" | "BASE_PRICE_ONLY" | "NOT_AVAILABLE_YET";

export async function getSetupStatus(tenantId: string, propertyId: string | undefined) {
  return withTenant(tenantId, async (tx) => {
    const properties = await tx.property.findMany({
      where: propertyId ? { id: propertyId } : undefined,
      select: { id: true, name: true, status: true },
      orderBy: { createdAt: "asc" },
    });
    const today = todayUtcDate();
    const result = [];
    for (const property of properties) {
      const models = await resolveEffectiveModels(tx, property.id);
      const active = new Set<AccommodationOperatingModel>(models.active);
      const [roomTypeCount, buildings, rooms, staffCount] = await Promise.all([
        tx.roomType.count({ where: { propertyId: property.id } }),
        tx.building.groupBy({ by: ["status"], where: { propertyId: property.id }, _count: { _all: true } }),
        tx.room.findMany({ where: { propertyId: property.id }, select: { id: true, unitKind: true, isSellable: true, buildingId: true, parentUnitId: true, furnishing: true } }),
        tx.staff.count({ where: { primaryPropertyId: property.id } }),
      ]);
      const eligibility = await loadEligibility(tx, rooms.map((r) => r.id));
      const byKind: Record<string, number> = {};
      let withoutEligible = 0;
      const unitsByModel: Record<string, number> = {};
      for (const room of rooms) {
        byKind[room.unitKind] = (byKind[room.unitKind] ?? 0) + 1;
        const eligible = room.isSellable ? eligibleModelsOn(eligibility.get(room.id)!, today, active) : [];
        if (room.isSellable && eligible.length === 0) withoutEligible += 1;
        for (const model of eligible) unitsByModel[model] = (unitsByModel[model] ?? 0) + 1;
      }
      const activeBuildings = buildings.find((b) => b.status === "ACTIVE")?._count._all ?? 0;
      const inactiveBuildings = buildings.find((b) => b.status === "INACTIVE")?._count._all ?? 0;
      const parentIds = new Set(rooms.filter((r) => r.parentUnitId).map((r) => r.parentUnitId!));

      const warnings: string[] = [];
      if (models.source === "LEGACY_DEFAULT") warnings.push("No operating models configured yet: Hotel / Lodge applies by default.");
      if (withoutEligible > 0) warnings.push(`${withoutEligible} sellable unit(s) are not eligible for any active operating model.`);
      for (const model of models.active) {
        if (!unitsByModel[model]) warnings.push(`${MODEL_CATALOG[model].label} is active but no unit is eligible for it.`);
      }
      if (models.active.some((m) => HOSPITALITY_MODELS.has(m)) && roomTypeCount === 0) warnings.push("A hospitality model is active but no room types exist yet.");
      if (active.has("RESIDENTIAL_RENTAL")) warnings.push("Residential Rental is active: tenancy agreements, rent invoicing and deposits arrive in a later package (A5).");

      const steps: { key: string; label: string; status: StepStatus; note?: string }[] = [
        { key: "operating_models", label: "Operating models", status: models.source === "LEGACY_DEFAULT" ? "DEFAULTED" : "DONE" },
        { key: "location_structure", label: "Properties & buildings", status: activeBuildings > 0 ? "DONE" : "OPTIONAL", note: "Buildings are optional; units without a building stay valid." },
        { key: "units", label: "Units", status: rooms.length > 0 ? "DONE" : "TODO" },
        { key: "offerings", label: "Eligible offerings", status: rooms.length > 0 && withoutEligible === 0 ? "DONE" : "TODO" },
        { key: "rates", label: "Rates & rental terms", status: roomTypeCount > 0 ? "BASE_PRICE_ONLY" : "TODO", note: "Rate plans arrive with A3b; room type base prices apply until then." },
        { key: "operational_services", label: "Operational services", status: "NOT_AVAILABLE_YET" },
        { key: "staff", label: "Authorised staff", status: staffCount > 0 ? "DONE" : "TODO" },
      ];
      const ready = steps.every((s) => s.status !== "TODO");
      steps.push({ key: "review", label: "Review & activate", status: ready ? "DONE" : "TODO" });

      result.push({
        propertyId: property.id,
        propertyName: property.name,
        models: { source: models.source, active: models.active },
        roomTypes: roomTypeCount,
        buildings: { active: activeBuildings, inactive: inactiveBuildings },
        units: {
          total: rooms.length,
          sellable: rooms.filter((r) => r.isSellable).length,
          byKind,
          inBuildings: rooms.filter((r) => r.buildingId).length,
          compositeParents: parentIds.size,
          components: rooms.filter((r) => r.parentUnitId).length,
          withoutEligibleModel: withoutEligible,
          eligibleByModel: unitsByModel,
        },
        staffAssigned: staffCount,
        steps,
        warnings,
      });
    }
    return { properties: result };
  });
}
