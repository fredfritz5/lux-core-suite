import { prisma } from "../../shared/db/prisma.js";

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Derives a URL-safe slug from the property name ("Baraka Suites" ->
// "baraka-suites") and appends "-2", "-3", etc. only if that slug is
// already taken — this is what the public site's subdomain is built from,
// so it has to be unique across every tenant on the platform.
export async function generateUniqueSlug(name: string): Promise<string> {
  const base = slugify(name) || "property";
  let candidate = base;
  let suffix = 2;

  while (await prisma.tenant.findUnique({ where: { slug: candidate } })) {
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }

  return candidate;
}
