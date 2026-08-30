import { Prisma } from "@prisma/client";
import bcrypt from "bcryptjs";
import { prisma } from "../../shared/db/prisma.js";
import { withTenant } from "../../shared/db/tenantContext.js";
import { getRole } from "../roles/roleService.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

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
      where: { primaryPropertyId: propertyId, primaryBusinessUnitId: businessUnitId },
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
export function createStaff(tenantId: string, input: CreateStaffInput) {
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

export async function updateStaff(tenantId: string, id: string, input: UpdateStaffInput, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.staff.findUniqueOrThrow({ where: { id }, select: { primaryPropertyId: true } });
    assertPropertyContextMatch(existing.primaryPropertyId, contextPropertyId);
    return tx.staff.update({ where: { id }, data: input, include: staffInclude });
  });
}

export async function updateStaffStatus(
  tenantId: string,
  id: string,
  employmentStatus: "ACTIVE" | "ON_LEAVE" | "TERMINATED",
  contextPropertyId?: string,
) {
  return withTenant(tenantId, async (tx) => {
    const existing = await tx.staff.findUniqueOrThrow({ where: { id }, select: { primaryPropertyId: true } });
    assertPropertyContextMatch(existing.primaryPropertyId, contextPropertyId);
    return tx.staff.update({ where: { id }, data: { employmentStatus }, include: staffInclude });
  });
}

// Grants system access to an existing Staff record — creates the User,
// links Staff.userId to it. The reverse of how staff creation used to
// work (User first, profile fields bolted on after). Users has no RLS
// policy (login must look up an email before any tenant context exists
// — see schema.prisma), so the User row is created via the raw prisma
// client with an explicit tenantId, same as the original code.
export async function grantSystemAccess(
  tenantId: string,
  staffId: string,
  input: { email: string; password: string; role: string },
  contextPropertyId?: string,
) {
  const staff = await withTenant(tenantId, (tx) =>
    tx.staff.findUniqueOrThrow({ where: { id: staffId }, select: { id: true, userId: true, fullName: true, primaryPropertyId: true } }),
  );
  assertPropertyContextMatch(staff.primaryPropertyId, contextPropertyId);
  if (staff.userId) throw new StaffAlreadyHasAccountError();

  const role = await getRole(tenantId, input.role);
  if (!role) throw new RoleNotFoundError(input.role);
  // Can't provision a new Owner or the AI_SERVICE machine account via
  // staff access grants — matches the original staff-creation route's
  // same exclusion.
  if (role.bypassesPermissionChecks) throw new RoleNotAssignableError(role.name);

  const passwordHash = await bcrypt.hash(input.password, 10);

  let user;
  try {
    user = await prisma.user.create({
      data: { tenantId, email: input.email, passwordHash, role: input.role, fullName: staff.fullName },
      select: { id: true, email: true, role: true },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new EmailAlreadyInUseError();
    }
    throw error;
  }

  await withTenant(tenantId, (tx) => tx.staff.update({ where: { id: staffId }, data: { userId: user.id } }));

  return user;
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
