import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { getRole } from "../roles/roleService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";
import { revokeAllSessionsForUser } from "../auth/authService.js";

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
export function listStaff(tenantId: string, propertyId?: string, businessUnitId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.staff.findMany({
      where: { tenantId, primaryPropertyId: propertyId, primaryBusinessUnitId: businessUnitId },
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
  return withTenant(tenantId, (tx) => tx.staff.create({ data: { tenantId, ...input }, include: staffInclude }));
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
    const existing = await tx.staff.findFirstOrThrow({ where: { id, tenantId }, select: { primaryPropertyId: true } });
    assertPropertyContextMatch(existing.primaryPropertyId, contextPropertyId);

    if (!actorUnrestricted && input.primaryPropertyId !== undefined && input.primaryPropertyId !== contextPropertyId) {
      throw new BranchReassignmentDeniedError();
    }

    return tx.staff.update({ where: { id }, data: input, include: staffInclude });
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
export async function updateStaffStatus(
  tenantId: string,
  id: string,
  employmentStatus: "ACTIVE" | "ON_LEAVE" | "TERMINATED",
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.staff.findUniqueOrThrow({ where: { id }, select: { primaryPropertyId: true, userId: true } });
    assertPropertyContextMatch(existing.primaryPropertyId, contextPropertyId);
    const updated = await tx.staff.update({ where: { id }, data: { employmentStatus }, include: staffInclude });
    if (employmentStatus === "TERMINATED" && existing.userId) {
      await revokeAllSessionsForUser(tx, existing.userId, "employment_status_terminated");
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
export async function grantSystemAccess(
  tenantId: string,
  staffId: string,
  input: { email: string; password: string; role: string },
  contextPropertyId?: string,
) {
  const role = await getRole(tenantId, input.role);
  if (!role) throw new RoleNotFoundError(input.role);
  // Can't provision a new Owner or the AI_SERVICE machine account via
  // staff access grants — matches the original staff-creation route's
  // same exclusion.
  if (role.bypassesPermissionChecks) throw new RoleNotAssignableError(role.name);

  const passwordHash = await bcrypt.hash(input.password, 10);

  return prisma.$transaction(async (tx) => {
    const staff = await withTenant(
      tenantId,
      (scoped) =>
        scoped.staff.findUniqueOrThrow({
          where: { id: staffId },
          select: { id: true, userId: true, fullName: true, primaryPropertyId: true },
        }),
      tx,
    );
    assertPropertyContextMatch(staff.primaryPropertyId, contextPropertyId);
    if (staff.userId) throw new StaffAlreadyHasAccountError();

    let user;
    try {
      user = await tx.user.create({
        data: { tenantId, email: input.email, passwordHash, role: input.role, fullName: staff.fullName },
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
