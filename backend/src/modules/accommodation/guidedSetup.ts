import type { AccommodationOperatingModel } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { MODEL_CATALOG } from "./accommodationModels.js";
import { resolveEffectiveModels } from "./accommodationModelService.js";
import { computeModelReadiness, type ModelReadiness } from "./modelReadiness.js";

// UX-3 — the guided Accommodation setup.
//
// Six plain-language steps, derived ENTIRELY from what is saved (the branch's models, details, units, prices,
// staff and the server's own model readiness). Nothing about progress is stored separately, so the guide is
// resumable by construction: leave, refresh, sign in on another device — it always shows where things really
// are. It never marks a model ready; "Open for bookings" is true only when the server says a model is READY.

export type GuidedStepKey = "models" | "property" | "units" | "pricing" | "team" | "open";
export type GuidedStepStatus = "DONE" | "TODO";

export type GuidedAction =
  | { kind: "choose-models"; label: string }
  | { kind: "edit-property"; label: string }
  | { kind: "link"; label: string; path: string };

export interface GuidedStep {
  key: GuidedStepKey;
  title: string;
  status: GuidedStepStatus;
  // The team step can be skipped without blocking bookings.
  optional: boolean;
  summary: string;
  action: GuidedAction | null;
  // Plain-language reasons, only on the final step.
  blockers: string[];
}

export interface GuidedSetupFacts {
  property: { name: string; address: string | null; phone: string | null };
  modelsSource: "PROPERTY" | "TENANT_DEFAULT" | "LEGACY_DEFAULT";
  readiness: ModelReadiness[];
  units: number;
  staff: number;
}

export interface GuidedSetup {
  steps: GuidedStep[];
  total: number;
  doneCount: number;
  // First unfinished required step, else the optional one, else null when everything is done.
  nextStepKey: GuidedStepKey | null;
  // True when every required step is done: the branch can take real bookings today.
  complete: boolean;
}

const has = (v: string | null | undefined) => Boolean(v && v.trim());
const list = (labels: string[]) => (labels.length <= 1 ? labels.join("") : `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`);

export function deriveGuidedSetup(f: GuidedSetupFacts): GuidedSetup {
  const labels = f.readiness.map((m) => m.label);

  // 1 — what kind of accommodation. "Saved" means the Owner chose; the default every new business starts on
  // does not count as a decision.
  const modelsDone = f.modelsSource !== "LEGACY_DEFAULT";
  const models: GuidedStep = {
    key: "models",
    title: "What kind of accommodation do you run?",
    status: modelsDone ? "DONE" : "TODO",
    optional: false,
    summary: modelsDone
      ? `You run: ${list(labels) || "nothing switched on yet"}.`
      : "Your business starts as a hotel. Tell us how you rent out your places — you can pick more than one.",
    action: { kind: "choose-models", label: modelsDone ? "Change" : "Choose" },
    blockers: [],
  };

  // 2 — property details guests will see.
  const propertyDone = has(f.property.name) && (has(f.property.address) || has(f.property.phone));
  const property: GuidedStep = {
    key: "property",
    title: "Your property",
    status: propertyDone ? "DONE" : "TODO",
    optional: false,
    summary: propertyDone ? `${f.property.name}${has(f.property.address) ? ` · ${f.property.address!.trim()}` : ""}` : "Add the address or phone number guests will see.",
    action: { kind: "edit-property", label: propertyDone ? "Edit details" : "Add details" },
    blockers: [],
  };

  // 3 — rooms or apartments (the shared Room-based inventory; this step only guides the Owner there).
  const unitsDone = f.units > 0;
  const units: GuidedStep = {
    key: "units",
    title: "Your rooms or apartments",
    status: unitsDone ? "DONE" : "TODO",
    optional: false,
    summary: unitsDone ? `${f.units} ${f.units === 1 ? "room or apartment" : "rooms and apartments"} added.` : "Add the rooms or apartments you rent out. You can add several at once.",
    action: { kind: "link", label: unitsDone ? "Manage rooms" : "Add rooms or apartments", path: "/dashboard/accommodation/units" },
    blockers: [],
  };

  // 4 — prices. Residential rent is not a rate plan, so it never asks for one here.
  const priceable = f.readiness.filter((m) => m.model !== "RESIDENTIAL_RENTAL");
  const missingPrice = priceable.filter((m) => m.blockers.some((b) => b.code === "NO_PRICE"));
  const pricingDone = priceable.length === 0 ? f.readiness.length > 0 : missingPrice.length === 0;
  const hotelMissing = missingPrice.some((m) => m.model === "HOTEL_LODGE");
  const pricing: GuidedStep = {
    key: "pricing",
    title: "Your prices",
    status: pricingDone ? "DONE" : "TODO",
    optional: false,
    summary:
      priceable.length === 0 && f.readiness.length > 0
        ? "Rent for residential units is set up with tenancies, which are coming in a later update."
        : pricingDone
          ? "Prices are set for every model you run."
          : f.readiness.length === 0
            ? "Choose your accommodation type first, then set your prices."
            : `Set a price for ${list(missingPrice.map((m) => m.label))}.`,
    action: pricingDone
      ? { kind: "link", label: "Review prices", path: "/dashboard/accommodation/rates" }
      : hotelMissing
        ? { kind: "link", label: "Set room prices", path: "/dashboard/accommodation/unit-types" }
        : { kind: "link", label: "Set prices", path: "/dashboard/accommodation/rates" },
    blockers: [],
  };

  // 5 — team (optional: bookings do not depend on it).
  const teamDone = f.staff > 0;
  const team: GuidedStep = {
    key: "team",
    title: "Your team",
    status: teamDone ? "DONE" : "TODO",
    optional: true,
    summary: teamDone ? `${f.staff} ${f.staff === 1 ? "person" : "people"} on your team.` : "Optional: add the people who will work here and choose what each may do.",
    action: { kind: "link", label: teamDone ? "Manage team" : "Add your team", path: "/dashboard/owner/staff" },
    blockers: [],
  };

  // 6 — open for bookings: only what the server reports as READY counts. Unfinished models never do.
  const ready = f.readiness.filter((m) => m.stage === "READY");
  const blockers: string[] = [];
  for (const m of f.readiness) {
    if (m.stage === "READY") continue;
    for (const b of m.blockers) blockers.push(`${m.label}: ${b.text}`);
  }
  const onlyComingSoon = f.readiness.length > 0 && ready.length === 0 && f.readiness.every((m) => m.blockers.every((b) => b.code === "OPERATIONS_PENDING"));
  const open: GuidedStep = {
    key: "open",
    title: "Open for bookings",
    status: ready.length > 0 ? "DONE" : "TODO",
    optional: false,
    summary:
      ready.length > 0
        ? `${list(ready.map((m) => m.label))} can take bookings now.`
        : f.readiness.length === 0
          ? "Choose your accommodation type to see what is needed."
          : onlyComingSoon
            ? "Your setup is complete, but taking bookings for the model you chose is coming in a later update."
            : "Finish the steps above and this will turn on by itself.",
    action: ready.length > 0 ? { kind: "link", label: "Go to today's workspace", path: "/dashboard/manage" } : null,
    blockers: ready.length > 0 ? [] : blockers,
  };

  const steps = [models, property, units, pricing, team, open];
  const doneCount = steps.filter((s) => s.status === "DONE").length;
  const nextStep = steps.find((s) => s.status === "TODO" && !s.optional) ?? steps.find((s) => s.status === "TODO") ?? null;
  return {
    steps,
    total: steps.length,
    doneCount,
    nextStepKey: nextStep?.key ?? null,
    complete: steps.filter((s) => !s.optional).every((s) => s.status === "DONE"),
  };
}

export async function getGuidedSetup(tenantId: string, propertyId: string): Promise<GuidedSetup & { propertyId: string; propertyName: string }> {
  return withTenant(tenantId, async (tx) => {
    const property = await tx.property.findFirst({ where: { id: propertyId }, select: { id: true, name: true, address: true, phone: true } });
    if (!property) throw new Error("Property not found");
    const [effective, readiness, units, staff] = await Promise.all([
      resolveEffectiveModels(tx, propertyId),
      computeModelReadiness(tx, propertyId),
      tx.room.count({ where: { propertyId } }),
      tx.staff.count({ where: { primaryPropertyId: propertyId, employmentStatus: { not: "TERMINATED" } } }),
    ]);
    const guided = deriveGuidedSetup({
      property: { name: property.name, address: property.address, phone: property.phone },
      modelsSource: effective.source as GuidedSetupFacts["modelsSource"],
      readiness: readiness.models,
      units,
      staff,
    });
    return { ...guided, propertyId: property.id, propertyName: property.name };
  });
}

// Kept so a model's plain-language name is available to callers that only hold the enum.
export const modelLabel = (model: AccommodationOperatingModel) => MODEL_CATALOG[model].label;
