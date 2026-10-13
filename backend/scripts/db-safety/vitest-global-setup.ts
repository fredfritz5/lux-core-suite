// Vitest global setup: proves the integration-test target is the disposable
// test database before any test file runs. Refuses (throws) otherwise.
import {
  assertDestructiveAllowed,
  identityKey,
  loadConfig,
  resolveIdentity,
  sameDatabase,
  targetsFromEnv,
} from "./lib/core.js";

export default async function setup(): Promise<void> {
  const cfg = loadConfig();
  const targets = targetsFromEnv(cfg, process.env);
  const [dev, test, testApp, shadow] = await Promise.all([
    resolveIdentity("dev (DIRECT_DATABASE_URL)", targets.dev.url),
    resolveIdentity("test (TEST_DIRECT_DATABASE_URL)", targets.test.url),
    resolveIdentity("test app (TEST_DATABASE_URL)", targets.test.appUrl),
    resolveIdentity("shadow (SHADOW_DATABASE_URL)", targets.shadow.url),
  ]);
  // Tests create and delete rows freely, so the target must satisfy the
  // full destructive-operation rule set.
  assertDestructiveAllowed(targets.test, test, dev, [shadow], cfg, "vitest integration-test target");
  if (!sameDatabase(test, testApp)) {
    throw new Error(
      `TEST_DATABASE_URL (${identityKey(testApp) ?? testApp.error}) and TEST_DIRECT_DATABASE_URL (${identityKey(test)}) are different databases — refusing`,
    );
  }
  if (testApp.isSuperuser) throw new Error("TEST_DATABASE_URL must be the non-superuser app_user role (RLS must apply in tests) — refusing");
  console.log(`[db-safety] integration tests -> ${test.database} (${test.environment}, cluster ${test.systemIdentifier}); development cluster ${dev.systemIdentifier} untouched`);
}
