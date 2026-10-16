import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Request } from "express";

// WP-8B (accountability) — a request-scoped context carrying WHO is acting
// and a correlation id, established by the authentication middleware itself
// (requireAuth for staff, requireGuestAuth for guests) and read by the audit
// writer. It exists so every service that records an audit event inside its
// own transaction knows the authenticated actor without each of the ~20
// call sites having to thread an actor parameter through layers of
// services that never needed one before (e.g. the nine Business Units'
// cash-payment paths, which all end in paymentService.recordGenericPayment).
//
// Trust boundary: the store is only ever populated from an identity that the
// middleware has already verified (signed JWT + live Session row for staff;
// signed JWT + live guest credential for guests). Nothing in the request body
// or headers can set an actor. A code path with no store (event subscribers,
// pollers, scripts, tests calling services directly) has no human actor, and
// the audit writer records it as SYSTEM — never as a fabricated staff member.

export interface RequestStaffActor {
  userId: string;
  tenantId: string;
  role: string;
  sessionId?: string;
}

export interface RequestGuestActor {
  guestId: string;
  tenantId: string;
}

export interface RequestContextStore {
  requestId: string;
  staff?: RequestStaffActor;
  guest?: RequestGuestActor;
}

const storage = new AsyncLocalStorage<RequestContextStore>();

export function getRequestContext(): RequestContextStore | undefined {
  return storage.getStore();
}

export function runWithRequestContext<T>(store: RequestContextStore, fn: () => T): T {
  return storage.run(store, fn);
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

// A caller-supplied X-Request-Id is accepted only in a conservative shape
// (it ends up in audit rows and logs; it must never carry free text). Anything
// else gets a fresh server-generated UUID. It is a correlation aid, not an
// authenticated value — nothing authorizes on it.
const REQUEST_ID_SHAPE = /^[A-Za-z0-9._:-]{8,128}$/;

export function resolveRequestId(req: Request): string {
  if (req.requestId) return req.requestId;
  const header = req.headers["x-request-id"];
  const candidate = typeof header === "string" ? header.trim() : undefined;
  req.requestId = candidate && REQUEST_ID_SHAPE.test(candidate) ? candidate : randomUUID();
  return req.requestId;
}
