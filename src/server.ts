import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Dev-server/build asset requests (JS modules, CSS, images, Vite's own
// internal paths) must never be redirected — only actual page navigations.
// A file extension in the last path segment, or a known internal prefix,
// marks something as "not a page."
function looksLikeAsset(pathname: string): boolean {
  return (
    /\.[a-zA-Z0-9]+$/.test(pathname) ||
    pathname.startsWith("/@") ||
    pathname.startsWith("/src/") ||
    pathname.startsWith("/node_modules/") ||
    pathname.startsWith("/assets/")
  );
}

// The platform's own bare domain (e.g. razzorisiti.co.ke, or "localhost" in
// dev) — this is what an owner logs into and manages their business from.
// Every tenant's actual guest site lives on ITS OWN separate domain
// (required at signup, never a subdomain of this one), so there's no
// collision between "our domain" and "a tenant's domain" to worry about.
const PLATFORM_DOMAIN = import.meta.env.VITE_SITE_DOMAIN ?? "localhost";

// Set only when this deployment is one of three separate Vercel projects
// (one per zone) sharing a single backend, rather than one deployment
// serving all zones off subdomains of one real domain — the situation
// before a platform domain exists to hand out subdomains from. Each such
// deployment has its own unrelated *.vercel.app hostname, so it can't be
// told apart by Host header the way admin.{domain}/frontdesk.{domain}/
// super.{domain} are — it has to be told directly which zone it is.
const FORCE_ZONE = import.meta.env.VITE_FORCE_ZONE as "admin" | "frontdesk" | "super" | undefined;

// Four zones on one codebase:
//  - the bare platform domain: marketing home, login/signup, and the
//    tenant's own management console (/admin, /owner) — no restrictive
//    allowlist needed here, since every admin/owner page already gates
//    itself with its own auth check (useRequireAuth) regardless of host;
//    there's no "wrong thing to leak" the way there was on a dedicated
//    admin subdomain.
//  - frontdesk.{domain}: a lean, separate staff view — still needs a real
//    allowlist, since visiting any other path here should never render the
//    full admin console.
//  - super.{domain}: platform-operator oversight — its own identity
//    entirely, same real-allowlist reasoning as frontdesk.
//  - anything else (any hostname that isn't the platform domain or one of
//    its two staff subdomains) is assumed to be a tenant's own connected
//    domain — the public, unauthenticated guest booking site. No allowlist
//    needed; that's already the least-privileged zone.
function resolveZoneRedirect(request: Request): string | null {
  const url = new URL(request.url);
  const pathname = url.pathname;
  if (looksLikeAsset(pathname)) return null;

  // Only real top-level page loads should be redirected — Vite's dev
  // client, HMR websocket, and module fetches never set this header.
  const fetchMode = request.headers.get("sec-fetch-mode");
  if (fetchMode && fetchMode !== "navigate") return null;

  // A forced-zone deployment always behaves as that zone, full stop — the
  // Host header is irrelevant to it (it's some unrelated *.vercel.app
  // address, not a subdomain of PLATFORM_DOMAIN), so this branch replaces
  // the hostname checks below entirely rather than adding to them.
  if (FORCE_ZONE === "frontdesk") {
    const allowed = pathname === "/frontdesk" || pathname === "/login";
    if (allowed) return null;
    url.pathname = "/frontdesk";
    return url.toString();
  }
  if (FORCE_ZONE === "super") {
    const allowed = pathname === "/super" || pathname.startsWith("/super/") || pathname === "/super-login";
    if (allowed) return null;
    url.pathname = "/super";
    return url.toString();
  }
  if (FORCE_ZONE === "admin") {
    return null;
  }

  const hostname = (request.headers.get("host") ?? "").split(":")[0];

  // Compatibility redirect: admin.{domain} was the management console's
  // home for this entire project until now — forward it to the bare
  // domain (same path) rather than silently breaking every bookmark and
  // saved login from before this change.
  if (hostname === `admin.${PLATFORM_DOMAIN}`) {
    url.hostname = PLATFORM_DOMAIN;
    return url.toString();
  }

  if (hostname === PLATFORM_DOMAIN) {
    return null;
  }

  if (hostname.startsWith("frontdesk.")) {
    const allowed = pathname === "/frontdesk" || pathname === "/login";
    if (allowed) return null;
    url.pathname = "/frontdesk";
    return url.toString();
  }

  if (hostname.startsWith("super.")) {
    const allowed = pathname === "/super" || pathname.startsWith("/super/") || pathname === "/super-login";
    if (allowed) return null;
    url.pathname = "/super";
    return url.toString();
  }

  return null;
}

// The public site is now meant to be iframed (the "Book Direct" widget), so
// this had to stop being "unset everywhere" and become a real per-zone
// choice: admin/frontdesk are staff-authenticated and have no legitimate
// reason to ever be framed by anyone — allowing it would be a real
// clickjacking hole — while the public zone must stay embeddable from any
// hotel's own domain, which is exactly what a hotel's own site is.
function applyFrameSecurity(request: Request, response: Response): Response {
  const hostname = (request.headers.get("host") ?? "").split(":")[0];
  const isStaffZone =
    FORCE_ZONE !== undefined ||
    hostname === PLATFORM_DOMAIN ||
    hostname.startsWith("frontdesk.") ||
    hostname.startsWith("super.");
  if (!isStaffZone) return response;

  const headers = new Headers(response.headers);
  headers.set("X-Frame-Options", "DENY");
  headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const zoneRedirect = resolveZoneRedirect(request);
      if (zoneRedirect) {
        return Response.redirect(zoneRedirect, 302);
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return applyFrameSecurity(request, await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
