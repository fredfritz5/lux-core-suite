import type { Request, Response, NextFunction } from "express";
import { prisma } from "../db/prisma.js";

declare global {
  namespace Express {
    interface Request {
      publicTenantId?: string;
    }
  }
}

// Every tenant gets a working public site the instant they sign up, at
// {slug}.{platform domain} — no env var, no per-tenant deployment, no
// developer step. The frontend for every hotel is the exact same build;
// this is what tells the backend which hotel's data to serve on any given
// request. The frontend and backend are different origins (the browser is
// on e.g. baraka-suites.localhost:8080, the API is on localhost:4001), so
// the backend can't get this from its own Host header — it reads the
// browser's own Origin/Referer instead, which does carry the real page
// origin on a cross-origin request.
//
// Shared by every unauthenticated, tenant-scoped router — the public
// booking API and the guest portal's own auth both need the exact same
// "which hotel is this" resolution, so it lives here once rather than
// duplicated per router.
export async function resolvePublicTenant(req: Request) {
  // Dev/testing convenience only: lets a developer target a specific
  // tenant without owning a real distinct domain locally. Harmless even in
  // production — it can only select a tenant's already-public booking
  // data, never bypass any authorization that isn't already public.
  const explicit = req.header("x-tenant-id");
  if (explicit) return prisma.tenant.findUnique({ where: { id: explicit } });

  // The real "share this link" mechanism, not a dev convenience: every
  // tenant gets a working guest-site preview link the moment they sign up
  // (`{platform domain}/?preview={slug}`), even with no custom domain
  // connected — since our own frontend host can't do per-tenant subdomains
  // on a shared Vercel domain. The frontend stores the slug from that query
  // param and resends it as this header on every /public/* call for the
  // rest of the browsing session. Same trust level as the domain/slug-
  // subdomain match below: only ever selects a tenant's already-public data.
  const previewSlug = req.header("x-tenant-slug");
  if (previewSlug) return prisma.tenant.findUnique({ where: { slug: previewSlug } });

  const originHeader = req.header("origin") ?? req.header("referer");
  if (!originHeader) return null;

  let hostname: string;
  try {
    hostname = new URL(originHeader).hostname;
  } catch {
    return null;
  }

  const byDomain = await prisma.tenant.findUnique({ where: { domain: hostname } });
  if (byDomain) return byDomain;

  const slug = hostname.split(".")[0];
  return prisma.tenant.findUnique({ where: { slug } });
}

export async function publicTenantMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const tenant = await resolvePublicTenant(req);
  if (!tenant) {
    res.status(404).json({ error: "This site isn't connected to a property yet" });
    return;
  }
  // A suspended tenant's guests can't book, pay, or log in either —
  // suspension means the account isn't operational, not just "staff can't
  // log in."
  if (tenant.suspendedAt) {
    res.status(403).json({ error: "This property is temporarily unavailable." });
    return;
  }
  req.publicTenantId = tenant.id;
  next();
}
