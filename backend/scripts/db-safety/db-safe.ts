// Hospitality Core — the ONLY sanctioned way to run Prisma migration commands,
// snapshots, resets and shadow-database workflows. See
// scripts/db-safety/README.md and lib/core.ts for the rules it enforces.
//
//   npx tsx scripts/db-safety/db-safe.ts <command> [options]   (or npm run db:*)
//
// Commands
//   identify                               resolve + classify every configured target, show aliasing
//   migrate:status   --target dev|test     read-only migration status (committed migrations)
//   migrate:deploy   --target dev|test     apply COMMITTED migrations (pre-deploy snapshot on dev)
//                    [--include-uncommitted]  also apply working-tree migrations (explicit opt-in)
//   migrate:diff     [--committed] [--output <file>]
//                                          SQL diff migrations -> schema using the verified disposable shadow DB
//   reset:disposable --target shadow|test  Prisma reset of a DISPOSABLE target + committed migrations
//   test:prepare                           = reset:disposable --target test
//   snapshot         [--target dev|test] [--label <label>]
//   snapshot:list
//   snapshot:prune   [--apply]             retention policy (dry run unless --apply)
//   restore:verify   [--snapshot <path>] [--keep]
//                                          restore latest (or given) snapshot into a scratch DB on the test cluster and compare

import dotenv from "dotenv";
import path from "node:path";
import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import {
  BACKEND_DIR,
  SafetyRefusal,
  applyPrune,
  assertDeployAllowed,
  assertDestructiveAllowed,
  assertKnownTarget,
  buildWorkspace,
  committedMigrationNames,
  createSnapshot,
  hardenMigrationHistory,
  identityKey,
  listSnapshots,
  loadConfig,
  planPrune,
  reapplyDisposableGrants,
  removeWorkspace,
  resolveIdentity,
  restoreVerify,
  runPrisma,
  sameCluster,
  sameDatabase,
  targetsFromEnv,
  workingTreeMigrationNames,
  type DbIdentity,
  type SafetyConfig,
  type TargetSpec,
} from "./lib/core.js";

dotenv.config({ path: path.join(BACKEND_DIR, ".env") });

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

interface Resolved {
  cfg: SafetyConfig;
  targets: Record<string, TargetSpec>;
  ids: Record<string, DbIdentity>;
}

async function resolveAll(): Promise<Resolved> {
  const cfg = loadConfig();
  const targets = targetsFromEnv(cfg, process.env);
  const ids: Record<string, DbIdentity> = {};
  for (const t of Object.values(targets)) {
    ids[t.name] = await resolveIdentity(`${t.name} (${t.urlEnv})`, t.url);
    if (t.appUrlEnv) ids[`${t.name}:app`] = await resolveIdentity(`${t.name} app (${t.appUrlEnv})`, t.appUrl);
  }
  return { cfg, targets, ids };
}

function othersThan(r: Resolved, name: string): DbIdentity[] {
  return Object.entries(r.ids)
    .filter(([k]) => k !== name && !k.startsWith(`${name}:`))
    .map(([, v]) => v);
}

function pickTarget(r: Resolved, allowed: string[], fallback?: string): TargetSpec {
  const name = arg("target") ?? fallback;
  if (!name || !allowed.includes(name)) throw new SafetyRefusal([`--target must be one of: ${allowed.join(", ")}`], "arguments");
  return r.targets[name];
}

/** Each configured app URL must reach the very same database as its migration URL. */
function assertAppUrlConsistent(r: Resolved, name: string): void {
  const t = r.targets[name];
  if (!t.appUrlEnv) return;
  const a = r.ids[`${name}:app`];
  const m = r.ids[name];
  if (!a.reachable || !sameDatabase(a, m)) {
    throw new SafetyRefusal(
      [`${t.appUrlEnv} and ${t.urlEnv} do not resolve to the same database (${identityKey(a) ?? a.error} vs ${identityKey(m) ?? m.error})`],
      "app/migrator URL consistency",
    );
  }
}

// Fail closed: only a genuinely absent _prisma_migrations table means "nothing
// applied". Any other error (connection, permission, engine start-up) aborts
// the command instead of being mistaken for an empty history.
async function appliedMigrations(url: string): Promise<string[]> {
  const client = new PrismaClient({ datasourceUrl: url, log: [] });
  try {
    const exists = await client.$queryRawUnsafe<Array<{ e: boolean }>>(
      `select to_regclass('public._prisma_migrations') is not null as e`,
    );
    if (!exists[0]?.e) return [];
    const rows = await client.$queryRawUnsafe<Array<{ n: string }>>(
      `select migration_name as n from public._prisma_migrations where finished_at is not null and rolled_back_at is null order by 1`,
    );
    return rows.map((x) => x.n);
  } finally {
    await client.$disconnect().catch(() => undefined);
  }
}

function printIdentity(id: DbIdentity): void {
  console.log(`  ${id.label}`);
  console.log(`    url:          ${id.redactedUrl}`);
  if (!id.reachable) {
    console.log(`    status:       UNREACHABLE — ${id.error}`);
    return;
  }
  console.log(`    database:     ${id.database}   user: ${id.currentUser}${id.isSuperuser ? " (SUPERUSER)" : ""}   server ${id.serverVersion}`);
  console.log(`    cluster id:   ${id.systemIdentifier ?? "unknown"}`);
  console.log(`    environment:  ${id.classified ? id.environment : `UNCLASSIFIED — ${id.error}`}`);
  if (id.classified) console.log(`    instance id:  ${id.instanceId}`);
}

async function cmdIdentify(r: Resolved): Promise<void> {
  console.log("Configured database targets (secrets redacted):");
  for (const id of Object.values(r.ids)) printIdentity(id);
  console.log("\nEquivalence (by server-reported identity, not URL text):");
  const entries = Object.values(r.ids).filter((x) => x.reachable);
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i];
      const b = entries[j];
      const rel = sameDatabase(a, b) ? "SAME DATABASE" : sameCluster(a, b) ? "same cluster, different database" : "independent";
      console.log(`  ${a.label}  <->  ${b.label}: ${rel}`);
    }
  }
  const problems: string[] = [];
  for (const t of Object.values(r.targets)) {
    try {
      assertKnownTarget(t, r.ids[t.name], r.cfg, "identify");
      if (t.appUrlEnv) assertAppUrlConsistent(r, t.name);
    } catch (e) {
      problems.push((e as Error).message);
    }
  }
  try {
    assertDestructiveAllowed(r.targets.shadow, r.ids.shadow, r.ids.dev, othersThan(r, "shadow"), r.cfg, "shadow eligibility");
  } catch (e) {
    problems.push((e as Error).message);
  }
  try {
    assertDestructiveAllowed(r.targets.test, r.ids.test, r.ids.dev, othersThan(r, "test"), r.cfg, "test eligibility");
  } catch (e) {
    problems.push((e as Error).message);
  }
  if (problems.length) {
    console.log("\nPROBLEMS:\n" + problems.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("\nAll targets classified as expected; shadow and test are disposable and isolated from development.");
  }
}

async function cmdStatus(r: Resolved): Promise<void> {
  const t = pickTarget(r, ["dev", "test"]);
  assertKnownTarget(t, r.ids[t.name], r.cfg, "migrate:status");
  const ws = buildWorkspace({ migrations: "committed", schema: "committed", withShadow: false });
  try {
    const applied = await appliedMigrations(t.url!);
    const committed = ws.migrationNames;
    const pending = committed.filter((m) => !applied.includes(m));
    const unknown = applied.filter((m) => !committed.includes(m));
    const uncommittedLocal = workingTreeMigrationNames().filter((m) => !committed.includes(m));
    console.log(`${t.name}: ${r.ids[t.name].database} (${r.ids[t.name].environment})`);
    console.log(`  committed migrations (git HEAD): ${committed.length}`);
    console.log(`  applied in database:            ${applied.length}`);
    console.log(`  pending (committed, not applied): ${pending.length}${pending.length ? "\n    " + pending.join("\n    ") : ""}`);
    console.log(`  applied but NOT committed:        ${unknown.length}${unknown.length ? "\n    " + unknown.join("\n    ") : ""}`);
    console.log(`  uncommitted in working tree (never auto-applied): ${uncommittedLocal.length}${uncommittedLocal.length ? "\n    " + uncommittedLocal.join("\n    ") : ""}`);
    const p = runPrisma(ws, ["migrate", "status", "--schema", ws.schemaPath], { target: t.url! }, { capture: true });
    console.log("\nprisma migrate status:\n" + (p.stdout + p.stderr).trim().split("\n").slice(-4).join("\n"));
    if (unknown.length) process.exitCode = 1;
  } finally {
    removeWorkspace(ws);
  }
}

async function cmdDeploy(r: Resolved): Promise<void> {
  const t = pickTarget(r, ["dev", "test"]);
  const id = r.ids[t.name];
  assertDeployAllowed(t, id, othersThan(r, t.name), r.cfg, "migrate:deploy");
  assertAppUrlConsistent(r, t.name);
  if (id.isSuperuser) throw new SafetyRefusal([`${t.urlEnv} is a superuser connection — migrations must run as the dedicated migrator role`], "migrate:deploy");
  const includeUncommitted = flag("include-uncommitted");
  const ws = buildWorkspace({ migrations: includeUncommitted ? "working" : "committed", schema: includeUncommitted ? "working" : "committed", withShadow: false });
  try {
    const applied = await appliedMigrations(t.url!);
    const unknown = applied.filter((m) => !ws.migrationNames.includes(m));
    if (unknown.length) {
      throw new SafetyRefusal([`database has applied migrations not present in the deploy set: ${unknown.join(", ")}`], "migrate:deploy");
    }
    const pending = ws.migrationNames.filter((m) => !applied.includes(m));
    const committed = committedMigrationNames();
    const uncommittedPending = pending.filter((m) => !committed.includes(m));
    console.log(`Deploying to ${t.name} = ${id.database} (${id.environment}) from ${ws.source}`);
    console.log(`  already applied: ${applied.length}; pending: ${pending.length}`);
    if (uncommittedPending.length) console.log(`  INCLUDING UNCOMMITTED: ${uncommittedPending.join(", ")}`);
    if (!pending.length) {
      await hardenMigrationHistory(t.url!);
      console.log("  nothing to apply (migration-history privileges re-checked).");
      return;
    }
    if (r.cfg.environmentClasses[id.environment!]?.snapshotBeforeDeploy) {
      const meta = await createSnapshot(t, id, r.cfg, "pre-deploy");
      console.log(`  pre-deploy snapshot: ${meta.file} (${meta.bytes} bytes, sha256 ${meta.sha256.slice(0, 16)}…)`);
    }
    const p = runPrisma(ws, ["migrate", "deploy", "--schema", ws.schemaPath], { target: t.url! });
    if (p.status !== 0) throw new Error(`prisma migrate deploy failed (exit ${p.status})`);
    await hardenMigrationHistory(t.url!);
    console.log("  app_user access to _prisma_migrations revoked (runtime role cannot rewrite migration history).");
  } finally {
    removeWorkspace(ws);
  }
}

async function cmdDiff(r: Resolved): Promise<void> {
  const shadow = r.targets.shadow;
  assertDestructiveAllowed(shadow, r.ids.shadow, r.ids.dev, othersThan(r, "shadow"), r.cfg, "migrate:diff shadow");
  const committed = flag("committed");
  const ws = buildWorkspace({ migrations: committed ? "committed" : "working", schema: committed ? "committed" : "working", withShadow: true });
  try {
    const args = [
      "migrate", "diff",
      "--from-migrations", ws.migrationsDir,
      "--to-schema-datamodel", ws.schemaPath,
      "--shadow-database-url", shadow.url!,
      "--script",
    ];
    const p = runPrisma(ws, args, { target: shadow.url!, shadow: shadow.url! }, { capture: true });
    if (p.status !== 0) throw new Error(`prisma migrate diff failed (exit ${p.status}): ${p.stderr.trim()}`);
    await reapplyDisposableGrants(shadow.url!, r.ids.shadow.currentUser!);
    const out = arg("output");
    if (out) {
      fs.writeFileSync(path.resolve(out), p.stdout);
      console.error(`diff (${ws.source}) written to ${path.resolve(out)}`);
    } else {
      process.stdout.write(p.stdout);
    }
  } finally {
    removeWorkspace(ws);
  }
}

async function cmdResetDisposable(r: Resolved, forced?: string): Promise<void> {
  const t = pickTarget(r, ["shadow", "test"], forced);
  const id = r.ids[t.name];
  assertDestructiveAllowed(t, id, r.ids.dev, othersThan(r, t.name), r.cfg, `reset:disposable ${t.name}`);
  const ws = buildWorkspace({ migrations: "committed", schema: "committed", withShadow: false });
  try {
    console.log(`Resetting DISPOSABLE ${t.name} = ${id.database} (${id.environment}) and applying ${ws.migrationNames.length} committed migrations`);
    const p = runPrisma(ws, ["migrate", "reset", "--force", "--skip-generate", "--skip-seed", "--schema", ws.schemaPath], { target: t.url! });
    if (p.status !== 0) throw new Error(`prisma migrate reset failed (exit ${p.status})`);
    await reapplyDisposableGrants(t.url!, id.currentUser!);
    await hardenMigrationHistory(t.url!);
    console.log("  app_user schema privileges re-applied.");
  } finally {
    removeWorkspace(ws);
  }
}

async function cmdSnapshot(r: Resolved): Promise<void> {
  const t = pickTarget(r, ["dev", "test"], "dev");
  const meta = await createSnapshot(t, r.ids[t.name], r.cfg, arg("label") ?? "manual");
  console.log(JSON.stringify({ ...meta, facts: { ...meta.facts, rowCounts: `${Object.keys(meta.facts.rowCounts).length} tables` } }, null, 2));
}

function cmdSnapshotList(cfg: SafetyConfig): void {
  for (const s of listSnapshots(cfg)) {
    const rows = Object.values(s.meta.facts.rowCounts).reduce((a, b) => a + b, 0);
    console.log(`${s.meta.createdAt}  ${s.meta.database}  ${s.meta.label.padEnd(16)} ${String(s.meta.bytes).padStart(10)} B  rows=${rows}  migrations=${s.meta.facts.migrations.length}  ${s.dump}`);
  }
}

function cmdPrune(cfg: SafetyConfig): void {
  const { keep, remove } = planPrune(cfg);
  console.log(`retention: keep label '${cfg.snapshotRetention.keepLabelPrefix}*', anything < ${cfg.snapshotRetention.keepAllYoungerThanDays} days, newest ${cfg.snapshotRetention.keepNewestPerDatabase} per database`);
  console.log(`keep ${keep.length}, remove ${remove.length}`);
  for (const s of remove) console.log(`  remove ${s.dump}`);
  if (flag("apply")) {
    applyPrune(cfg, remove);
    console.log("applied.");
  } else if (remove.length) {
    console.log("(dry run — pass --apply to delete)");
  }
}

async function cmdRestoreVerify(r: Resolved): Promise<void> {
  const given = arg("snapshot");
  const all = listSnapshots(r.cfg);
  const snap = given ? all.find((s) => path.resolve(s.dump) === path.resolve(given)) : all.find((s) => s.meta.environment === "development") ?? all[0];
  if (!snap) throw new Error("no snapshot found (run npm run db:snapshot first)");
  const rep = await restoreVerify(snap, r.targets.test, r.ids.test, r.ids.dev, othersThan(r, "test"), r.cfg, { keep: flag("keep") });
  const brief = (x: typeof rep.expected) => ({ ...x, migrations: `${x.migrations.length} (name|checksum compared individually)` });
  console.log(JSON.stringify({ ...rep, expected: brief(rep.expected), restored: brief(rep.restored) }, null, 2));
  if (!rep.ok) process.exitCode = 1;
}

async function main(): Promise<void> {
  const cmd = process.argv[2];
  if (cmd === "snapshot:list") return cmdSnapshotList(loadConfig());
  if (cmd === "snapshot:prune") return cmdPrune(loadConfig());
  const r = await resolveAll();
  switch (cmd) {
    case "identify":
      return cmdIdentify(r);
    case "migrate:status":
      return cmdStatus(r);
    case "migrate:deploy":
      return cmdDeploy(r);
    case "migrate:diff":
      return cmdDiff(r);
    case "reset:disposable":
      return cmdResetDisposable(r);
    case "test:prepare":
      return cmdResetDisposable(r, "test");
    case "snapshot":
      return cmdSnapshot(r);
    case "restore:verify":
      return cmdRestoreVerify(r);
    default:
      console.error("unknown command; see header of scripts/db-safety/db-safe.ts");
      process.exitCode = 2;
  }
}

main().catch((e) => {
  console.error(e instanceof SafetyRefusal ? e.message : `ERROR: ${(e as Error).message}`);
  process.exitCode = e instanceof SafetyRefusal ? 3 : 1;
});
