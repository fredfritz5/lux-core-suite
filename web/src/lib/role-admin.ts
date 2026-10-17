// P1-A — pure helpers for the Owner's custom-role administration (kept
// free of React so they can be unit-tested). The server is the authority:
// POST /roles validates the key (^[A-Z0-9_]+$) and rejects duplicates.
export function roleKeyFromName(name: string): string {
  const base = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return base || "CUSTOM_ROLE";
}
