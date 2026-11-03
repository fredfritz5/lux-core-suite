import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch, PropertyMismatchError } from "../../shared/http/propertyContext.js";
import { revokeAllSessionsForUser } from "../auth/authService.js";
import { getEffectiveResourcesUncached, lockTenantAuthorization } from "../permissions/permissionService.js";
import { effectiveResourcesAtBranchUncached } from "../permissions/authorityCeiling.js";
import { maskEmail, recordAuditEvent, summarizeChanges, type FieldTreatment } from "../../shared/audit/auditLog.js";

// WP-8B — how each Staff field appears in an audit change summary.
// Authorization/organization-relevant fields (branch, business unit,
// manager, job title, responsibilities) are recorded as values; personal
// contact details are masked and the full name is recorded only as changed.
const STAFF_AUDIT_FIELDS: Record<string, FieldTreatment> = {
  primaryPropertyId: "plain",
  primaryBusinessUnitId: "plain",
  managerId: "plain",
  jobTitle: "plain",
  responsibilities: "plain",
  employeeNumber: "plain",
  hireDate: "plain",
  fullName: "redact",
  phone: "phone",
  email: "email",
};

// Phase D3.1 (Business Unit Operational Completeness Program) — Staff is
// the real workforce entity; User is login access, now optional and
// granted *from* a Staff record rather than being how a Staff record
// gets created. See schema.prisma's Staff model comment for the full
// reasoning. Most of this module deliberately mirrors the shape of the
// old staff endpoints that used to live in tenantRoutes.ts — same
// permission ("staff"), same property-filter convention — just backed
// by the new table.

export class RoleNotFoundError extends Error {
  constructor(public readonly roleKey: string) {
    super(`No role "${roleKey}" exists for this organization`);
  }
}

export class RoleNotAssignableError extends Error {
  constructor(public readonly roleName: string) {
    super(`Staff can't be granted the "${roleName}" role`);
  }
}

export class StaffAlreadyHasAccountError extends Error {
  constructor() {
    super("This staff member already has a system account.");
  }
}

export class EmailAlreadyInUseError extends Error {
  constructor() {
    super("A user with this email already exists");
  }
}

// WP-8A1 (PF-04 / FI-02, decision D-P03 option b) — the grant ceiling.
// All three are 403s at the route: the request is well-formed and the
// target exists in the caller's scope, but the caller may not confer
// this authority.
export class RoleGrantExceedsAuthorityError extends Error {
  constructor(public readonly missing: string[]) {
    super("You can't grant a role that has access you don't have yourself.");
  }
}
export class SelfGrantNotAllowedError extends Error {
  constructor() {
    super("You can't grant system access to your own staff record.");
  }
}
export class GrantorAuthorityChangedError extends Error {
  constructor() {
    super("Your account's role has changed since you signed in. Sign in again and retry.");
  }
}
// Removing a person (employmentStatus TERMINATED) locks their login. These refuse the removals that would lock the
// organization out of itself or leave money unaccounted for; each carries the sentence the screen shows.
export class CannotRemoveSelfError extends Error {
  constructor() {
    super("You can't remove your own staff record. Ask another Owner or manager to do it.");
  }
}
export class OwnerRemovalNotAllowedError extends Error {
  constructor() {
    super("Only an Owner can remove an Owner.");
  }
}
export class LastOwnerError extends Error {
  constructor() {
    super("This is the organization's last active Owner. Make someone else an Owner first, then remove this person.");
  }
}
export class OpenCashierSessionError extends Error {
  constructor(public readonly staffName: string) {
    super(`${staffName} still has a cashier session open. Close the session first, then remove them.`);
  }
}
export class StaffNotEligibleForAccessError extends Error {
  constructor() {
    super("A terminated staff member can't be given system access.");
  }
}

// Who is asking — resolved server-side by the route from the session and
// getUserBranchScope, never from the request body.
export interface GrantActor {
  userId: string;
  role: string;
  // true only for bypassesPermissionChecks roles (OWNER, AI_SERVICE) —
  // getUserBranchScope's UNRESTRICTED.
  unrestricted: boolean;
  // The actor's own branch when restricted (never null for a restricted
  // actor that got past attachPropertyContext).
  ownPropertyId: string | null;
}

// Phase 1.1 Security Containment (2026-09-23) — C2's other half.
// updateStaff used to validate only the staff record's OLD branch
// (existing.primaryPropertyId against the actor's own context) and never
// looked at the NEW value the caller was asking to set. A branch-limited
// administrator (getUserBranchScope "restricted") could therefore PATCH
// any staff member they were otherwise allowed to touch into a different
// branch, or clear the assignment to null — which, before the
// getUserBranchScope fix in propertyContext.ts, silently became
// unrestricted access. Thrown whenever a restricted actor's requested
// primaryPropertyId isn't exactly their own branch; always a 403, never a
// 404 (unlike PropertyMismatchError) — this isn't "does this record
// exist in your scope," it's "you may not grant this scope to anyone,
// including yourself."
export class BranchReassignmentDeniedError extends Error {}

const staffInclude = {
  user: { select: { id: true, email: true, role: true } },
} as const;

// EPIC1 gap-closure (user feedback, 2026-08-30) — "each business unit
// needs its own staff management page." businessUnitId filters on
// Staff.primaryBusinessUnitId (already a real, populated field —
// createStaff/updateStaff already accept it, just nothing filtered a
// listing by it yet).
//
// People who were removed (TERMINATED) are left out unless includeRemoved is set, so every picker (shift roster, task
// and housekeeping assignment, therapists, drivers...) offers only people who still work here. The two staff
// directories pass includeRemoved so a removed person can still be found and reactivated.
export function listStaff(tenantId: string, propertyId?: string, businessUnitId?: string, includeRemoved = false) {
  return withTenant(tenantId, (tx) =>
    tx.staff.findMany({
      where: {
        tenantId,
        primaryPropertyId: propertyId,
        primaryBusinessUnitId: businessUnitId,
        ...(includeRemoved ? {} : { employmentStatus: { not: "TERMINATED" as const } }),
      },
      include: staffInclude,
      orderBy: { createdAt: "asc" },
    }),
  );
}

interface CreateStaffInput {
  fullName: string;
  employeeNumber?: string;
  jobTitle?: string;
  phone?: string;
  email?: string;
  hireDate?: Date;
  managerId?: string;
  primaryPropertyId?: string;
  primaryBusinessUnitId?: string;
  responsibilities?: string[];
}

// Deliberately no email/password here — that's the whole point of this
// phase. A Staff record is complete as a workforce fact on its own;
// login is a separate, optional step via grantSystemAccess below.
//
// Phase 1.1 Security Containment (2026-09-23) — the other unguarded C2
// path: createStaff used to accept any primaryPropertyId the caller sent,
// with no relation to the actor's own branch authority. A branch-limited
// administrator could plant a new Staff row in a branch they don't
// administer (or none at all). An unrestricted actor (Owner/AI_SERVICE,
// or an Owner with no explicit branch filter selected) is unaffected —
// contextPropertyId/actorUnrestricted come from the same
// attachPropertyContext/getUserBranchScope resolution every other
// branch-aware route already uses, not a new authorization path.
export function createStaff(tenantId: string, input: CreateStaffInput, contextPropertyId: string | undefined, actorUnrestricted: boolean) {
  if (!actorUnrestricted) {
    if (input.primaryPropertyId !== undefined && input.primaryPropertyId !== contextPropertyId) {
      throw new BranchReassignmentDeniedError();
    }
    input = { ...input, primaryPropertyId: contextPropertyId };
  }
  return withTenant(tenantId, async (tx) => {
    const created = await tx.staff.create({ data: { tenantId, ...input }, include: staffInclude });
    await recordAuditEvent(tx, tenantId, {
      action: "staff.created",
      resourceType: "staff",
      resourceId: created.id,
      propertyId: created.primaryPropertyId,
      businessUnitId: created.primaryBusinessUnitId,
      changes: summarizeChanges(null, { ...input }, STAFF_AUDIT_FIELDS),
    });
    return created;
  });
}

interface UpdateStaffInput {
  fullName?: string;
  employeeNumber?: string;
  jobTitle?: string;
  phone?: string;
  email?: string;
  hireDate?: Date;
  managerId?: string | null;
  primaryPropertyId?: string | null;
  primaryBusinessUnitId?: string | null;
  responsibilities?: string[];
}

// Phase 1.1 Security Containment (2026-09-23) — C2's core fix. Validates
// BOTH the existing record's branch (unchanged — assertPropertyContextMatch
// against contextPropertyId, "can this actor touch this record at all")
// AND the requested NEW branch (new — a restricted actor may only ever
// set primaryPropertyId to their own branch, never another branch, never
// null). Because contextPropertyId is always the actor's own branch when
// restricted (attachPropertyContext forces it), this single check also
// covers self-edit: a restricted actor editing their own Staff row can't
// clear or move their own assignment either, since that would likewise
// mean input.primaryPropertyId !== contextPropertyId.
export async function updateStaff(
  tenantId: string,
  id: string,
  input: UpdateStaffInput,
  contextPropertyId: string | undefined,
  actorUnrestricted: boolean,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.staff.findFirstOrThrow({ where: { id, tenantId } });
    assertPropertyContextMatch(existing.primaryPropertyId, contextPropertyId);

    if (!actorUnrestricted && input.primaryPropertyId !== undefined && input.primaryPropertyId !== contextPropertyId) {
      throw new BranchReassignmentDeniedError();
    }

    const updated = await tx.staff.update({ where: { id }, data: input, include: staffInclude });
    // WP-8B — only fields that actually changed; a no-op edit writes nothing.
    const changes = summarizeChanges(existing as unknown as Record<string, unknown>, input as Record<string, unknown>, STAFF_AUDIT_FIELDS);
    if (changes.length > 0) {
      await recordAuditEvent(tx, tenantId, {
        action: "staff.updated",
        resourceType: "staff",
        resourceId: id,
        // Recorded against the branch the record belonged to; a branch move
        // is visible in `changes` (primaryPropertyId from → to).
        propertyId: existing.primaryPropertyId ?? updated.primaryPropertyId,
        businessUnitId: updated.primaryBusinessUnitId,
        changes,
      });
    }
    return updated;
  });
}

// WP-1 (session/token revocation) — the termination half of closing R3.
// Transitioning a Staff member to TERMINATED now revokes every
// still-active Session belonging to their linked User, inside the exact
// same withTenant transaction as the employmentStatus write itself — so
// "Staff is TERMINATED but a session is still usable" can't happen from a
// half-completed operation the way it could if these were two separate
// calls. Reactivating (TERMINATED → ACTIVE) deliberately does not touch
// Session rows at all: revoked sessions stay revoked forever (see the
// WP-1 report's reactivation section) — the reactivated employee simply
// logs in again and gets a brand-new one, the same as anyone else.
// Refusals that must hold before anyone is removed. Runs inside the same transaction as the status write, so the
// "last Owner" count and the open-session check can't go stale between the check and the change.
async function assertRemovable(
  tx: Prisma.TransactionClient,
  tenantId: string,
  id: string,
  existing: { fullName: string; userId: string | null; user: { role: string } | null },
  actor?: { userId: string; role: string },
) {
  if (actor && existing.userId && existing.userId === actor.userId) throw new CannotRemoveSelfError();
  if (existing.userId && existing.user?.role === "OWNER") {
    if (actor && actor.role !== "OWNER") throw new OwnerRemovalNotAllowedError();
    const otherActiveOwners = await tx.user.count({
      where: {
        tenantId,
        role: "OWNER",
        id: { not: existing.userId },
        OR: [{ staff: { is: null } }, { staff: { is: { employmentStatus: { not: "TERMINATED" } } } }],
      },
    });
    if (otherActiveOwners === 0) throw new LastOwnerError();
  }
  const openSessions = await tx.cashierSession.count({ where: { tenantId, openedByStaffId: id, status: "OPEN" } });
  if (openSessions > 0) throw new OpenCashierSessionError(existing.fullName);
}

export async function updateStaffStatus(
  tenantId: string,
  id: string,
  employmentStatus: "ACTIVE" | "ON_LEAVE" | "TERMINATED",
  contextPropertyId?: string,
  // Who is asking, resolved server-side by the route (never from the request body). Absent only for trusted internal callers.
  actor?: { userId: string; role: string },
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.staff.findUniqueOrThrow({
      where: { id },
      select: { fullName: true, primaryPropertyId: true, primaryBusinessUnitId: true, userId: true, employmentStatus: true, user: { select: { role: true } } },
    });
    assertPropertyContextMatch(existing.primaryPropertyId, contextPropertyId);
    if (employmentStatus === "TERMINATED" && existing.employmentStatus !== "TERMINATED") {
      await assertRemovable(tx, tenantId, id, existing, actor);
    }
    const updated = await tx.staff.update({ where: { id }, data: { employmentStatus }, include: staffInclude });
    const revokesAccess = employmentStatus === "TERMINATED" && Boolean(existing.userId);
    if (revokesAccess) {
      await revokeAllSessionsForUser(tx, existing.userId!, "employment_status_terminated");
    }
    // WP-8B — the only existing access-revocation path (TERMINATED revokes
    // every live session). Same transaction as the status write and the
    // revocation itself.
    if (existing.employmentStatus !== employmentStatus) {
      await recordAuditEvent(tx, tenantId, {
        action: "staff.employment_status.changed",
        resourceType: "staff",
        resourceId: id,
        propertyId: existing.primaryPropertyId,
        businessUnitId: existing.primaryBusinessUnitId,
        changes: [{ field: "employmentStatus", from: existing.employmentStatus, to: employmentStatus }],
        metadata: { sessionsRevoked: revokesAccess, linkedUserId: existing.userId },
      });
    }
    return updated;
  });
}

// WP-4 (2026-09-27) — closes R8's atomicity gap. The pre-WP-4 version of
// this function ran three separate persistence steps — a withTenant read,
// then a raw prisma.user.create with no transaction at all, then a second
// withTenant update — meaning a failure between User creation and the
// Staff.userId link (a crashed process, a dropped connection, a second
// concurrent grant racing the same Staff row) left a fully valid,
// login-capable User with no linked Staff record behind: an orphaned
// login identity, exactly the shape R8 described. Everything from the
// Staff existence/eligibility check through the User↔Staff link now runs
// inside one prisma.$transaction, so a failure at any point rolls back
// every write made so far, including the User insert — there is no
// window in which a User can exist without its Staff link, or vice
// versa. Role validation stays outside the transaction (as it always
// was): it's a pure read with no side effect, so there's no atomicity
// reason to hold a transaction open for it, and rejecting an invalid
// role before ever opening one avoids an unnecessary DB round trip on
// the most common input-error case.
//
// Users has no RLS policy (login must look up an email before any tenant
// context exists — see schema.prisma), so tx.user.create is called
// directly against the transaction client, the same pattern
// tenantRoutes.ts's registerTenant already establishes for the Owner's
// own User row — RLS or not, it's still part of the one atomic
// transaction, so it still rolls back with everything else.
//
// WP-8A1 (PF-04, decision D-P03 option b) — the grant ceiling. Before
// this, the only rule was "not a bypass role": any holder of the broad
// `staff` permission could create a Staff row and mint a login with ANY
// other role (GM, or any custom role) using an email and password they
// chose — i.e. give themselves a second, stronger account. Now, inside
// the same single WP-4 transaction and under the tenant authorization
// lock (lockTenantAuthorization — serialized against concurrent
// permission-grid edits):
//   1. The target role is re-read from the database (never the 30 s role
//      cache) by its exact key; a bypass role (OWNER, AI_SERVICE) is
//      never grantable by anyone, Owner included.
//   2. The actor's role is re-read from users and must still equal the
//      session's role claim — a stale session is refused, not trusted.
//   3. Unless the actor is a bypass role (the Owner's legitimate,
//      controlled administrative path), the target role's EFFECTIVE
//      permission set must be a subset of the actor's EFFECTIVE set, both
//      computed uncached from RolePermission inside this transaction. A
//      custom role is judged by exactly the same rule — there is no
//      role-name shortcut to exploit. Equal authority is allowed (a GM can
//      provision another GM); strictly greater is not.
//   4. The actor may not provision their own Staff record.
//   5. A restricted actor may only provision staff whose effective branch
//      is the actor's own branch (a Staff row with no branch counts only
//      when the tenant has exactly one property — the same single-candidate
//      rule getUserBranchScope uses). Mismatch is a 404, hiding existence.
//   6. A TERMINATED staff member can't receive a login.
// The user row stores the role key exactly as it exists in the database
// (role.key), never the raw request string.
//
// The current authorization model has one role per user and one branch
// per staff member; this ceiling is expressed only in those terms and
// does not pretend multi-role or multi-property scope exists (WP-8C).
export async function grantSystemAccess(
  tenantId: string,
  staffId: string,
  input: { email: string; password: string; role: string },
  contextPropertyId: string | undefined,
  actor: GrantActor,
) {
  const passwordHash = await bcrypt.hash(input.password, 10);

  return prisma.$transaction(async (tx) => {
    await withTenant(tenantId, (scoped) => lockTenantAuthorization(scoped, tenantId), tx);

    const role = await withTenant(
      tenantId,
      (scoped) =>
        scoped.role.findUnique({
          where: { tenantId_key: { tenantId, key: input.role } },
          select: { key: true, name: true, bypassesPermissionChecks: true },
        }),
      tx,
    );
    if (!role) throw new RoleNotFoundError(input.role);
    // Can't provision a new Owner or the AI_SERVICE machine account via
    // staff access grants — matches the original staff-creation route's
    // same exclusion. Applies to every actor, Owner included.
    if (role.bypassesPermissionChecks) throw new RoleNotAssignableError(role.name);

    const actorUser = await tx.user.findUnique({ where: { id: actor.userId }, select: { tenantId: true, role: true } });
    if (!actorUser || actorUser.tenantId !== tenantId || actorUser.role !== actor.role) {
      throw new GrantorAuthorityChangedError();
    }
    const actorRole = await withTenant(
      tenantId,
      (scoped) => scoped.role.findUnique({ where: { tenantId_key: { tenantId, key: actorUser.role } }, select: { bypassesPermissionChecks: true } }),
      tx,
    );
    const actorBypasses = actorRole?.bypassesPermissionChecks === true;

    if (!actorBypasses) {
      const [actorEffective, targetEffective] = await withTenant(
        tenantId,
        (scoped) =>
          Promise.all([
            // WP-8C — judged against what the actor can do AT THE BRANCH being
            // granted (primary role where it applies + active assignments there),
            // not the primary role alone. With no assignments this is identical.
            actor.ownPropertyId
              ? effectiveResourcesAtBranchUncached(scoped, tenantId, { id: actor.userId, role: actorUser.role }, actor.ownPropertyId)
              : getEffectiveResourcesUncached(scoped, tenantId, actorUser.role),
            getEffectiveResourcesUncached(scoped, tenantId, role.key),
          ]),
        tx,
      );
      const missing = [...targetEffective].filter((resource) => !actorEffective.has(resource)).sort();
      if (missing.length > 0) throw new RoleGrantExceedsAuthorityError(missing);
    }

    const staff = await withTenant(
      tenantId,
      (scoped) =>
        scoped.staff.findUniqueOrThrow({
          where: { id: staffId },
          select: { id: true, userId: true, fullName: true, primaryPropertyId: true, employmentStatus: true },
        }),
      tx,
    );
    assertPropertyContextMatch(staff.primaryPropertyId, contextPropertyId);
    if (!actor.unrestricted) {
      let targetBranch = staff.primaryPropertyId;
      if (!targetBranch) {
        const properties = await withTenant(tenantId, (scoped) => scoped.property.findMany({ select: { id: true } }), tx);
        targetBranch = properties.length === 1 ? properties[0].id : null;
      }
      if (!actor.ownPropertyId || targetBranch !== actor.ownPropertyId) throw new PropertyMismatchError();
    }

    const actorStaff = await withTenant(
      tenantId,
      (scoped) => scoped.staff.findFirst({ where: { userId: actor.userId }, select: { id: true } }),
      tx,
    );
    if (actorStaff?.id === staff.id) throw new SelfGrantNotAllowedError();
    if (staff.userId) throw new StaffAlreadyHasAccountError();
    if (staff.employmentStatus === "TERMINATED") throw new StaffNotEligibleForAccessError();

    let user;
    try {
      user = await tx.user.create({
        data: { tenantId, email: input.email, passwordHash, role: role.key, fullName: staff.fullName },
        select: { id: true, email: true, role: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new EmailAlreadyInUseError();
      }
      throw error;
    }

    // Conditional update (userId: null in the WHERE, not just the id) —
    // this is what makes concurrent grants against the same Staff row
    // safe without a separate SELECT ... FOR UPDATE. Postgres re-reads
    // the row's current, committed state at UPDATE time after acquiring
    // its row lock, so if another transaction committed a link to this
    // Staff row first, this WHERE clause no longer matches and count is
    // 0 here — deterministically, not via a race. Throwing in that case
    // rolls back this entire transaction, including the User row just
    // created above, so a losing concurrent grant can never leave an
    // orphan User behind either.
    const linked = await withTenant(
      tenantId,
      (scoped) => scoped.staff.updateMany({ where: { id: staffId, tenantId, userId: null }, data: { userId: user.id } }),
      tx,
    );
    if (linked.count === 0) throw new StaffAlreadyHasAccountError();

    // WP-8B — the grant and its audit record commit together (any failure
    // above or here rolls back the User, the link and the audit row). The
    // login email is masked; the password is never recorded in any form.
    await withTenant(
      tenantId,
      (scoped) =>
        recordAuditEvent(scoped, tenantId, {
          action: "staff.access.granted",
          resourceType: "staff",
          resourceId: staff.id,
          propertyId: staff.primaryPropertyId ?? contextPropertyId ?? null,
          actor: { type: "STAFF_USER", userId: actor.userId, staffId: actorStaff?.id, role: actor.role },
          changes: [
            { field: "userId", from: null, to: user.id },
            { field: "role", from: null, to: role.key },
            { field: "loginEmail", from: null, to: maskEmail(user.email) },
          ],
          metadata: { grantorBypassesCeiling: actorBypasses, roleName: role.name },
        }),
      tx,
    );

    return user;
  });
}

// The bridge every "who's doing this" call site needs: a logged-in
// request only ever carries a User id (the JWT subject); every
// workforce-attribution FK (shift, leave, assignment, a D3 sales
// model's staffId) now points at Staff instead. Undefined when the
// logged-in User has no linked Staff record at all — practically
// shouldn't happen for anyone who signed up through the normal flows
// (registerTenant creates the Owner's Staff+User together, and every
// other User gets one via grantSystemAccess), but real enough to guard
// rather than assume.
export async function resolveStaffIdForUser(tenantId: string, userId: string): Promise<string | undefined> {
  const staff = await withTenant(tenantId, (tx) => tx.staff.findFirst({ where: { userId }, select: { id: true } }));
  return staff?.id;
}

// --- Skills, Certifications, Availability ---
// Phase 3 (shared workforce foundation, 2026-08-31) — see the schema
// comments on StaffSkill/StaffCertification/StaffAvailability for the
// design reasoning. Deliberately plain CRUD, no gating logic: the brief
// itself says not to force certification checks onto assignments unless
// a task actually requires it, which this pass doesn't attempt.

async function assertStaffPropertyContext(tx: Prisma.TransactionClient, tenantId: string, staffId: string, contextPropertyId?: string) {
  const staff = await tx.staff.findFirstOrThrow({ where: { id: staffId, tenantId }, select: { primaryPropertyId: true } });
  assertPropertyContextMatch(staff.primaryPropertyId, contextPropertyId);
}

// Every list here also filters by the caller's contextPropertyId (their
// own branch, or an Owner's explicit filter — see getUserBranchScope):
// the parent Staff row is tenant-scoped but not branch-scoped by this
// query alone, so without this a branch-restricted user could list
// another branch's staff member's skills/certifications/availability by
// guessing/enumerating a staffId. tenantId is included explicitly too,
// defense-in-depth alongside the RLS policy on these tables.
export async function listStaffSkills(tenantId: string, staffId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    await assertStaffPropertyContext(tx, tenantId, staffId, contextPropertyId);
    return tx.staffSkill.findMany({ where: { tenantId, staffId }, orderBy: { createdAt: "asc" } });
  });
}

export async function addStaffSkill(tenantId: string, staffId: string, input: { name: string; notes?: string }, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    await assertStaffPropertyContext(tx, tenantId, staffId, contextPropertyId);
    return tx.staffSkill.create({ data: { tenantId, staffId, ...input } });
  });
}

export async function removeStaffSkill(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const skill = await tx.staffSkill.findFirstOrThrow({ where: { id, tenantId }, select: { staffId: true } });
    await assertStaffPropertyContext(tx, tenantId, skill.staffId, contextPropertyId);
    return tx.staffSkill.delete({ where: { id } });
  });
}

export async function listStaffCertifications(tenantId: string, staffId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    await assertStaffPropertyContext(tx, tenantId, staffId, contextPropertyId);
    return tx.staffCertification.findMany({ where: { tenantId, staffId }, orderBy: { createdAt: "asc" } });
  });
}

export async function addStaffCertification(
  tenantId: string,
  staffId: string,
  input: { name: string; issuingBody?: string; issueDate?: Date; expiryDate?: Date },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    await assertStaffPropertyContext(tx, tenantId, staffId, contextPropertyId);
    return tx.staffCertification.create({ data: { tenantId, staffId, ...input } });
  });
}

export async function updateStaffCertificationStatus(
  tenantId: string,
  id: string,
  status: "ACTIVE" | "EXPIRED" | "REVOKED",
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const cert = await tx.staffCertification.findFirstOrThrow({ where: { id, tenantId }, select: { staffId: true } });
    await assertStaffPropertyContext(tx, tenantId, cert.staffId, contextPropertyId);
    return tx.staffCertification.update({ where: { id }, data: { status } });
  });
}

export async function removeStaffCertification(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const cert = await tx.staffCertification.findFirstOrThrow({ where: { id, tenantId }, select: { staffId: true } });
    await assertStaffPropertyContext(tx, tenantId, cert.staffId, contextPropertyId);
    return tx.staffCertification.delete({ where: { id } });
  });
}

export async function listStaffAvailability(tenantId: string, staffId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    await assertStaffPropertyContext(tx, tenantId, staffId, contextPropertyId);
    return tx.staffAvailability.findMany({ where: { tenantId, staffId }, orderBy: { startDate: "desc" } });
  });
}

export async function addStaffAvailability(
  tenantId: string,
  staffId: string,
  input: { status: "AVAILABLE" | "UNAVAILABLE" | "ON_LEAVE" | "OFF_DAY"; startDate: Date; endDate: Date; notes?: string },
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    await assertStaffPropertyContext(tx, tenantId, staffId, contextPropertyId);
    return tx.staffAvailability.create({ data: { tenantId, staffId, ...input } });
  });
}

export async function removeStaffAvailability(tenantId: string, id: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const availability = await tx.staffAvailability.findFirstOrThrow({ where: { id, tenantId }, select: { staffId: true } });
    await assertStaffPropertyContext(tx, tenantId, availability.staffId, contextPropertyId);
    return tx.staffAvailability.delete({ where: { id } });
  });
}
