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

// One codebase, three subdomains: the bare/apex host (hotel.com) is the
// public booking site by default (it's the real root route, "/"), while
// admin.hotel.com and frontdesk.hotel.com are the same build, restricted to
// their own zone's paths — not just redirected from "/". Locally, any
// "admin.localhost" / "frontdesk.localhost" host works out of the box, no
// hosts-file edits needed.
//
// This is deliberately a real allowlist, not just a root-path redirect:
// the first version of this only rewrote the bare "/", which meant typing
// (or pasting, or autocompleting from history) "frontdesk.localhost/admin"
// directly served the full admin console — nothing was actually stopping
// a disallowed path on a given host, only steering people away from "/".
function resolveZoneRedirect(request: Request): string | null {
  const url = new URL(request.url);
  const pathname = url.pathname;
  if (looksLikeAsset(pathname)) return null;

  // Only real top-level page loads should be redirected — Vite's dev
  // client, HMR websocket, and module fetches never set this header.
  const fetchMode = request.headers.get("sec-fetch-mode");
  if (fetchMode && fetchMode !== "navigate") return null;

  const hostname = (request.headers.get("host") ?? "").split(":")[0];

  if (hostname.startsWith("admin.")) {
    const allowed =
      pathname === "/admin" ||
      pathname.startsWith("/admin/") ||
      pathname === "/owner" ||
      pathname.startsWith("/owner/") ||
      pathname === "/login";
    return allowed ? null : "/admin";
  }

  if (hostname.startsWith("frontdesk.")) {
    const allowed = pathname === "/frontdesk" || pathname === "/login";
    return allowed ? null : "/frontdesk";
  }

  // A completely separate identity/session from admin/frontdesk (its own
  // cookie, its own backend table) — but the same "real allowlist, not a
  // root-redirect" reasoning applies: without this, typing
  // "super.hotel.com/admin" would render the full staff console on the
  // platform-operator subdomain.
  if (hostname.startsWith("super.")) {
    const allowed = pathname === "/super" || pathname.startsWith("/super/") || pathname === "/super-login";
    return allowed ? null : "/super";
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
    hostname.startsWith("admin.") || hostname.startsWith("frontdesk.") || hostname.startsWith("super.");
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
        const url = new URL(request.url);
        url.pathname = zoneRedirect;
        return Response.redirect(url.toString(), 302);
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
