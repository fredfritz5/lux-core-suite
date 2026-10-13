#!/usr/bin/env node
// Hospitality Core — Claude Code PreToolUse hook (Bash + PowerShell tools).
//
// Defense in depth ONLY. The real guarantees live at the data layer
// (hc_safety event trigger, role/ownership separation, separate clusters)
// and in scripts/db-safety/db-safe.ts (identity-based, fail-closed checks).
// This hook just stops an agent from *starting* the known-dangerous command
// shapes directly, and points it at the wrapper instead.
//
// Contract: reads the hook JSON on stdin ({ tool_name, tool_input: { command } }).
// Exit 0 = allow. Exit 2 = block (reason on stderr, shown to the agent).
// Any parse failure blocks (fail closed) for Bash/PowerShell input.
//
// A command segment is allowed if it is an invocation of the wrapper
// (npm run db:* / tsx scripts/db-safety/db-safe.ts). Every OTHER segment of
// the same command line (split on ; && || | and newlines) is still checked,
// so "npm run db:identify && npx prisma migrate reset" is blocked.

import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

const RULES = [
  [/\bprisma\b[^\n]*\bmigrate\s+reset\b/, "prisma migrate reset (use: npm run db:reset:disposable -- --target shadow|test)"],
  [/\bprisma\b[^\n]*\bmigrate\s+dev\b/, "prisma migrate dev (can reset the dev DB on drift; use npm run db:migrate:diff + review)"],
  [/\bprisma\b[^\n]*\bdb\s+push\b/, "prisma db push (use committed migrations via npm run db:migrate:deploy)"],
  [/\bprisma\b[^\n]*\bmigrate\s+deploy\b/, "direct prisma migrate deploy (use npm run db:migrate:deploy — committed-only, identity-checked, snapshots first)"],
  [/\bprisma\b[^\n]*\bmigrate\s+resolve\b/, "prisma migrate resolve (rewrites migration history; needs explicit human approval)"],
  [/\bprisma\b[^\n]*\bdb\s+execute\b/, "prisma db execute (arbitrary SQL; needs explicit human approval)"],
  [/\bprisma\b[^\n]*\bmigrate\s+diff\b[^\n]*--(from|to)-migrations\b/, "prisma migrate diff with migrations (resets a shadow DB; use npm run db:migrate:diff)"],
  [/--shadow-database-url\b/, "--shadow-database-url (the 2026-10-11 incident; use npm run db:migrate:diff)"],
  [/\bshadowdatabaseurl\b/, "shadowDatabaseUrl override (use npm run db:migrate:diff)"],
  [/\bdropdb\b/, "dropdb"],
  [/\bdrop\s+(database|schema|owned)\b/, "DROP DATABASE / DROP SCHEMA / DROP OWNED"],
  [/\btruncate\s+(table\s+)?["\w]/, "TRUNCATE"],
  [/\bpg_restore\b[^\n]*(\s-c\b|--clean\b|\s-C\b|--create\b)/, "pg_restore --clean/--create (use npm run db:restore:verify; real restores need human approval)"],
  [/\bdocker(-compose|\s+compose)?\b[^\n]*\bvolume\s+(rm|remove|prune)\b/, "docker volume rm/prune"],
  [/\bdocker\b[^\n]*\bsystem\s+prune\b/, "docker system prune"],
  [/\bdocker(-compose|\s+compose)\b[^\n]*\bdown\b[^\n]*(\s-v\b|--volumes\b)/, "docker compose down -v (removes volumes)"],
  [/\bdocker\s+(container\s+)?rm\b[^\n]*\s-[a-z]*v[a-z]*\b/, "docker rm -v (removes volumes)"],
  [/\bdocker\s+(container\s+)?(rm|stop|kill|restart)\b[^\n]*\b(razzo-hospitality-core-postgres-1|hc-dev-postgres)\b/, "stopping/removing a protected database container"],
  [/\b(backend_postgres_data|razzo-hospitality-core_postgres_data|hospitality_core_dev_pgdata)\b[^\n]*\b(rm|remove|prune)\b|\b(rm|remove|prune)\b[^\n]*\b(backend_postgres_data|razzo-hospitality-core_postgres_data|hospitality_core_dev_pgdata)\b/, "touching a protected Docker volume"],
  [/_incident_2026-10-11_milestone_a_preservation[^\n]*/, "the incident preservation backup is read-only", (seg) => /\b(rm|del|remove-item|mv|move|move-item|set-content|out-file|tee|cp|copy|copy-item)\b|>/.test(seg)],
];

const WRAPPER = /^\s*(npm(\.cmd)?\s+run(-script)?\s+db:[a-z:-]+|npx(\.cmd)?\s+tsx\s+scripts[\\/]db-safety[\\/]db-safe\.ts|node\s+scripts[\\/]db-safety[\\/][\w.-]+\.mjs)(\s|$)/;

export function evaluate(command) {
  const normalized = String(command)
    .replace(/\\\r?\n/g, " ") // line continuations
    .replace(/`\r?\n/g, " ") // PowerShell continuations
    .replace(/["']/g, " ")
    .replace(/[ \t]+/g, " ")
    .toLowerCase();
  const segments = normalized.split(/\r?\n|;|&&|\|\||\|/).map((s) => s.replace(/^\s*(cd\s+\S+\s*)?/, "").trim()).filter(Boolean);
  const hits = [];
  for (const seg of segments) {
    if (WRAPPER.test(seg)) continue;
    for (const [re, why, extra] of RULES) {
      if (re.test(seg) && (!extra || extra(seg))) hits.push(why);
    }
  }
  return { allow: hits.length === 0, reasons: [...new Set(hits)] };
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    process.stderr.write("db-guard: could not parse hook input — blocking (fail closed)\n");
    process.exit(2);
  }
  const tool = input?.tool_name;
  if (tool !== "Bash" && tool !== "PowerShell") process.exit(0);
  const command = input?.tool_input?.command;
  if (typeof command !== "string") {
    process.stderr.write("db-guard: no command string — blocking (fail closed)\n");
    process.exit(2);
  }
  const { allow, reasons } = evaluate(command);
  if (allow) process.exit(0);
  process.stderr.write(
    "BLOCKED by Hospitality Core db-guard (post-2026-10-11 incident):\n  - " +
      reasons.join("\n  - ") +
      "\nUse the safety wrapper instead: npm run db:identify | db:migrate:status | db:migrate:deploy | db:migrate:diff | db:reset:disposable | db:test:prepare | db:snapshot | db:restore:verify\n" +
      "Anything else destructive needs the user's explicit approval in their own words.\n",
  );
  process.exit(2);
}

const self = realpathSync(fileURLToPath(import.meta.url));
let invoked = "";
try {
  invoked = process.argv[1] ? realpathSync(process.argv[1]) : "";
} catch {
  /* not a file path */
}
if (invoked === self) main();
