// Derives the other two sites' URLs from wherever the admin console is
// currently being viewed from — works for both admin.localhost:8080 (dev)
// and a real admin.hotel.com (prod) without any hardcoded domain. Returns
// null during SSR (no window yet) and the caller decides how to handle that.
function rootDomain(): string | null {
  if (typeof window === "undefined") return null;
  return window.location.hostname.replace(/^(admin|frontdesk)\./, "");
}

function siteUrl(subdomain: string | null): string | null {
  const root = rootDomain();
  if (root === null) return null;
  const { protocol, port } = window.location;
  const host = subdomain ? `${subdomain}.${root}` : root;
  return `${protocol}//${host}${port ? `:${port}` : ""}`;
}

export const getPublicSiteUrl = () => siteUrl(null);
export const getFrontDeskUrl = () => siteUrl("frontdesk");
export const getAdminUrl = () => siteUrl("admin");

// A specific tenant's own public site, e.g. baraka-suites.localhost:8080 —
// this is what every tenant gets automatically at signup, before they ever
// set up a custom domain.
export const getTenantSiteUrl = (slug: string) => siteUrl(slug);
