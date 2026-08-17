// The single source of truth for the platform's built-in roles — replaces
// four independent hardcodings of "the 7 configurable roles" that used to
// exist (permissionCatalog.ts's TS type, permissionRoutes.ts's zod schema,
// tenantRoutes.ts's zod schema, and one historical migration's raw SQL),
// all of which had to be kept in sync by hand. Every tenant is seeded with
// these exact 9 as real Role rows at signup (see
// roleService.seedSystemRolesForTenant) — this list is now just the
// definition of what gets seeded, not the enforcement mechanism itself
// (RolePermission/Role rows are).
export interface SystemRoleDefinition {
  key: string;
  name: string;
  // OWNER and AI_SERVICE never get checked against RolePermission at all —
  // was two inline `role === "OWNER" || role === "AI_SERVICE"` string
  // checks in permissionService.ts, now a real column on Role.
  bypassesPermissionChecks: boolean;
}

export const SYSTEM_ROLES: SystemRoleDefinition[] = [
  { key: "OWNER", name: "Owner", bypassesPermissionChecks: true },
  { key: "GM", name: "General Manager", bypassesPermissionChecks: false },
  { key: "FRONT_DESK", name: "Front Desk", bypassesPermissionChecks: false },
  { key: "HOUSEKEEPING", name: "Housekeeping", bypassesPermissionChecks: false },
  { key: "KITCHEN", name: "Kitchen", bypassesPermissionChecks: false },
  { key: "LAUNDRY", name: "Laundry", bypassesPermissionChecks: false },
  { key: "SECURITY", name: "Security", bypassesPermissionChecks: false },
  { key: "ACCOUNTING", name: "Accounting", bypassesPermissionChecks: false },
  { key: "AI_SERVICE", name: "AI Service Account", bypassesPermissionChecks: true },
];

// The 7 keys a staff-creation form or a permission grid may actually pick
// from — excludes the two bypass roles (can't provision a new Owner via
// staff creation, and AI_SERVICE has never had a creation path in this
// codebase). Used by tenantRoutes.ts and permissionRoutes.ts instead of
// each hand-declaring the same literal list.
export const ASSIGNABLE_SYSTEM_ROLE_KEYS: string[] = SYSTEM_ROLES.filter((r) => !r.bypassesPermissionChecks).map((r) => r.key);
