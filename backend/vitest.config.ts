// Integration tests run against the SEPARATE disposable test database
// (hc-test-postgres :5439, hospitality_core_test), never the development
// database. Before 2026-10-13 the real-database security suites used
// DATABASE_URL from .env — i.e. the dev DB itself.
//
// Fail closed: if TEST_DATABASE_URL / TEST_DIRECT_DATABASE_URL are missing,
// vitest refuses to start; the global setup then verifies, by server-reported
// identity, that the target is classified 'disposable-test' and lives on a
// different cluster from the development database.
import "dotenv/config";
import { defineConfig } from "vitest/config";

const testUrl = process.env.TEST_DATABASE_URL;
const testDirectUrl = process.env.TEST_DIRECT_DATABASE_URL;
if (!testUrl || !testDirectUrl) {
  throw new Error(
    "TEST_DATABASE_URL and TEST_DIRECT_DATABASE_URL must be set (backend/.env). Tests never fall back to the development database.",
  );
}

export default defineConfig({
  test: {
    globalSetup: ["./scripts/db-safety/vitest-global-setup.ts"],
    env: {
      DATABASE_URL: testUrl,
      DIRECT_DATABASE_URL: testDirectUrl,
    },
  },
});
