import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db/prisma.js";
import { generateUniqueSlug } from "./slug.js";

// Platform Consolidation audit note: this function currently has no
// callers anywhere in the backend (tenant creation actually happens via
// direct prisma.tenant.create calls in tenantRoutes.ts/superAdminRoutes.ts) —
// it referenced a TenantPlan type and a User.name field that don't exist
// in the schema (no Subscription/plan concept exists yet; User is a bare
// login row with no name field), which is why it failed `tsc --noEmit`.
// Left dead but type-correct rather than deleted, since a real
// Subscription phase will likely want a single "create tenant + owner +
// first property" helper like this one.
export interface CreateTenantWithOwnerInput {
  name: string;
  ownerEmail: string;
  // Already-hashed if the caller already has one (the verified registration
  // flow hashes it once, at request time, before the code is even sent —
  // never re-hash a password that's already a hash).
  ownerPasswordHash: string;
}

// The one real place a tenant, its owner, and its first property get
// created — both the direct POST /tenants endpoint (used for internal/test
// tenant creation) and the verified Razzo Africa registration flow call
// this, so the "what does signing up actually create" answer only ever
// lives in one place.
export async function createTenantWithOwner(input: CreateTenantWithOwnerInput) {
  const slug = await generateUniqueSlug(input.name);

  return prisma.tenant.create({
    data: {
      name: input.name,
      slug,
      users: {
        create: {
          email: input.ownerEmail,
          passwordHash: input.ownerPasswordHash,
          role: "OWNER",
        },
      },
      // A brand-new owner would otherwise land on an empty Properties page
      // with nowhere to even put a room type. Named after the hotel itself
      // so it reads as "your property," not a placeholder to rename later.
      properties: {
        create: {
          name: input.name,
        },
      },
    },
  });
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}
