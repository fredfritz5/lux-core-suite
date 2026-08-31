// The management console now lives on the bare platform domain itself (not
// a subdomain), so the only other zone worth deriving a URL for from here
// is Front Desk. A tenant's own guest site is never derived from the
// current hostname — it's whatever real domain is on their Tenant.domain
// record, fetched from the API, not guessed from window.location.
function rootDomain(): string | null {
  if (typeof window === "undefined") return null;
  return window.location.hostname.replace(/^frontdesk\./, "");
}

export function getFrontDeskUrl(): string | null {
  const root = rootDomain();
  if (root === null) return null;
  const { protocol, port } = window.location;
  return `${protocol}//frontdesk.${root}${port ? `:${port}` : ""}`;
}
