// Exported so callers can build URLs the API serves but doesn't return data
// for directly — e.g. the public .ics calendar export link shown for
// copying into an OTA's "connect your calendar" field.
export const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4001";

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseErrorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body.error === "string") return body.error;
    if (body.error?.formErrors || body.error?.fieldErrors) {
      // zod's .flatten() shape
      const fieldMessages = Object.values(body.error.fieldErrors ?? {}).flat();
      return [...(body.error.formErrors ?? []), ...fieldMessages].join(", ") || res.statusText;
    }
    return res.statusText;
  } catch {
    return res.statusText;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    // Sends the httpOnly session cookie set by /auth/login on every request —
    // without this, every protected route would 401 even when logged in.
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });

  if (!res.ok) {
    throw new ApiError(res.status, await parseErrorMessage(res));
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
    throw new ApiError(res.status, await parseErrorMessage(res));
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
