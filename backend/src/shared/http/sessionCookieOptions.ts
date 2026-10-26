import { env } from "../../config/env.js";

// Three real deployment shapes need three different cookie strategies:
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
// - Local development, where siteDomain defaults to "localhost": browsers
//   enforce the Public Suffix List for the cookie Domain attribute and
//   silently *refuse to store* any cookie whose Domain is a bare public
//   suffix like ".localhost" — curl has no such rule, so this failure mode
//   is invisible to curl-based testing but breaks every authenticated
//   request from a real browser (the login call itself still returns 200,
//   the session cookie just never gets saved, so everything after it 401s).
//   Frontend and backend are both plain "localhost" here anyway (just
//   different ports, which cookies ignore), so omitting Domain entirely
//   gives the same effective behavior as scoping to the shared host.
export function sessionCookieOptions() {
  if (env.crossSiteCookies) {
    return {
      httpOnly: true,
      secure: true,
      sameSite: "none" as const,
    };
  }
  if (env.siteDomain === "localhost") {
    return {
      httpOnly: true,
      secure: false,
      sameSite: "lax" as const,
    };
  }
  // Host-only mode (staging): no Domain attribute, so the browser returns the cookie ONLY to the exact host
  // that set it. It is then never sent to a parent domain or a sibling host, whatever the production cookie
  // domain happens to be. Production leaves SESSION_COOKIE_HOST_ONLY unset and keeps the shared-domain cookie.
  if (env.sessionCookieHostOnly) {
    return {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax" as const,
    };
  }
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    domain: `.${env.siteDomain}`,
  };
}
