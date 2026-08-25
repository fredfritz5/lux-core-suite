import { SecurityLogType } from "@prisma/client";
import { withTenant } from "../../shared/db/tenantContext.js";
import { assertPropertyContextMatch } from "../../shared/http/propertyContext.js";

export async function listSecurityLogs(tenantId: string, propertyId?: string) {
  return withTenant(tenantId, (tx) =>
    tx.securityLog.findMany({ where: propertyId ? { propertyId } : undefined, orderBy: { createdAt: "desc" } }),
  );
}

export async function createSecurityLog(
  tenantId: string,
  input: { propertyId: string; type: SecurityLogType; description: string },
) {
  return withTenant(tenantId, (tx) => tx.securityLog.create({ data: { tenantId, ...input } }));
}

export async function resolveSecurityLog(tenantId: string, logId: string, contextPropertyId?: string) {
  return withTenant(tenantId, async (tx) => {
    const log = await tx.securityLog.findUniqueOrThrow({ where: { id: logId }, select: { propertyId: true } });
    assertPropertyContextMatch(log.propertyId, contextPropertyId);
    return tx.securityLog.update({ where: { id: logId }, data: { resolvedAt: new Date() } });
  });
}
