#!/usr/bin/env node
// Tests for claude-db-guard-hook.mjs: pure evaluation cases, plus end-to-end
// runs of the hook as a child process with real hook-shaped JSON on stdin
// (exit code 2 = blocked, 0 = allowed). Touches no database.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluate } from "./claude-db-guard-hook.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const hook = path.join(here, "claude-db-guard-hook.mjs");

const BLOCK = [
  // the exact 2026-10-11 incident command
  `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$(grep ^DIRECT_DATABASE_URL .env | cut -d= -f2- | tr -d '"')" --script`,
  "npx prisma migrate reset --force",
  "npx prisma migrate reset --force --skip-seed --schema /tmp/x/schema.prisma",
  "npx  prisma   migrate   dev --name x",
  "npx prisma db push --accept-data-loss",
  "npx prisma db push --force-reset",
  "npx prisma migrate deploy",
  "npx prisma migrate resolve --applied 20261011120000_import_milestone_a_job_sections",
  "npx prisma db execute --file x.sql",
  'SHADOW_DATABASE_URL="postgresql://postgres:x@localhost:5437/hospitality_core_dev" npx prisma migrate diff --from-migrations a --to-schema-datamodel b --shadow-database-url $SHADOW_DATABASE_URL',
  "cd web/backend && npx prisma migrate reset",
  "npm run db:identify && npx prisma migrate reset --force",
  "npm run db:identify; npx prisma migrate dev",
  'docker exec hc-dev-postgres psql -U postgres -c "DROP DATABASE hospitality_core_dev"',
  'docker exec razzo-hospitality-core-postgres-1 psql -U postgres -d hospitality_core -c "drop schema public cascade"',
  'psql -c "TRUNCATE tenants CASCADE"',
  "dropdb -h localhost -p 5437 hospitality_core_dev",
  "docker volume rm backend_postgres_data",
  "docker volume prune -f",
  "docker system prune -a --volumes",
  "docker compose down -v",
  "docker-compose down --volumes",
  "docker rm -fv razzo-hospitality-core-postgres-1",
  "docker stop hc-dev-postgres",
  "docker container rm -f razzo-hospitality-core-postgres-1",
  "pg_restore --clean -d hospitality_core_dev x.dump",
  'Remove-Item -Recurse "..\\_incident_2026-10-11_milestone_a_preservation"',
  "echo x > ../_incident_2026-10-11_milestone_a_preservation/untracked_files.tar",
  "npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma",
];

const ALLOW = [
  "npm run db:identify",
  "npm run db:migrate:status -- --target dev",
  "npm run db:migrate:deploy -- --target dev",
  "npm run db:migrate:diff",
  "npm run db:reset:disposable -- --target shadow",
  "npm run db:snapshot -- --label before-milestone-a",
  "npx tsx scripts/db-safety/db-safe.ts restore:verify",
  "cd web/backend && npm run db:test:prepare",
  "npx prisma generate",
  "npx prisma validate",
  "npx prisma migrate status",
  "npx prisma migrate diff --from-schema-datamodel a.prisma --to-schema-datamodel b.prisma --script",
  "git status && git diff --stat",
  "docker ps -a",
  "docker run --rm -v somevol:/x alpine ls /x",
  "docker volume ls",
  "sha256sum -c ../_incident_2026-10-11_milestone_a_preservation/sha256_artifacts.txt",
  "npm test",
  'psql -c "select count(*) from tenants"',
];

let fail = 0;
for (const c of BLOCK) {
  const r = evaluate(c);
  if (r.allow) {
    fail++;
    console.log(`FAIL (should block): ${c}`);
  }
}
for (const c of ALLOW) {
  const r = evaluate(c);
  if (!r.allow) {
    fail++;
    console.log(`FAIL (should allow): ${c}  -> ${r.reasons.join("; ")}`);
  }
}

function runHook(payload) {
  return spawnSync(process.execPath, [hook], { input: payload, encoding: "utf8" }).status;
}
const e2e = [
  [JSON.stringify({ tool_name: "Bash", tool_input: { command: BLOCK[0] } }), 2, "incident command via Bash"],
  [JSON.stringify({ tool_name: "PowerShell", tool_input: { command: "npx prisma migrate reset --force" } }), 2, "reset via PowerShell"],
  [JSON.stringify({ tool_name: "Bash", tool_input: { command: "npm run db:identify" } }), 0, "wrapper via Bash"],
  [JSON.stringify({ tool_name: "Read", tool_input: { file_path: "x" } }), 0, "non-shell tool ignored"],
  ["not json", 2, "unparseable input fails closed"],
  [JSON.stringify({ tool_name: "Bash", tool_input: {} }), 2, "missing command fails closed"],
];
for (const [payload, want, name] of e2e) {
  const got = runHook(payload);
  if (got !== want) {
    fail++;
    console.log(`FAIL e2e ${name}: exit ${got}, expected ${want}`);
  }
}

console.log(`hook selftest: ${BLOCK.length} block cases, ${ALLOW.length} allow cases, ${e2e.length} end-to-end cases — ${fail === 0 ? "ALL PASS" : `${fail} FAILURE(S)`}`);
process.exit(fail ? 1 : 0);
