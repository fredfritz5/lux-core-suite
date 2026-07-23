import { withTenant } from "../../shared/db/tenantContext.js";

export class CmsEntryNotFoundError extends Error {
  constructor() {
    super("Entry not found");
  }
}

// --- Hero ---

export async function getHero(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.heroContent.findUnique({ where: { tenantId } }));
}

export async function upsertHero(
  tenantId: string,
  input: { headline?: string; subheadline?: string; videoUrl?: string },
) {
  return withTenant(tenantId, (tx) =>
    tx.heroContent.upsert({
      where: { tenantId },
      create: { tenantId, ...input },
      update: input,
    }),
  );
}

// --- Policies ---

export async function listPolicies(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.policyEntry.findMany({ where: { tenantId }, orderBy: { sortOrder: "asc" } }));
}

export async function createPolicy(tenantId: string, input: { title: string; body: string; sortOrder?: number }) {
  return withTenant(tenantId, (tx) => tx.policyEntry.create({ data: { tenantId, ...input } }));
}

export async function updatePolicy(
  tenantId: string,
  id: string,
  input: { title?: string; body?: string; sortOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.policyEntry.findUnique({ where: { id } });
    if (!existing || existing.tenantId !== tenantId) throw new CmsEntryNotFoundError();
    return tx.policyEntry.update({ where: { id }, data: input });
  });
}

export async function deletePolicy(tenantId: string, id: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.policyEntry.findUnique({ where: { id } });
    if (!existing || existing.tenantId !== tenantId) throw new CmsEntryNotFoundError();
    await tx.policyEntry.delete({ where: { id } });
  });
}

// --- FAQ ---

export async function listFaqs(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.faqEntry.findMany({ where: { tenantId }, orderBy: { sortOrder: "asc" } }));
}

export async function createFaq(tenantId: string, input: { question: string; answer: string; sortOrder?: number }) {
  return withTenant(tenantId, (tx) => tx.faqEntry.create({ data: { tenantId, ...input } }));
}

export async function updateFaq(
  tenantId: string,
  id: string,
  input: { question?: string; answer?: string; sortOrder?: number },
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.faqEntry.findUnique({ where: { id } });
    if (!existing || existing.tenantId !== tenantId) throw new CmsEntryNotFoundError();
    return tx.faqEntry.update({ where: { id }, data: input });
  });
}

export async function deleteFaq(tenantId: string, id: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.faqEntry.findUnique({ where: { id } });
    if (!existing || existing.tenantId !== tenantId) throw new CmsEntryNotFoundError();
    await tx.faqEntry.delete({ where: { id } });
  });
}

// --- Footer ---

export async function getFooter(tenantId: string) {
  return withTenant(tenantId, (tx) => tx.footerContent.findUnique({ where: { tenantId } }));
}

export async function upsertFooter(
  tenantId: string,
  input: { tagline?: string; contactEmail?: string; contactPhone?: string },
) {
  return withTenant(tenantId, (tx) =>
    tx.footerContent.upsert({
      where: { tenantId },
      create: { tenantId, ...input },
      update: input,
    }),
  );
}
