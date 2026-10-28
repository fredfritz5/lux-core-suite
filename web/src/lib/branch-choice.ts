// WP-8C — which branch a RESTRICTED login (not a portfolio-scope Owner) opens
// after signing in. Before WP-8C such a login had exactly one branch; with
// role assignments it can have several. The server lists the login's primary
// branch first, so the default is the first entry; a previously stored choice
// is honoured only if it is still one of the branches the server lists.
// Choosing a branch here is navigation only — every request is re-authorized.
export function chooseRestrictedBranch(properties: readonly { id: string }[], storedId: string | null | undefined): string | null {
  if (properties.length === 0) return null;
  if (storedId && properties.some((p) => p.id === storedId)) return storedId;
  return properties[0].id;
}
