import { prisma } from "../../phase5-worktree/backend/src/shared/db/prisma.js";
async function main() {
  const r = await prisma.$queryRaw<{ n: bigint }[]>`SELECT (xact_commit + xact_rollback)::bigint AS n FROM pg_stat_database WHERE datname = current_database()`;
  console.log("XACT", String(r[0].n));
  await prisma.$disconnect();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
