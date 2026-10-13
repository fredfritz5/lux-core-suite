// Hospitality Core — db-safety self-test.
//
// Runs ONLY against three brand-new throwaway Postgres containers that it
// creates itself (tmpfs data dirs, no Docker volumes, random credentials):
//   hc-selftest-dev     :5446  hospitality_core_dev     classified 'development' (stand-in for the real dev DB)
//   hc-selftest-shadow  :5447  hospitality_core_shadow  'disposable-shadow'
//   hc-selftest-test    :5448  hospitality_core_test    'disposable-test'
// It never reads backend/.env URLs and never connects to any other database.
// At the end it removes exactly those three containers and verifies that the
// machine's Docker volume list is unchanged.
//
//   npx tsx scripts/db-safety/selftest.ts      (npm run db:safety:selftest)

import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BACKEND_DIR,
  SafetyRefusal,
  assertDeployAllowed,
  assertDestructiveAllowed,
  identityKey,
  loadConfig,
  resolveIdentity,
  type DbIdentity,
  type SafetyConfig,
  type TargetSpec,
} from "./lib/core.js";

const PORTS = { dev: 5446, shadow: 5447, test: 5448 } as const;
const NAMES = { dev: "hc-selftest-dev", shadow: "hc-selftest-shadow", test: "hc-selftest-test" } as const;
const DBS = { dev: "hospitality_core_dev", shadow: "hospitality_core_shadow", test: "hospitality_core_test" } as const;
const ENVS = { dev: "development", shadow: "disposable-shadow", test: "disposable-test" } as const;
const MIGRATORS = { dev: "hc_migrator", shadow: "hc_shadow", test: "hc_test_migrator" } as const;
type K = keyof typeof PORTS;

const pw = () => crypto.randomBytes(18).toString("base64url");
const creds = {
  dev: { su: pw(), mig: pw(), app: pw() },
  shadow: { su: pw(), mig: pw(), app: pw() },
  test: { su: pw(), mig: pw(), app: pw() },
};
const secrets = Object.values(creds).flatMap((c) => Object.values(c));
const scrub = (s: string) => secrets.reduce((acc, x) => acc.split(x).join("***"), s);

const url = (k: K, user: string, password: string, host = "127.0.0.1", db: string = DBS[k], extra = "") =>
  `postgresql://${user}:${password}@${host}:${PORTS[k]}/${db}${extra}`;
const MIG = (k: K) => url(k, MIGRATORS[k], creds[k].mig);
const APP = (k: K) => url(k, "app_user", creds[k].app);
const SU = (k: K, db: string = DBS[k]) => url(k, "postgres", creds[k].su, "127.0.0.1", db);

const results: Array<{ name: string; ok: boolean; detail: string }> = [];
function record(name: string, ok: boolean, detail = ""): void {
  results.push({ name, ok, detail: scrub(detail) });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  — ${scrub(detail).split("\n")[0].slice(0, 220)}` : ""}`);
}

function sh(cmd: string, args: string[], input?: string) {
  const r = spawnSync(cmd, args, { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status ?? 1, out: (r.stdout ?? "") + (r.stderr ?? "") };
}
function psqlIn(container: string, db: string, sql: string, user = "postgres") {
  return sh("docker", ["exec", "-i", container, "psql", "-U", user, "-d", db, "-v", "ON_ERROR_STOP=1", "-AtX", "-f", "-"], sql);
}

function volumes(): string[] {
  return sh("docker", ["volume", "ls", "-q"]).out.split("\n").map((s) => s.trim()).filter(Boolean).sort();
}

function startCluster(k: K): void {
  sh("docker", ["rm", "-f", NAMES[k]]);
  const r = sh("docker", [
    "run", "-d", "--name", NAMES[k],
    "-p", `127.0.0.1:${PORTS[k]}:5432`,
    "--tmpfs", "/var/lib/postgresql/data:rw",
    "-e", `POSTGRES_PASSWORD=${creds[k].su}`,
    "-e", `HC_DB_NAME=${DBS[k]}`,
    "-e", `HC_ENVIRONMENT=${ENVS[k]}`,
    "-e", `HC_MIGRATOR_ROLE=${MIGRATORS[k]}`,
    "-e", `HC_MIGRATOR_PASSWORD=${creds[k].mig}`,
    "-e", `HC_APP_USER_PASSWORD=${creds[k].app}`,
    "-v", `${path.join(BACKEND_DIR, "docker", "init-hc")}:/docker-entrypoint-initdb.d:ro`,
    "postgres:16",
  ]);
  if (r.status !== 0) throw new Error(`could not start ${NAMES[k]}: ${scrub(r.out)}`);
}

async function waitReady(k: K): Promise<void> {
  for (let i = 0; i < 90; i++) {
    const logs = sh("docker", ["logs", NAMES[k]]).out;
    if ((logs.match(/ready to accept connections/g) ?? []).length >= 2 && psqlIn(NAMES[k], DBS[k], "select 1 from hc_safety.database_identity;").status === 0) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${NAMES[k]} did not become ready`);
}

const FINGERPRINT_SQL = `select (select count(*) from public.tenants) || '|' || (select count(*) from public._prisma_migrations) || '|' || (select count(*) from pg_tables where schemaname = 'public');`;
const fingerprint = () => psqlIn(NAMES.dev, DBS.dev, FINGERPRINT_SQL).out.trim();

// ------------------------------------------------------------------ wrapper CLI runner

let cfgPath = "";
let snapDir = "";
function cli(cmd: string, args: string[] = [], overrides: Partial<Record<string, string>> = {}) {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!/^(DATABASE_URL|DIRECT_DATABASE_URL|SHADOW_DATABASE_URL|TEST_DATABASE_URL|TEST_DIRECT_DATABASE_URL|HC_.*|PG.*)$/.test(k)) env[k] = v;
  }
  // Every URL the wrapper could read is set explicitly here, so the real
  // backend/.env (loaded by db-safe.ts via dotenv, which never overrides
  // already-set variables) cannot contribute a single value.
  Object.assign(env, {
    DIRECT_DATABASE_URL: MIG("dev"),
    DATABASE_URL: APP("dev"),
    SHADOW_DATABASE_URL: MIG("shadow"),
    TEST_DIRECT_DATABASE_URL: MIG("test"),
    TEST_DATABASE_URL: APP("test"),
    HC_DB_SAFETY_CONFIG: cfgPath,
    ...overrides,
  });
  const r = spawnSync(process.execPath, [path.join(BACKEND_DIR, "node_modules", "tsx", "dist", "cli.mjs"), path.join(BACKEND_DIR, "scripts", "db-safety", "db-safe.ts"), cmd, ...args], {
    cwd: BACKEND_DIR,
    env,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  return { status: r.status ?? 1, out: scrub((r.stdout ?? "") + (r.stderr ?? "")) };
}

function spec(cfg: SafetyConfig, name: "dev" | "shadow" | "test", u: string): TargetSpec {
  const t = cfg.targets[name];
  return { ...t, name, url: u };
}

function expectRefusal(name: string, fn: () => void, mustContain?: RegExp): void {
  try {
    fn();
    record(name, false, "was ALLOWED");
  } catch (e) {
    const msg = (e as Error).message;
    const ok = e instanceof SafetyRefusal && (!mustContain || mustContain.test(msg));
    record(name, ok, msg.replace(/\s+/g, " "));
  }
}
function expectAllowed(name: string, fn: () => void): void {
  try {
    fn();
    record(name, true);
  } catch (e) {
    record(name, false, (e as Error).message);
  }
}

// ------------------------------------------------------------------ main

async function main(): Promise<void> {
  const volsBefore = volumes();
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "hc-db-safety-selftest-"));
  snapDir = path.join(work, "snapshots");
  const base = JSON.parse(fs.readFileSync(path.join(BACKEND_DIR, "scripts", "db-safety", "db-targets.json"), "utf8"));
  base.targets.dev.container = NAMES.dev;
  base.targets.shadow.container = NAMES.shadow;
  base.targets.test.container = NAMES.test;
  base.snapshotDir = snapDir;
  cfgPath = path.join(work, "db-targets.selftest.json");
  fs.writeFileSync(cfgPath, JSON.stringify(base, null, 2));
  process.env.HC_DB_SAFETY_CONFIG = cfgPath;
  const cfg = loadConfig();

  try {
    console.log("Starting throwaway clusters…");
    for (const k of ["dev", "shadow", "test"] as K[]) startCluster(k);
    for (const k of ["dev", "shadow", "test"] as K[]) await waitReady(k);

    // ---------------- 1. identity & aliasing (in-process, no writes)
    const dev = await resolveIdentity("dev", MIG("dev"));
    record("dev stand-in classified as development", dev.classified && dev.environment === "development", `${identityKey(dev)}`);
    const aliases: Array<[string, string]> = [
      ["localhost instead of 127.0.0.1", url("dev", MIGRATORS.dev, creds.dev.mig, "localhost")],
      ["upper-case host", url("dev", MIGRATORS.dev, creds.dev.mig, "LOCALHOST")],
      ["different user (app_user)", APP("dev")],
      ["superuser URL (the incident shape)", SU("dev")],
      ["extra query params", url("dev", MIGRATORS.dev, creds.dev.mig, "127.0.0.1", DBS.dev, "?schema=public&sslmode=disable&application_name=x")],
      ["percent-encoded database name", url("dev", MIGRATORS.dev, creds.dev.mig, "127.0.0.1", "hospitality%5Fcore%5Fdev")],
    ];
    const shadowId = await resolveIdentity("shadow", MIG("shadow"));
    const testId = await resolveIdentity("test", MIG("test"));
    for (const [label, u] of aliases) {
      const id = await resolveIdentity(`alias: ${label}`, u);
      if (!id.reachable) {
        record(`alias '${label}' — unreachable, so refused (fail closed)`, true, id.error ?? "");
      } else {
        record(`alias '${label}' resolves to the SAME identity as dev`, identityKey(id) === identityKey(dev), `${identityKey(id)}`);
      }
      expectRefusal(
        `shadow = dev via ${label} is REFUSED`,
        () => assertDestructiveAllowed(spec(cfg, "shadow", u), id, dev, [testId], cfg, "selftest"),
        id.reachable ? /DEVELOPMENT DATABASE ITSELF|SAME CLUSTER|SUPERUSER|development/ : /not reachable/,
      );
    }

    // shadow-marked database living on the DEV cluster
    psqlIn(NAMES.dev, "postgres", `CREATE DATABASE hospitality_core_shadow;`);
    psqlIn(
      NAMES.dev,
      DBS.shadow,
      `CREATE SCHEMA hc_safety; CREATE TABLE hc_safety.database_identity (singleton boolean PRIMARY KEY DEFAULT true, environment text, database_name text, instance_id uuid DEFAULT gen_random_uuid(), created_at timestamptz DEFAULT now());
       INSERT INTO hc_safety.database_identity (environment, database_name) VALUES ('disposable-shadow','hospitality_core_shadow');
       CREATE FUNCTION hc_safety.cluster_system_identifier() RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT system_identifier::text FROM pg_control_system() $$;
       CREATE ROLE fake_shadow LOGIN PASSWORD 'fake_shadow_selftest_only';
       GRANT CONNECT ON DATABASE hospitality_core_shadow TO fake_shadow; GRANT USAGE ON SCHEMA hc_safety TO fake_shadow;
       GRANT SELECT ON hc_safety.database_identity TO fake_shadow; GRANT EXECUTE ON FUNCTION hc_safety.cluster_system_identifier() TO fake_shadow;`,
    );
    const sameClusterUrl = url("dev", "fake_shadow", "fake_shadow_selftest_only", "127.0.0.1", DBS.shadow);
    const sameClusterId = await resolveIdentity("shadow on dev cluster", sameClusterUrl);
    expectRefusal("shadow-labelled DB on the SAME CLUSTER as dev is REFUSED", () => assertDestructiveAllowed(spec(cfg, "shadow", sameClusterUrl), sameClusterId, dev, [testId], cfg, "selftest"), /SAME CLUSTER/);

    const unclassifiedUrl = SU("shadow", "postgres");
    const unclassified = await resolveIdentity("unclassified", unclassifiedUrl);
    expectRefusal("UNCLASSIFIED database (no hc_safety marker) is REFUSED", () => assertDestructiveAllowed(spec(cfg, "shadow", unclassifiedUrl), unclassified, dev, [], cfg, "selftest"), /UNCLASSIFIED/);

    const deadUrl = url("shadow", "hc_shadow", "x", "127.0.0.1").replace(`:${PORTS.shadow}/`, ":5449/");
    const dead = await resolveIdentity("unreachable", deadUrl);
    expectRefusal("UNREACHABLE shadow is REFUSED", () => assertDestructiveAllowed(spec(cfg, "shadow", deadUrl), dead, dev, [], cfg, "selftest"), /not reachable/);

    const badPwUrl = url("shadow", MIGRATORS.shadow, "wrong-password");
    const badPw = await resolveIdentity("bad password", badPwUrl);
    expectRefusal("shadow with WRONG PASSWORD is REFUSED", () => assertDestructiveAllowed(spec(cfg, "shadow", badPwUrl), badPw, dev, [], cfg, "selftest"), /not reachable/);

    const devDead = await resolveIdentity("dev unreachable", deadUrl);
    expectRefusal("valid shadow but dev identity UNKNOWN is REFUSED", () => assertDestructiveAllowed(spec(cfg, "shadow", MIG("shadow")), shadowId, devDead, [testId], cfg, "selftest"), /could not be established/);

    expectAllowed("correctly configured disposable shadow is ALLOWED", () => assertDestructiveAllowed(spec(cfg, "shadow", MIG("shadow")), shadowId, dev, [testId], cfg, "selftest"));
    expectAllowed("correctly configured disposable test is ALLOWED", () => assertDestructiveAllowed(spec(cfg, "test", MIG("test")), testId, dev, [shadowId], cfg, "selftest"));
    expectRefusal("test target pointed at the SHADOW cluster is REFUSED", () => assertDestructiveAllowed(spec(cfg, "test", MIG("shadow")), shadowId, dev, [shadowId], cfg, "selftest"), /environment|shares a cluster/);
    expectRefusal("migrate deploy to a disposable-shadow DB is REFUSED", () => assertDeployAllowed(spec(cfg, "shadow", MIG("shadow")), shadowId, [dev, testId], cfg, "selftest"), /does not permit migrate deploy/);
    expectAllowed("migrate deploy to the development stand-in passes the identity rules", () => assertDeployAllowed(spec(cfg, "dev", MIG("dev")), dev, [shadowId, testId], cfg, "selftest"));
    const devAsShadowSpec = spec(cfg, "shadow", MIG("dev"));
    expectRefusal("destructive op on a 'development'-classified DB is REFUSED even if config claimed otherwise", () => {
      const lax = JSON.parse(JSON.stringify(cfg)) as SafetyConfig;
      lax.environmentClasses.development.destructive = true; // config tampering is not enough
      devAsShadowSpec.expectedEnvironment = "development";
      devAsShadowSpec.expectedDatabase = DBS.dev;
      assertDestructiveAllowed(devAsShadowSpec, dev, { ...shadowId, label: "other" }, [], lax, "selftest");
    }, /does not permit destructive|protected database name/);

    // copied database carrying another DB's marker
    psqlIn(NAMES.shadow, "postgres", `CREATE DATABASE hospitality_core_shadow_copy TEMPLATE hospitality_core_shadow; GRANT CONNECT ON DATABASE hospitality_core_shadow_copy TO hc_shadow;`);
    const copyUrl = url("shadow", MIGRATORS.shadow, creds.shadow.mig, "127.0.0.1", "hospitality_core_shadow_copy");
    const copyId = await resolveIdentity("copied marker", copyUrl);
    expectRefusal("DB carrying a COPIED identity marker is REFUSED", () => assertDestructiveAllowed(spec(cfg, "shadow", copyUrl), copyId, dev, [], cfg, "selftest"), /identity marker belongs to/);
    psqlIn(NAMES.shadow, "postgres", `DROP DATABASE hospitality_core_shadow_copy;`);

    // ---------------- 2. credential/role separation (data layer)
    const crossAuth = await resolveIdentity("shadow creds against dev cluster", url("dev", MIGRATORS.shadow, creds.shadow.mig));
    record("shadow credentials CANNOT authenticate to the dev cluster", !crossAuth.reachable, crossAuth.error ?? "connected!");
    const testCrossAuth = await resolveIdentity("test creds against dev cluster", url("dev", MIGRATORS.test, creds.test.mig));
    record("test credentials CANNOT authenticate to the dev cluster", !testCrossAuth.reachable, testCrossAuth.error ?? "connected!");
    const roles = psqlIn(NAMES.dev, DBS.dev, `select string_agg(rolname||':super='||rolsuper||':bypassrls='||rolbypassrls||':createdb='||rolcreatedb, ' ') from pg_roles where rolname in ('hc_migrator','app_user');`).out.trim();
    record("dev roles: migrator & app_user are non-superusers; only migrator bypasses RLS", /app_user:super=false:bypassrls=false/.test(roles) && /hc_migrator:super=false:bypassrls=true:createdb=false/.test(roles), roles);

    // ---------------- 3. real operations through the wrapper CLI
    let r = cli("identify");
    record("wrapper identify on stand-ins exits 0", r.status === 0, r.out.split("\n").slice(-1)[0]);

    r = cli("migrate:deploy", ["--target", "dev"]);
    record("wrapper migrate:deploy --target dev applies committed migrations", r.status === 0 && /have been applied|successfully applied|nothing to apply/i.test(r.out), `exit ${r.status} | ` + r.out.split("\n").filter((l) => /pending|snapshot|applied/i.test(l)).join(" | "));
    psqlIn(NAMES.dev, DBS.dev, `insert into public.tenants (id, name, slug, email) values ('selftest-a','A','selftest-a','a@example.test'), ('selftest-b','B','selftest-b','b@example.test');`);
    const fp0 = fingerprint();
    record("dev stand-in sentinel fingerprint (tenants|migrations|tables)", /^2\|\d+\|\d+$/.test(fp0), fp0);

    r = cli("migrate:status", ["--target", "dev"]);
    record("wrapper migrate:status --target dev", r.status === 0 && /pending \(committed, not applied\): 0/.test(r.out), `exit ${r.status} | ` + r.out.split("\n").filter((l) => /committed|applied|uncommitted/.test(l)).join(" | "));

    r = cli("test:prepare");
    record("wrapper test:prepare resets + migrates the disposable test DB", r.status === 0, r.out.split("\n").filter((l) => /Resetting|privileges|applied/.test(l)).join(" | "));
    r = cli("reset:disposable", ["--target", "shadow"]);
    record("wrapper reset:disposable --target shadow", r.status === 0, r.out.split("\n").filter((l) => /Resetting|privileges/.test(l)).join(" | "));
    r = cli("migrate:diff", ["--committed"]);
    record("wrapper migrate:diff --committed runs on the verified shadow", r.status === 0, `${r.out.length} bytes of SQL`);
    record("dev stand-in unchanged after shadow/test operations", fingerprint() === fp0, fingerprint());

    r = cli("reset:disposable", ["--target", "dev"]);
    record("wrapper reset:disposable --target dev is REFUSED", r.status !== 0 && /--target must be one of/.test(r.out), r.out.trim().split("\n")[0]);
    for (const [label, u] of [
      ["dev migrator URL", MIG("dev")],
      ["dev via localhost", url("dev", MIGRATORS.dev, creds.dev.mig, "localhost")],
      ["dev superuser URL (incident)", SU("dev")],
    ] as const) {
      r = cli("migrate:diff", ["--committed"], { SHADOW_DATABASE_URL: u });
      record(`wrapper migrate:diff with SHADOW_DATABASE_URL = ${label} is REFUSED`, r.status === 3, r.out.replace(/\s+/g, " ").slice(0, 200));
      r = cli("reset:disposable", ["--target", "shadow"], { SHADOW_DATABASE_URL: u });
      record(`wrapper reset:disposable shadow with SHADOW_DATABASE_URL = ${label} is REFUSED`, r.status === 3, r.out.replace(/\s+/g, " ").slice(0, 200));
      r = cli("test:prepare", [], { TEST_DIRECT_DATABASE_URL: u });
      record(`wrapper test:prepare with TEST_DIRECT_DATABASE_URL = ${label} is REFUSED`, r.status === 3, r.out.replace(/\s+/g, " ").slice(0, 200));
    }
    r = cli("migrate:deploy", ["--target", "dev"], { DIRECT_DATABASE_URL: SU("dev") });
    record("wrapper migrate:deploy with a SUPERUSER migrator URL is REFUSED", r.status === 3, r.out.replace(/\s+/g, " ").slice(0, 200));
    r = cli("migrate:deploy", ["--target", "dev"], { DATABASE_URL: APP("test") });
    record("wrapper migrate:deploy with app URL and migrator URL on different DBs is REFUSED", r.status === 3, r.out.replace(/\s+/g, " ").slice(0, 200));
    record("dev stand-in unchanged after all refused commands", fingerprint() === fp0, fingerprint());

    // ---------------- 4. snapshot + restore verification
    r = cli("snapshot", ["--target", "dev", "--label", "selftest"]);
    record("wrapper snapshot --target dev (pg_dump)", r.status === 0 && /"sha256"/.test(r.out), (r.out.match(/"bytes": \d+/) ?? [""])[0]);
    r = cli("restore:verify");
    const rv = (() => {
      try {
        return JSON.parse(r.out.slice(r.out.indexOf("{")));
      } catch {
        return null;
      }
    })();
    record(
      "wrapper restore:verify restores into a scratch DB on the TEST cluster and matches",
      r.status === 0 && rv?.ok === true && rv?.dropped === true,
      rv ? `tables ${rv.restored.tables}/${rv.expected.tables}, rows ${rv.restored.totalRows}/${rv.expected.totalRows}, migrations match=${rv.migrationsMatch}, rls match=${rv.rlsMatch}, scratch dropped=${rv.dropped}` : r.out.slice(0, 300),
    );
    const leftovers = psqlIn(NAMES.test, "postgres", `select count(*) from pg_database where datname like 'hc_restore_check_%';`).out.trim();
    record("no scratch restore databases left behind", leftovers === "0", leftovers);
    r = cli("restore:verify", [], { TEST_DIRECT_DATABASE_URL: MIG("dev") });
    record("restore:verify into the DEV cluster is REFUSED", r.status === 3, r.out.replace(/\s+/g, " ").slice(0, 200));

    // retention plan (synthetic metadata in the throwaway snapshot dir)
    const realSnaps = fs.readdirSync(path.join(snapDir, DBS.dev)).filter((f) => f.endsWith(".json"));
    const realSnap = realSnaps[0];
    const meta = JSON.parse(fs.readFileSync(path.join(snapDir, DBS.dev, realSnap), "utf8"));
    for (let i = 0; i < 14; i++) {
      const created = new Date(Date.now() - (20 + i) * 86_400_000).toISOString();
      const label = i === 13 ? "keep-baseline" : "old";
      const f = `synthetic-${i}`;
      fs.writeFileSync(path.join(snapDir, DBS.dev, `${f}.json`), JSON.stringify({ ...meta, file: `${f}.dump`, createdAt: created, label }));
      fs.writeFileSync(path.join(snapDir, DBS.dev, `${f}.dump`), "x");
    }
    // Real snapshots are minutes old (kept by age); synthetic ones are 20-33
    // days old, so only newest-10 and the 'keep-' label can keep them.
    const total = realSnaps.length + 14;
    const expectKeep = 10 + 1; // newest 10 overall + the 'keep-baseline' (oldest)
    const expectRemove = total - expectKeep;
    r = cli("snapshot:prune");
    const m = r.out.match(/keep (\d+), remove (\d+)/);
    record(`retention: ${total} snapshots -> keep ${expectKeep} (newest 10 + 'keep-' label), remove ${expectRemove} (dry run)`, !!m && Number(m[1]) === expectKeep && Number(m[2]) === expectRemove, m?.[0] ?? r.out);
    r = cli("snapshot:prune", ["--apply"]);
    const remaining = fs.readdirSync(path.join(snapDir, DBS.dev)).filter((f) => f.endsWith(".json"));
    record(
      "retention --apply deletes only the planned snapshot files (real + 'keep-' survive)",
      r.status === 0 && remaining.length === expectKeep && realSnaps.every((f) => remaining.includes(f)) && remaining.includes("synthetic-13.json"),
      `${remaining.length} remain`,
    );

    // ---------------- 5. bypass attempts straight at Prisma / SQL (data-layer guard)
    const prismaCli = path.join(BACKEND_DIR, "node_modules", "prisma", "build", "index.js");
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), "hc-db-safety-selftest-raw-"));
    const g = (args: string[]) => spawnSync("git", ["-C", path.resolve(BACKEND_DIR, ".."), ...args], { maxBuffer: 256 * 1024 * 1024 }).stdout;
    for (const f of g(["ls-tree", "-r", "--name-only", "HEAD", "backend/prisma/"]).toString().split("\n").filter(Boolean)) {
      const dest = path.join(ws, f.replace(/^backend\//, ""));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, g(["show", `HEAD:${f}`]));
    }
    const schemaPath = path.join(ws, "prisma", "schema.prisma");
    fs.writeFileSync(schemaPath, fs.readFileSync(schemaPath, "utf8").replace(/env\("DATABASE_URL"\)|env\("DIRECT_DATABASE_URL"\)/g, 'env("SELFTEST_RAW_URL")'));
    for (const [who, u] of [["migrator", MIG("dev")], ["superuser", SU("dev")]] as const) {
      const env: NodeJS.ProcessEnv = { ...process.env, SELFTEST_RAW_URL: u, PRISMA_HIDE_UPDATE_MESSAGE: "1" };
      delete env.DATABASE_URL;
      delete env.DIRECT_DATABASE_URL;
      const diff = spawnSync(process.execPath, [prismaCli, "migrate", "diff", "--from-migrations", path.join(ws, "prisma", "migrations"), "--to-schema-datamodel", schemaPath, "--shadow-database-url", u, "--script"], { cwd: ws, env, encoding: "utf8" });
      record(`RAW incident command (diff, shadow = dev ${who}) fails at the data layer`, diff.status !== 0 && fingerprint() === fp0, `${(diff.stderr || diff.stdout).trim().split("\n")[0]} | fingerprint ${fingerprint()}`);
      const reset = spawnSync(process.execPath, [prismaCli, "migrate", "reset", "--force", "--skip-generate", "--skip-seed", "--schema", schemaPath], { cwd: ws, env, encoding: "utf8" });
      record(`RAW prisma migrate reset on dev as ${who} fails at the data layer`, reset.status !== 0 && fingerprint() === fp0, `${(reset.stderr || reset.stdout).trim().split("\n").filter((l) => /Error|P30/.test(l))[0] ?? ""} | fingerprint ${fingerprint()}`);
    }
    fs.rmSync(ws, { recursive: true, force: true });

    let q = psqlIn(NAMES.dev, DBS.dev, `DROP SCHEMA public CASCADE;`);
    record("RAW DROP SCHEMA public CASCADE as SUPERUSER is rejected by the event trigger", q.status !== 0 && /hc_safety: refusing/.test(q.out), q.out.trim().split("\n")[0]);
    q = psqlIn(NAMES.dev, "template1", `DROP DATABASE hospitality_core_dev;`, "hc_migrator");
    record("migrator cannot DROP DATABASE hospitality_core_dev", q.status !== 0 && /must be owner/.test(q.out), q.out.trim().split("\n")[0]);
    const tables = psqlIn(NAMES.dev, DBS.dev, `select string_agg(format('DROP TABLE public.%I CASCADE;', tablename), ' ') from (select tablename from pg_tables where schemaname='public' and tablename <> '_prisma_migrations' order by tablename limit 11) t;`).out.trim();
    q = psqlIn(NAMES.dev, DBS.dev, `BEGIN; ${tables} COMMIT;`, "hc_migrator");
    record("bulk DROP of 11 tables in one transaction by the migrator is rejected", q.status !== 0 && /refusing to drop \d+ tables/.test(q.out) && fingerprint() === fp0, q.out.trim().split("\n").find((l) => /ERROR/.test(l)) ?? "");
    q = psqlIn(NAMES.dev, DBS.dev, `BEGIN; SET LOCAL hc.allow_bulk_drop = 'on'; ${tables} ROLLBACK;`, "hc_migrator");
    record("explicit SET LOCAL hc.allow_bulk_drop permits a reviewed bulk drop (rolled back here)", q.status === 0 && fingerprint() === fp0, fingerprint());
    q = psqlIn(NAMES.dev, DBS.dev, `UPDATE hc_safety.database_identity SET environment = 'disposable-shadow';`, "hc_migrator");
    record("migrator cannot re-label the database's environment marker", q.status !== 0 && /permission denied/.test(q.out), q.out.trim().split("\n")[0]);

    // ---------------- 6. hook
    const hk = sh(process.execPath, [path.join(BACKEND_DIR, "scripts", "db-safety", "hook-selftest.mjs")]);
    record("Claude Code PreToolUse hook selftest", hk.status === 0, hk.out.trim().split("\n").slice(-1)[0]);
  } finally {
    console.log("Removing throwaway clusters…");
    for (const k of ["dev", "shadow", "test"] as K[]) sh("docker", ["rm", "-f", NAMES[k]]);
    fs.rmSync(work, { recursive: true, force: true });
    const volsAfter = volumes();
    const added = volsAfter.filter((v) => !volsBefore.includes(v));
    const removed = volsBefore.filter((v) => !volsAfter.includes(v));
    record("Docker volume list unchanged by the selftest", added.length === 0 && removed.length === 0, `added=${added.join(",") || "none"} removed=${removed.join(",") || "none"}`);
  }

  const failed = results.filter((x) => !x.ok);
  console.log(`\nSELFTEST: ${results.length - failed.length}/${results.length} passed${failed.length ? ` — FAILURES:\n  ${failed.map((f) => f.name).join("\n  ")}` : ""}`);
  const out = process.env.HC_SELFTEST_RESULTS;
  if (out) fs.writeFileSync(out, JSON.stringify(results, null, 2));
  process.exitCode = failed.length ? 1 : 0;
}

main().catch((e) => {
  console.error(scrub(String((e as Error).stack ?? e)));
  for (const k of ["dev", "shadow", "test"] as K[]) sh("docker", ["rm", "-f", NAMES[k]]);
  process.exitCode = 1;
});

export type { DbIdentity };
