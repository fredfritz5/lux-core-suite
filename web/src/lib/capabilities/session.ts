import { emptySnapshot, snapshotFromCatalog, type CapabilitySnapshot, type PermissionCatalogResponse } from "./model";

// WP-8A2 — the session rules of the capability layer, kept pure so they
// can be unit-tested without React (hooks/use-capabilities.ts and
// router.tsx are thin wrappers around these).

// Capabilities are cached PER USER: a different account on the same
// browser never reads the previous account's entry (and login/logout also
// clear the whole cache — hooks/use-auth.ts).
// WP-8C — also per BRANCH: the effective capabilities of a login with role
// assignments differ by branch, so switching branch must not reuse another
// branch's entry. With no branch the key is exactly the pre-WP-8C one.
export function capabilityQueryKey(userId: string | undefined, propertyId?: string): readonly unknown[] {
  return propertyId ? ["capabilities", userId ?? "anonymous", propertyId] : ["capabilities", userId ?? "anonymous"];
}

export interface CapabilityQueryState {
  authLoading: boolean;
  authErrorStatus: number | null; // null = no error
  userId: string | undefined;
  authRole: string | undefined;
  catalogErrorStatus: number | null | undefined; // undefined = no error; null = non-HTTP error
  catalogData: PermissionCatalogResponse | undefined;
}

export function deriveSnapshot(state: CapabilityQueryState): CapabilitySnapshot {
  if (state.authErrorStatus === 401) return emptySnapshot("unauthenticated");
  if (state.authErrorStatus !== null) return emptySnapshot("error");
  if (state.authLoading || !state.userId) return emptySnapshot("loading");
  if (state.catalogErrorStatus !== undefined) return emptySnapshot(state.catalogErrorStatus === 401 ? "unauthenticated" : "error");
  if (!state.catalogData) return emptySnapshot("loading");
  // Never apply a catalog describing a different role than the account
  // the auth query reports: fail closed.
  if (state.catalogData.me.role !== state.authRole) return emptySnapshot("error");
  return snapshotFromCatalog(state.catalogData);
}

// Session expiry while a page is open: any API 401 (other than the
// /auth/me check itself, which would loop) means "re-check the session".
export function shouldRecheckSession(errorStatus: number | undefined, queryKey?: readonly unknown[]): boolean {
  if (errorStatus !== 401) return false;
  if (queryKey && queryKey[0] === "auth") return false;
  return true;
}
