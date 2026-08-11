import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db/prisma.js";
import { generateUniqueSlug } from "./slug.js";
import type { TenantPlan } from "@prisma/client";

export interface CreateTenantWithOwnerInput {
  name: string;
  ownerEmail: string;
  ownerName?: string;
  // Already-hashed if the caller already has one (the verified registration
  // flow hashes it once, at request time, before the code is even sent —
  // never re-hash a password that's already a hash).
  ownerPasswordHash: string;
  plan?: TenantPlan;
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
      plan: input.plan ?? "STARTER",
      users: {
        create: {
          email: input.ownerEmail,
          name: input.ownerName,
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
