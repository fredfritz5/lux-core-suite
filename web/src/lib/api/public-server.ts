import { createServerFn } from "@tanstack/react-start";
import { getRequestHost } from "@tanstack/react-start/server";

// Runs on the server no matter where it's called from (SSR on first load,
// or transparently via RPC on client-side navigation) — that's what makes
// it possible to know "which hotel is this" before the page ever paints,
// which a client-only useQuery can't do. getRequestHost() only works here
// because this always executes in a real server request context.
//
// A server-to-server fetch has no browser Origin header to piggyback on
// (that's a browser-only concept), so the resolved host is passed through
// as one manually instead — the backend's tenant resolution already reads
// Origin, so this reuses that exact same lookup rather than adding a
// second mechanism.
export const getPublicSiteName = createServerFn({ method: "GET" }).handler(async () => {
  const host = getRequestHost();
  const apiUrl = import.meta.env.VITE_API_URL ?? "http://localhost:4001";

  // A forced-zone deployment (see server.ts) never has a guest site to
  // show — there's no tenant's domain it could be, it's always our own
  // admin/frontdesk/super zone at some unrelated *.vercel.app address.
  if (import.meta.env.VITE_FORCE_ZONE) {
    return { propertyName: null as string | null, isPlatformDomain: true };
  }

  // The bare platform domain (e.g. razzorisiti.co.ke, "localhost" in dev) is
  // never a tenant's own domain — it's where the marketing homepage lives
  // instead of a guest booking site. Every tenant's real guest site is
  // required to be on its own separate domain, so this is a plain equality
  // check, not a pattern match.
  const platformDomain = import.meta.env.VITE_SITE_DOMAIN ?? "localhost";
  const hostname = host.split(":")[0];
  if (hostname === platformDomain) {
    return { propertyName: null as string | null, isPlatformDomain: true };
  }

  try {
    const res = await fetch(`${apiUrl}/public/properties`, {
      headers: { Origin: `http://${host}` },
    });
    if (!res.ok) return { propertyName: null as string | null, isPlatformDomain: false };
    const properties = (await res.json()) as { name: string }[];
    return { propertyName: properties[0]?.name ?? null, isPlatformDomain: false };
  } catch {
    return { propertyName: null as string | null, isPlatformDomain: false };
  }
});
