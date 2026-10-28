import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";

// WP-1 (session/token revocation) — the testable core of authentication
// and session lifecycle, pulled out of authRoutes.ts/authMiddleware.ts so
// it can be exercised directly (same style as every Phase 1.1 security
// test — real functions, real database, no HTTP server, no mocks) rather
// than only reachable through an Express request. The routes/middleware
// stay thin wrappers around these functions; nothing here is Express-aware.

export const SESSION_MAX_AGE_MS = 8 * 60 * 60 * 1000;

export class InvalidCredentialsError extends Error {}
export class TenantSuspendedError extends Error {}

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: string;
  tenantId: string;
}

export interface LoginResult {
  user: AuthenticatedUser;
  sessionId: string;
  expiresAt: Date;
}

// Users has no RLS policy (a login has to look up an email before any
// tenant context exists at all — see schema.prisma's own comment on
// User), so this reads via the raw client, same as it always did. Every
// write here that follows, though, already knows the tenant (from the
// User row this just found) and goes through withTenant like everything
// else in this codebase.
export async function authenticate(email: string, password: string): Promise<LoginResult> {
  const user = await prisma.user.findUnique({ where: { email }, include: { tenant: true } });
  const valid = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!user || !valid) throw new InvalidCredentialsError();

  // Suspension is a Super Admin action — block the login itself rather
  // than letting staff in and failing later on some other check.
  if (user.tenant.suspendedAt) throw new TenantSuspendedError();

  // WP-1 — the login-time half of closing R3. Revoking sessions on
  // termination (see staffService.updateStaffStatus) only stops
  // *existing* access; without this, a terminated employee who never had
  // an active session (or whose token had already expired) could still
  // log back in with a correct password. Only a linked Staff record's
  // TERMINATED status blocks login — no Staff record (e.g. AI_SERVICE, a
  // service account with no workforce identity, or a legitimate User the
  // repository's own conventions already allow to exist without one) and
  // ON_LEAVE (a real but temporary absence, not a revoked one — see the
  // WP-1 report for why this was deliberately not extended to it) both
  // still succeed. Thrown as the exact same InvalidCredentialsError a
  // wrong password produces — a login failure must not tell an
  // unauthenticated caller that this specific account exists and is
  // terminated.
  const staff = await withTenant(user.tenantId, (tx) =>
    tx.staff.findFirst({ where: { userId: user.id }, select: { employmentStatus: true } }),
  );
  if (staff?.employmentStatus === "TERMINATED") throw new InvalidCredentialsError();

  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_MS);
  const session = await withTenant(user.tenantId, (tx) =>
    tx.session.create({ data: { tenantId: user.tenantId, userId: user.id, expiresAt } }),
  );

  return {
    user: { id: user.id, email: user.email, role: user.role, tenantId: user.tenantId },
    sessionId: session.id,
    expiresAt,
  };
}

// The request-time check requireAuth calls on every protected request.
// Deliberately re-checks Staff employment status here too (not only at
// login and not only at termination-time revocation) as defense in
// depth: if a session somehow survives a termination that failed to
// revoke it, this is the second, independent gate that still closes R3.
export async function validateSession(tenantId: string, sessionId: string, userId: string): Promise<boolean> {
  return (await loadSessionPrincipal(tenantId, sessionId, userId)) !== null;
}

// WP-8C — same checks as validateSession, but also returns the login's
// CURRENT primary role as stored on the User row. requireAuth uses it so a
// role change (or any assignment change) is authoritative on the very next
// request instead of waiting for the JWT's role claim to expire: the token's
// `role` is only a hint, never the authority. The Session/User rows are
// already read here, so this costs no extra query.
export async function loadSessionPrincipal(
  tenantId: string,
  sessionId: string,
  userId: string,
): Promise<{ role: string } | null> {
  const session = await withTenant(tenantId, (tx) =>
    tx.session.findUnique({
      where: { id: sessionId },
      include: { user: { include: { staff: { select: { employmentStatus: true } } } } },
    }),
  );
  if (!session) return null;
  if (session.userId !== userId) return null;
  if (session.revokedAt !== null) return null;
  if (session.expiresAt.getTime() < Date.now()) return null;
  if (session.user.staff?.employmentStatus === "TERMINATED") return null;
  return { role: session.user.role };
}

export async function revokeSession(tenantId: string, sessionId: string, reason: string): Promise<void> {
  await withTenant(tenantId, (tx) =>
    tx.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } }),
  );
}

// Called by staffService.updateStaffStatus inside its own transaction
// when a Staff member transitions to TERMINATED — see that function's
// own comment for why revocation and the employmentStatus write happen
// atomically in the same `tx` rather than as two separate calls.
export async function revokeAllSessionsForUser(
  tx: Prisma.TransactionClient,
  userId: string,
  reason: string,
): Promise<void> {
  await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokedReason: reason } });
}
