// Integration tests run against the SEPARATE disposable test database
// (hc-test-postgres :5439, hospitality_core_test), never the development
// database. Before 2026-10-13 the real-database security suites used
// DATABASE_URL from .env — i.e. the dev DB itself.
//
// Fail closed: if TEST_DATABASE_URL / TEST_DIRECT_DATABASE_URL are missing,
// vitest refuses to start; the global setup then verifies, by server-reported
// identity, that the target is classified 'disposable-test' and lives on a
// different cluster from the development database.
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The isolated worktree's .env is deliberately test-only: its DATABASE_URL
// and DIRECT_DATABASE_URL both point at the disposable test cluster. Loading
// the whole file here would overwrite the shell's development URLs before
// vitest-global-setup can compare the two cluster identities. Load only the
// test and shadow endpoints; leave dev URLs untouched for the safety guard.
const configDir = path.dirname(fileURLToPath(import.meta.url));
const fileEnv = dotenv.parse(fs.readFileSync(path.join(configDir, ".env")));
for (const key of ["TEST_DATABASE_URL", "TEST_DIRECT_DATABASE_URL", "SHADOW_DATABASE_URL"]) {
  if (!process.env[key] && fileEnv[key]) process.env[key] = fileEnv[key];
}

const testUrl = process.env.TEST_DATABASE_URL;
const testDirectUrl = process.env.TEST_DIRECT_DATABASE_URL;
if (!testUrl || !testDirectUrl) {
  throw new Error(
    "TEST_DATABASE_URL and TEST_DIRECT_DATABASE_URL must be set (backend/.env). Tests never fall back to the development database.",
  );
}

export default defineConfig({
  test: {
    // Real-database suites seed whole tenants (roles, permissions, users, sessions) in beforeAll. On a loaded or slow
    // machine that exceeds vitest's 10 s default (seen in the Phase 2 full-suite runs: only the setup hook timed out, the
    // same suites pass alone). A generous bound removes that false failure without hiding real hangs.
    hookTimeout: 90_000,
    // Same reasoning for individual tests on a loaded machine: a 5 s default produced false failures in suites that pass alone.
    testTimeout: 30_000,
    globalSetup: ["./scripts/db-safety/vitest-global-setup.ts"],
    // Keep the parent process' configured dev URLs intact while globalSetup
    // verifies that TEST_* resolves to a distinct disposable cluster. Only
    // after that guard passes do worker setup files route Prisma clients to
    // the test endpoints.
    setupFiles: ["./scripts/db-safety/vitest-worker-env.ts"],
  },
});
