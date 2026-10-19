// Exported so callers can build URLs the API serves but doesn't return data
// for directly — e.g. the public .ics calendar export link shown for
// copying into an OTA's "connect your calendar" field.
// In local development, `localhost` and `127.0.0.1` reach the same machine
// but browsers treat them as different cookie sites. If the page is opened
// through one while VITE_API_URL names the other, login can return 200 yet
// subsequent credentialed requests omit the httpOnly session cookie and the
// UI appears to log the user out. Keep the configured API port, but use the
// page's own loopback hostname. Production hosts are returned unchanged.
function resolveApiUrl(): string {
  const configured = import.meta.env.VITE_API_URL ?? "http://localhost:4001";
  if (typeof window === "undefined") return configured;

  try {
    const apiUrl = new URL(configured);
    const loopbackNames = new Set(["localhost", "127.0.0.1", "::1"]);
    if (loopbackNames.has(apiUrl.hostname) && loopbackNames.has(window.location.hostname)) {
      apiUrl.hostname = window.location.hostname;
      return apiUrl.origin;
    }
  } catch {
    // Preserve the configured value so fetch reports the configuration
    // problem through the application's normal API error path.
  }

  return configured;
}

export const API_URL = resolveApiUrl();

const PREVIEW_SLUG_KEY = "hc_preview_tenant_slug";

// Same key use-property-context.tsx's PropertyProvider persists the
// current selection under — read directly here (not via React context,
// since this module has no component tree) so every request, not just
// list routes that remember to pass ?propertyId=, carries the currently
// selected property. This is what makes object-level routes (GET/PATCH/
// DELETE by :id, which never had a propertyId param at all before Phase
// D1) property-aware without editing every individual mutate() call site.
// The ALL_PROPERTIES sentinel ("ALL") deliberately sends no header — an
// Owner who has chosen "All properties" is not currently operating
// against one specific property, so there is nothing to attach.
const SELECTED_PROPERTY_KEY = "hc_selected_property_id";
const ALL_PROPERTIES_SENTINEL = "ALL";

function getCurrentPropertyId(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const stored = window.localStorage.getItem(SELECTED_PROPERTY_KEY);
  if (!stored || stored === ALL_PROPERTIES_SENTINEL) return undefined;
  return stored;
}

// The canonical way a guest reaches a specific tenant's site is the path
// itself — /{tenantSlug}/guest/... — set via $tenantSlug.guest.tsx's
// beforeLoad calling setPreviewTenantSlug() below. Stored in sessionStorage
// (not just a module variable) so it survives from page to page as a guest
// clicks around Rooms/Facilities/etc. within the same tab, and so it's still
// attached if they go on to the (not tenant-scoped-by-path) self-service
// /account pages afterward. A bare ?preview={tenantSlug} query param is kept
// as a secondary fallback (e.g. a raw API call made before any $tenantSlug
// route has run its beforeLoad) — checked once, synchronously, the moment
// this module first evaluates in the browser, before any page's queries fire.
if (typeof window !== "undefined") {
  const preview = new URLSearchParams(window.location.search).get("preview");
  if (preview) {
    window.sessionStorage.setItem(PREVIEW_SLUG_KEY, preview);
  }
}

export function setPreviewTenantSlug(slug: string) {
  if (typeof window === "undefined") return;
  window.sessionStorage.setItem(PREVIEW_SLUG_KEY, slug);
}

export function getPreviewTenantSlug(): string | null {
  if (typeof window === "undefined") return null;
  return window.sessionStorage.getItem(PREVIEW_SLUG_KEY);
}

// `code` and `details` (P2 UI-0, additive): the parsed error body is kept
// so a page can show what the server actually said beyond one sentence —
// e.g. a 409 MODEL_HAS_FUTURE_COMMITMENTS carries the list of commitments
// that block the change. Existing callers that only read `status` and
// `message` behave exactly as before.
export class ApiError extends Error {
  status: number;
  // The body's machine-readable `code`, when the server sent one.
  code?: string;
  // The whole parsed JSON body (undefined when the body was not JSON).
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
    const code = details && typeof details === "object" ? (details as { code?: unknown }).code : undefined;
    if (typeof code === "string") this.code = code;
  }
}

// The human-readable message for an error body — unchanged rules:
// `error` as a string wins; zod's .flatten() shape is joined; anything
// else falls back to the HTTP status text.
function messageFromBody(body: unknown, statusText: string): string {
  if (!body || typeof body !== "object") return statusText;
  const error = (body as { error?: unknown }).error;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && ("formErrors" in error || "fieldErrors" in error)) {
    const flat = error as { formErrors?: string[]; fieldErrors?: Record<string, string[]> };
    const fieldMessages = Object.values(flat.fieldErrors ?? {}).flat();
    return [...(flat.formErrors ?? []), ...fieldMessages].join(", ") || statusText;
  }
  return statusText;
}

// Pure, so the parsing rules are unit-tested (tests/accommodation/api-error.test.ts).
export function buildApiError(status: number, statusText: string, body: unknown): ApiError {
  return new ApiError(status, messageFromBody(body, statusText), body);
}

async function errorFromResponse(res: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  return buildApiError(res.status, res.statusText, body);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const previewSlug = getPreviewTenantSlug();
  const currentPropertyId = getCurrentPropertyId();
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    // Sends the httpOnly session cookie set by /auth/login on every request —
    // without this, every protected route would 401 even when logged in.
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      // Only meaningful to /public/* routes (see publicTenant.ts) — harmless
      // no-op on authenticated staff/admin routes, which resolve tenant from
      // the session JWT instead.
      ...(previewSlug ? { "x-tenant-slug": previewSlug } : {}),
      // Read server-side by attachPropertyContext (shared/http/
      // propertyContext.ts) — a request-level fallback only, an explicit
      // ?propertyId=/body propertyId a caller passes always wins over this.
      ...(currentPropertyId ? { "x-property-id": currentPropertyId } : {}),
      ...options.headers,
    },
  });

  if (!res.ok) {
    throw await errorFromResponse(res);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

async function requestFormData<T>(path: string, formData: FormData): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    credentials: "include",
    // No Content-Type here — the browser sets multipart/form-data with the
    // right boundary itself. Setting it manually breaks the upload.
    body: formData,
  });

  if (!res.ok) {
    throw await errorFromResponse(res);
  }

  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "POST", body: body !== undefined ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PATCH", body: body !== undefined ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: "PUT", body: body !== undefined ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  upload: <T>(path: string, formData: FormData) => requestFormData<T>(path, formData),
};
