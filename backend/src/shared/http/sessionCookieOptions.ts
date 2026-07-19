import { env } from "../../config/env.js";

// Two real deployment shapes need two different cookie strategies:
//
// - One deployment on real subdomains of one platform domain (the
//   long-term target, once a domain exists): a leading dot on Domain scopes
//   the cookie to the whole site *and every subdomain*, so one login works
//   across the bare domain, frontdesk.{domain}, and super.{domain}.
//   SameSite=Lax is enough here since the browser still treats these as
//   related first-party contexts.
// - Three separate deployments with no shared domain at all (e.g. three
//   independent Vercel projects sharing one Render backend — see
//   VITE_FORCE_ZONE / ADDITIONAL_ALLOWED_ORIGINS): genuinely cross-site, not
//   just cross-subdomain. Modern browsers refuse to send a Lax cookie on a
//   cross-site fetch/XHR at all, so this needs SameSite=None (which itself
//   requires Secure) and no Domain override — it defaults to the backend's
//   own exact host, which is correct since there's no shared apex domain to
//   scope to.
export function sessionCookieOptions() {
  if (env.crossSiteCookies) {
    return {
      httpOnly: true,
      secure: true,
      sameSite: "none" as const,
    };
  }
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    domain: `.${env.siteDomain}`,
  };
}
