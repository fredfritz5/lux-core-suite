// Removes every permission but one from a role of the fictional hotel (journey 20: revocation). Disposable TEST database only.
import { prisma } from "../../phase4-worktree/backend/src/shared/db/prisma.js";
import { setRoleResources } from "../../phase4-worktree/backend/src/modules/permissions/permissionService.js";
import fs from "node:fs";
async function main() {
  const req = JSON.parse(fs.readFileSync(new URL("./revoke-request.json", import.meta.url), "utf8"));
  await setRoleResources(req.tenantId, req.role, ["restaurant.reservations.view"] as never[]);
  console.log("revoked", req.role);
  await prisma.$disconnect();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
