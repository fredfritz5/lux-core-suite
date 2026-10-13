// Hospitality Core — database safety core (added after the 2026-10-11 incident
// in which `prisma migrate diff --shadow-database-url <dev superuser URL>` let
// Prisma wipe the development database, treating it as disposable scratch).
//
// Principles enforced here (none of them rely on matching command text):
//   1. Identity, not URL text. Every target is identified by what the server
//      itself reports: the cluster's pg_control system identifier, the
//      current database name, and a random instance_id written once into
//      hc_safety.database_identity when the cluster was created. Two URLs
//      that differ textually (localhost vs 127.0.0.1, different user, extra
//      query params, percent-encoding) but reach the same database resolve to
//      the same identity and are treated as the same target.
//   2. Explicit classification. Each database states its own environment
//      (development / disposable-shadow / disposable-test /
//      disposable-restore-check) in a superuser-owned table the migrator and
//      app roles cannot modify.
//   3. Fail closed. Unreachable, unparseable, unclassified, misnamed, or
//      ambiguous targets are refused; so is any destructive operation when
//      the development database's identity cannot be established for
//      comparison.
//   4. Separate clusters. A disposable target must not share a cluster with
//      the development database (or with any other configured target).
//   5. Committed-only by default. Migrations are deployed from git HEAD, not
//      from the working tree, unless --include-uncommitted is passed.
//   6. Prisma never sees the developer's DATABASE_URL/DIRECT_DATABASE_URL.
//      It runs against a temporary copy of the schema whose datasource reads
//      HC_SAFE_TARGET_URL / HC_SAFE_SHADOW_URL, set only after verification.

import { PrismaClient } from "@prisma/client";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
export const REPO_DIR = path.resolve(BACKEND_DIR, "..");
const PRISMA_CLI = path.join(BACKEND_DIR, "node_modules", "prisma", "build", "index.js");

// ---------------------------------------------------------------- config

export interface TargetSpec {
  name: string;
  url: string | undefined;
  urlEnv: string;
  appUrl?: string | undefined;
  appUrlEnv?: string;
  expectedEnvironment: string;
  expectedDatabase: string;
  container: string;
}

export interface EnvironmentClass {
  destructive: boolean;
  migrateDeploy: boolean;
  snapshotBeforeDeploy: boolean;
}

export interface SafetyConfig {
  targets: Record<string, Omit<TargetSpec, "name" | "url" | "appUrl">>;
  protectedDatabaseNames: string[];
  environmentClasses: Record<string, EnvironmentClass>;
  containerSuperuser: string;
  snapshotDir: string;
  snapshotRetention: { keepLabelPrefix: string; keepAllYoungerThanDays: number; keepNewestPerDatabase: number };
}

// Security-critical rules are code, not config: no configuration file can
// make 'development' (or any unlisted environment) destructive, and the
// protected names below can only be added to, never removed.
export const DESTRUCTIVE_ENVIRONMENTS: ReadonlySet<string> = new Set(["disposable-shadow", "disposable-test", "disposable-restore-check"]);
export const HARD_PROTECTED_DATABASE_NAMES: readonly string[] = ["hospitality_core", "hospitality_core_dev", "postgres", "template0", "template1"];

export function loadConfig(): SafetyConfig {
  // HC_DB_SAFETY_CONFIG exists only so selftest.ts can point the wrapper at
  // its own throwaway stand-in containers.
  const file = process.env.HC_DB_SAFETY_CONFIG ?? path.join(BACKEND_DIR, "scripts", "db-safety", "db-targets.json");
  const cfg = JSON.parse(fs.readFileSync(file, "utf8")) as SafetyConfig;
  cfg.protectedDatabaseNames = [...new Set([...HARD_PROTECTED_DATABASE_NAMES, ...(cfg.protectedDatabaseNames ?? [])])];
  for (const [name, cls] of Object.entries(cfg.environmentClasses)) {
    cls.destructive = cls.destructive && DESTRUCTIVE_ENVIRONMENTS.has(name);
  }
  return cfg;
}

export function targetsFromEnv(cfg: SafetyConfig, env: NodeJS.ProcessEnv): Record<string, TargetSpec> {
  const out: Record<string, TargetSpec> = {};
  for (const [name, t] of Object.entries(cfg.targets)) {
    out[name] = { ...t, name, url: env[t.urlEnv], appUrl: t.appUrlEnv ? env[t.appUrlEnv] : undefined };
  }
  return out;
}

export class SafetyRefusal extends Error {
  constructor(public readonly reasons: string[], context: string) {
    super(`REFUSED (${context}):\n  - ${reasons.join("\n  - ")}`);
    this.name = "SafetyRefusal";
  }
}

// ---------------------------------------------------------------- redaction

export function redactUrl(u?: string): string {
  if (!u) return "<unset>";
  try {
    const x = new URL(u);
    if (x.password) x.password = "***";
    return x.toString();
  } catch {
    return "<unparseable URL>";
  }
}

function scrub(msg: string, secrets: (string | undefined)[]): string {
  let out = msg;
  for (const s of secrets) {
    if (!s) continue;
    out = out.split(s).join("***");
    try {
      const enc = encodeURIComponent(s);
      out = out.split(enc).join("***");
    } catch {
      /* ignore */
    }
  }
  return out.replace(/(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+@/gi, "$1***@");
}

function passwordOf(u?: string): string | undefined {
  if (!u) return undefined;
  try {
    const p = new URL(u).password;
    return p ? decodeURIComponent(p) : undefined;
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------- identity

export interface DbIdentity {
  label: string;
  redactedUrl: string;
  reachable: boolean;
  classified: boolean;
  error?: string;
  database?: string;
  currentUser?: string;
  isSuperuser?: boolean;
  serverVersion?: string;
  systemIdentifier?: string;
  environment?: string;
  instanceId?: string;
  recordedDatabase?: string;
}

export async function resolveIdentity(label: string, url: string | undefined): Promise<DbIdentity> {
  const base: DbIdentity = { label, redactedUrl: redactUrl(url), reachable: false, classified: false };
  if (!url) return { ...base, error: "URL not set" };
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ...base, error: "URL could not be parsed" };
  }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) return { ...base, error: `unsupported protocol ${parsed.protocol}` };
  parsed.searchParams.set("connect_timeout", "5");
  parsed.searchParams.set("connection_limit", "1");
  const client = new PrismaClient({ datasourceUrl: parsed.toString(), log: [] });
  const secret = passwordOf(url);
  try {
    const rows = await client.$queryRawUnsafe<Array<{ db: string; usr: string; su: boolean; ver: string }>>(
      `select current_database() as db, current_user::text as usr,
              (select rolsuper from pg_roles where rolname = current_user) as su,
              current_setting('server_version') as ver`,
    );
    const r = rows[0];
    const id: DbIdentity = {
      ...base,
      reachable: true,
      database: r.db,
      currentUser: r.usr,
      isSuperuser: r.su,
      serverVersion: r.ver,
    };
    try {
      const m = await client.$queryRawUnsafe<Array<{ sysid: string; env: string; iid: string; recdb: string }>>(
        `select hc_safety.cluster_system_identifier() as sysid, environment as env,
                instance_id::text as iid, database_name as recdb
           from hc_safety.database_identity`,
      );
      if (m.length !== 1) throw new Error(`expected exactly 1 identity row, found ${m.length}`);
      id.classified = true;
      id.systemIdentifier = m[0].sysid;
      id.environment = m[0].env;
      id.instanceId = m[0].iid;
      id.recordedDatabase = m[0].recdb;
    } catch (e) {
      id.error = `no readable hc_safety identity marker (${scrub(String((e as Error).message).split("\n").slice(-1)[0], [secret])})`;
      // Best effort: the cluster identifier may still be readable directly
      // (superuser connections), which still lets us detect same-cluster
      // aliasing even for an unclassified target.
      try {
        const s = await client.$queryRawUnsafe<Array<{ sysid: string }>>(
          `select system_identifier::text as sysid from pg_control_system()`,
        );
        id.systemIdentifier = s[0]?.sysid;
      } catch {
        /* not readable — stays undefined */
      }
    }
    return id;
  } catch (e) {
    return { ...base, error: scrub(String((e as Error).message), [secret]).trim().split("\n").slice(-3).join(" ") };
  } finally {
    await client.$disconnect().catch(() => undefined);
  }
}

export function identityKey(id: DbIdentity): string | undefined {
  if (!id.systemIdentifier || !id.database) return undefined;
  return `${id.systemIdentifier}/${id.database}`;
}

export function sameDatabase(a: DbIdentity, b: DbIdentity): boolean {
  const ka = identityKey(a);
  return !!ka && ka === identityKey(b);
}

export function sameCluster(a: DbIdentity, b: DbIdentity): boolean {
  return !!a.systemIdentifier && a.systemIdentifier === b.systemIdentifier;
}

// ---------------------------------------------------------------- rules

function classificationChecks(target: TargetSpec, id: DbIdentity, cfg: SafetyConfig, reasons: string[]): void {
  if (!id.reachable) {
    reasons.push(`${target.name}: target not reachable (${id.error ?? "unknown error"}) — cannot verify identity`);
    return;
  }
  if (!id.classified) {
    reasons.push(`${target.name}: target ${id.database} is UNCLASSIFIED (${id.error ?? "no marker"}) — unknown targets are refused`);
    return;
  }
  if (!(id.environment! in cfg.environmentClasses)) {
    reasons.push(`${target.name}: unknown environment class '${id.environment}'`);
  }
  if (id.environment !== target.expectedEnvironment) {
    reasons.push(`${target.name}: database reports environment '${id.environment}', expected '${target.expectedEnvironment}'`);
  }
  if (id.database !== target.expectedDatabase) {
    reasons.push(`${target.name}: connected database is '${id.database}', expected '${target.expectedDatabase}'`);
  }
  if (id.recordedDatabase !== id.database) {
    reasons.push(`${target.name}: identity marker belongs to '${id.recordedDatabase}' but connected database is '${id.database}' (copied/renamed database?)`);
  }
}

/**
 * A destructive operation (Prisma reset, shadow use, drop/recreate) may only
 * run against a target that is: reachable, classified as a destructive
 * environment, exactly the configured database, not protected by name, not a
 * superuser connection, and on a DIFFERENT cluster from the development
 * database (whose identity must itself be established) and from every other
 * reachable configured target.
 */
export function assertDestructiveAllowed(
  target: TargetSpec,
  id: DbIdentity,
  dev: DbIdentity,
  others: DbIdentity[],
  cfg: SafetyConfig,
  context: string,
): void {
  const reasons: string[] = [];
  classificationChecks(target, id, cfg, reasons);
  if (id.reachable && id.classified) {
    const cls = cfg.environmentClasses[id.environment!];
    if (!cls?.destructive || !DESTRUCTIVE_ENVIRONMENTS.has(id.environment!)) reasons.push(`${target.name}: environment '${id.environment}' does not permit destructive operations`);
  }
  if (id.database && cfg.protectedDatabaseNames.includes(id.database)) {
    reasons.push(`${target.name}: '${id.database}' is a protected database name`);
  }
  if (id.isSuperuser) {
    reasons.push(`${target.name}: connection is a SUPERUSER (${id.currentUser}); destructive workflows must use the dedicated non-superuser role`);
  }
  if (!dev.reachable || !dev.classified || !dev.systemIdentifier) {
    reasons.push(`development database identity could not be established (${dev.error ?? "unclassified"}) — cannot prove the target is distinct from it`);
  } else if (sameCluster(id, dev)) {
    reasons.push(
      sameDatabase(id, dev)
        ? `${target.name} resolves to THE DEVELOPMENT DATABASE ITSELF (${identityKey(dev)}) even though the URL text differs`
        : `${target.name} is on the SAME CLUSTER as the development database (system identifier ${dev.systemIdentifier})`,
    );
  }
  for (const o of others) {
    if (o.reachable && sameCluster(id, o)) {
      reasons.push(`${target.name} shares a cluster with configured target '${o.label}' (${o.systemIdentifier})`);
    }
  }
  if (reasons.length) throw new SafetyRefusal(reasons, context);
}

/** Non-destructive migrate deploy: classified, expected, deploy-permitted. */
export function assertDeployAllowed(
  target: TargetSpec,
  id: DbIdentity,
  others: DbIdentity[],
  cfg: SafetyConfig,
  context: string,
): void {
  const reasons: string[] = [];
  classificationChecks(target, id, cfg, reasons);
  if (id.reachable && id.classified && !cfg.environmentClasses[id.environment!]?.migrateDeploy) {
    reasons.push(`${target.name}: environment '${id.environment}' does not permit migrate deploy`);
  }
  for (const o of others) {
    if (o.reachable && sameCluster(id, o)) {
      reasons.push(`${target.name} shares a cluster with configured target '${o.label}' — configuration is ambiguous`);
    }
  }
  if (reasons.length) throw new SafetyRefusal(reasons, context);
}

/** Read-only operations still require a classified, expected target. */
export function assertKnownTarget(target: TargetSpec, id: DbIdentity, cfg: SafetyConfig, context: string): void {
  const reasons: string[] = [];
  classificationChecks(target, id, cfg, reasons);
  if (reasons.length) throw new SafetyRefusal(reasons, context);
}

// ---------------------------------------------------------------- workspace

export interface Workspace {
  dir: string;
  schemaPath: string;
  migrationsDir: string;
  migrationNames: string[];
  source: string;
}

function git(args: string[]): Buffer {
  const r = spawnSync("git", ["-C", REPO_DIR, ...args], { maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr?.toString()}`);
  return r.stdout;
}

export function committedMigrationNames(): string[] {
  return git(["ls-tree", "--name-only", "HEAD", "backend/prisma/migrations/"])
    .toString()
    .split("\n")
    .map((l) => path.posix.basename(l.trim()))
    .filter((n) => /^\d{14}_/.test(n))
    .sort();
}

export function workingTreeMigrationNames(): string[] {
  return fs
    .readdirSync(path.join(BACKEND_DIR, "prisma", "migrations"))
    .filter((n) => /^\d{14}_/.test(n))
    .sort();
}

/**
 * Builds a temporary Prisma project:
 *  - migrations: "committed" = exactly what git HEAD contains (default for
 *    deploy/status/reset), "working" = the working tree (diff, or explicit
 *    --include-uncommitted).
 *  - schema: same choice, independently.
 *  - the datasource block is replaced so Prisma can only reach the URL(s)
 *    this wrapper verified, via env vars that exist nowhere else.
 */
export function buildWorkspace(opts: {
  migrations: "committed" | "working";
  schema: "committed" | "working";
  withShadow: boolean;
}): Workspace {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hc-db-safety-"));
  const prismaDir = path.join(dir, "prisma");
  fs.mkdirSync(path.join(prismaDir, "migrations"), { recursive: true });

  if (opts.migrations === "committed") {
    const files = git(["ls-tree", "-r", "--name-only", "HEAD", "backend/prisma/migrations/"]).toString().split("\n").filter(Boolean);
    for (const f of files) {
      const rel = f.replace(/^backend\/prisma\//, "");
      const dest = path.join(prismaDir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, git(["show", `HEAD:${f}`]));
    }
  } else {
    fs.cpSync(path.join(BACKEND_DIR, "prisma", "migrations"), path.join(prismaDir, "migrations"), { recursive: true });
  }

  let schema =
    opts.schema === "committed"
      ? git(["show", "HEAD:backend/prisma/schema.prisma"]).toString()
      : fs.readFileSync(path.join(BACKEND_DIR, "prisma", "schema.prisma"), "utf8");
  const dsRe = /datasource\s+db\s*\{[\s\S]*?\}/;
  if (!dsRe.test(schema) || !/provider\s*=\s*"postgresql"/.test(schema)) {
    throw new Error("schema.prisma has no recognizable postgresql datasource block — refusing");
  }
  schema = schema.replace(
    dsRe,
    [
      "datasource db {",
      '  provider  = "postgresql"',
      '  url       = env("HC_SAFE_TARGET_URL")',
      '  directUrl = env("HC_SAFE_TARGET_URL")',
      ...(opts.withShadow ? ['  shadowDatabaseUrl = env("HC_SAFE_SHADOW_URL")'] : []),
      "}",
    ].join("\n"),
  );
  const schemaPath = path.join(prismaDir, "schema.prisma");
  fs.writeFileSync(schemaPath, schema);
  const migrationNames = fs
    .readdirSync(path.join(prismaDir, "migrations"))
    .filter((n) => /^\d{14}_/.test(n))
    .sort();
  return {
    dir,
    schemaPath,
    migrationsDir: path.join(prismaDir, "migrations"),
    migrationNames,
    source: `migrations=${opts.migrations}, schema=${opts.schema}`,
  };
}

export function removeWorkspace(ws: Workspace): void {
  // Only ever removes the mkdtemp directory this module created.
  if (path.basename(ws.dir).startsWith("hc-db-safety-") && ws.dir.startsWith(os.tmpdir())) {
    // Windows can briefly hold a handle after Prisma's engine exits; retry,
    // and never fail the command over temp-dir cleanup.
    try {
      fs.rmSync(ws.dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    } catch (e) {
      console.warn(`warning: could not remove temp workspace ${ws.dir}: ${(e as Error).message}`);
    }
  }
}

const DB_ENV_KEYS = /^(DATABASE_URL|DIRECT_DATABASE_URL|SHADOW_DATABASE_URL|TEST_DATABASE_URL|TEST_DIRECT_DATABASE_URL|PG[A-Z]+|HC_SAFE_[A-Z_]+)$/;

export function runPrisma(
  ws: Workspace,
  args: string[],
  urls: { target: string; shadow?: string },
  opts: { capture?: boolean } = {},
): { status: number; stdout: string; stderr: string } {
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!DB_ENV_KEYS.test(k)) env[k] = v;
  env.HC_SAFE_TARGET_URL = urls.target;
  if (urls.shadow) env.HC_SAFE_SHADOW_URL = urls.shadow;
  env.PRISMA_HIDE_UPDATE_MESSAGE = "1";
  const r = spawnSync(process.execPath, [PRISMA_CLI, ...args], {
    // Not ws.dir: a child's cwd locks that directory on Windows.
    cwd: os.tmpdir(),
    env,
    stdio: opts.capture ? "pipe" : "inherit",
    maxBuffer: 256 * 1024 * 1024,
  });
  const secrets = [passwordOf(urls.target), passwordOf(urls.shadow)];
  return {
    status: r.status ?? 1,
    stdout: scrub(r.stdout?.toString() ?? "", secrets),
    stderr: scrub(r.stderr?.toString() ?? "", secrets),
  };
}

// ---------------------------------------------------------------- docker

export function dockerPsql(container: string, db: string, sql: string, superuser = "postgres"): string {
  const r = spawnSync(
    "docker",
    ["exec", "-i", container, "psql", "-U", superuser, "-d", db, "-v", "ON_ERROR_STOP=1", "-AtX", "-f", "-"],
    { input: sql, maxBuffer: 64 * 1024 * 1024 },
  );
  if (r.status !== 0) throw new Error(`psql in ${container}/${db} failed: ${r.stderr?.toString().trim()}`);
  return r.stdout.toString().trim();
}

/** The container named in config must be the very server the URL reached. */
export function assertContainerMatches(target: TargetSpec, id: DbIdentity, cfg: SafetyConfig): void {
  const out = dockerPsql(
    target.container,
    id.database!,
    `select hc_safety.cluster_system_identifier() || '|' || instance_id::text from hc_safety.database_identity;`,
    cfg.containerSuperuser,
  );
  const [sysid, iid] = out.split("|");
  if (sysid !== id.systemIdentifier || iid !== id.instanceId) {
    throw new SafetyRefusal(
      [`container '${target.container}' is NOT the server that ${target.urlEnv} reaches (container ${sysid}/${iid} vs URL ${id.systemIdentifier}/${id.instanceId})`],
      "container identity",
    );
  }
}

// ---------------------------------------------------------------- inspection SQL

export const ROW_COUNTS_SQL = `
select c.relname || '|' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind in ('r','p')
 order by c.relname;`;

export const MIGRATIONS_SQL = `
select migration_name || '|' || checksum from public._prisma_migrations
 where finished_at is not null and rolled_back_at is null order by migration_name;`;

export const RLS_SQL = `
select (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r') || '|' ||
       (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relrowsecurity) || '|' ||
       (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relforcerowsecurity) || '|' ||
       (select count(*) from pg_policies where schemaname='public');`;

export interface DbFacts {
  rowCounts: Record<string, number>;
  migrations: string[];
  tables: number;
  rlsEnabled: number;
  rlsForced: number;
  policies: number;
}

export function collectFacts(container: string, db: string, superuser: string): DbFacts {
  const rowCounts: Record<string, number> = {};
  for (const line of dockerPsql(container, db, ROW_COUNTS_SQL, superuser).split("\n").filter(Boolean)) {
    const [t, n] = line.split("|");
    rowCounts[t] = Number(n);
  }
  let migrations: string[] = [];
  try {
    migrations = dockerPsql(container, db, MIGRATIONS_SQL, superuser).split("\n").filter(Boolean);
  } catch {
    migrations = [];
  }
  const [tables, rlsEnabled, rlsForced, policies] = dockerPsql(container, db, RLS_SQL, superuser).split("|").map(Number);
  return { rowCounts, migrations, tables, rlsEnabled, rlsForced, policies };
}

// ---------------------------------------------------------------- snapshots

export interface SnapshotMeta {
  file: string;
  sha256: string;
  bytes: number;
  createdAt: string;
  label: string;
  database: string;
  environment: string;
  systemIdentifier: string;
  instanceId: string;
  source: string;
  pgDumpVersion: string;
  excludedSchemas: string[];
  facts: DbFacts;
  consistencyNote: string;
}

function sha256File(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

export function snapshotRoot(cfg: SafetyConfig): string {
  return path.resolve(BACKEND_DIR, cfg.snapshotDir);
}

export async function createSnapshot(
  target: TargetSpec,
  id: DbIdentity,
  cfg: SafetyConfig,
  label: string,
): Promise<SnapshotMeta> {
  assertKnownTarget(target, id, cfg, "db:snapshot");
  assertContainerMatches(target, id, cfg);
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(label)) throw new Error(`invalid label '${label}' (lowercase letters, digits, dashes)`);
  const dir = path.join(snapshotRoot(cfg), id.database!);
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(dir, `${stamp}_${label}.dump`);
  await new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(file, { flags: "wx" });
    const p = spawn("docker", [
      "exec", target.container, "pg_dump", "-U", cfg.containerSuperuser, "-d", id.database!,
      "--format=custom", "--compress=6", "--exclude-schema=hc_safety",
    ]);
    let err = "";
    p.stderr.on("data", (d) => (err += d.toString()));
    p.stdout.pipe(out);
    p.on("error", reject);
    p.on("close", (code) => {
      out.close();
      if (code === 0) resolve();
      else reject(new Error(`pg_dump exited ${code}: ${err.trim()}`));
    });
  });
  const facts = collectFacts(target.container, id.database!, cfg.containerSuperuser);
  const ver = spawnSync("docker", ["exec", target.container, "pg_dump", "--version"]).stdout.toString().trim();
  const meta: SnapshotMeta = {
    file: path.basename(file),
    sha256: sha256File(file),
    bytes: fs.statSync(file).size,
    createdAt: new Date().toISOString(),
    label,
    database: id.database!,
    environment: id.environment!,
    systemIdentifier: id.systemIdentifier!,
    instanceId: id.instanceId!,
    source: `${target.container} via ${redactUrl(target.url)}`,
    pgDumpVersion: ver,
    excludedSchemas: ["hc_safety"],
    facts,
    consistencyNote:
      "Row counts are taken immediately after pg_dump completes, not inside pg_dump's snapshot; take snapshots while the app is idle for an exact match.",
  };
  fs.writeFileSync(file.replace(/\.dump$/, ".json"), JSON.stringify(meta, null, 2));
  return meta;
}

export interface SnapshotEntry {
  dump: string;
  meta: SnapshotMeta;
}

export function listSnapshots(cfg: SafetyConfig): SnapshotEntry[] {
  const root = snapshotRoot(cfg);
  if (!fs.existsSync(root)) return [];
  const out: SnapshotEntry[] = [];
  for (const db of fs.readdirSync(root)) {
    const d = path.join(root, db);
    if (!fs.statSync(d).isDirectory()) continue;
    for (const f of fs.readdirSync(d).filter((x) => x.endsWith(".json"))) {
      const meta = JSON.parse(fs.readFileSync(path.join(d, f), "utf8")) as SnapshotMeta;
      out.push({ dump: path.join(d, meta.file), meta });
    }
  }
  return out.sort((a, b) => b.meta.createdAt.localeCompare(a.meta.createdAt));
}

/** Retention: a snapshot is kept if ANY rule keeps it. */
export function planPrune(cfg: SafetyConfig, now = new Date()): { keep: SnapshotEntry[]; remove: SnapshotEntry[] } {
  const r = cfg.snapshotRetention;
  const all = listSnapshots(cfg);
  const keep: SnapshotEntry[] = [];
  const remove: SnapshotEntry[] = [];
  const perDb: Record<string, number> = {};
  for (const s of all) {
    perDb[s.meta.database] = (perDb[s.meta.database] ?? 0) + 1;
    const ageDays = (now.getTime() - new Date(s.meta.createdAt).getTime()) / 86_400_000;
    const kept =
      s.meta.label.startsWith(r.keepLabelPrefix) ||
      ageDays < r.keepAllYoungerThanDays ||
      perDb[s.meta.database] <= r.keepNewestPerDatabase;
    (kept ? keep : remove).push(s);
  }
  return { keep, remove };
}

export function applyPrune(cfg: SafetyConfig, remove: SnapshotEntry[]): void {
  const root = path.resolve(snapshotRoot(cfg));
  for (const s of remove) {
    for (const f of [s.dump, s.dump.replace(/\.dump$/, ".json")]) {
      const abs = path.resolve(f);
      if (!abs.startsWith(root + path.sep)) throw new Error(`refusing to delete outside snapshot dir: ${abs}`);
      fs.rmSync(abs, { force: true });
    }
  }
}

// ---------------------------------------------------------------- restore verification

export interface RestoreReport {
  snapshot: string;
  scratchDatabase: string;
  container: string;
  checksumOk: boolean;
  tablesMatch: boolean;
  rowCountMismatches: string[];
  migrationsMatch: boolean;
  rlsMatch: boolean;
  expected: Omit<DbFacts, "rowCounts"> & { totalRows: number };
  restored: Omit<DbFacts, "rowCounts"> & { totalRows: number };
  dropped: boolean;
  ok: boolean;
}

/**
 * Restores a snapshot into a brand-new scratch database on the DISPOSABLE
 * test cluster (never the development cluster), compares it against the
 * facts recorded at snapshot time, then drops the scratch database.
 */
export async function restoreVerify(
  snap: SnapshotEntry,
  testTarget: TargetSpec,
  testId: DbIdentity,
  devId: DbIdentity,
  others: DbIdentity[],
  cfg: SafetyConfig,
  opts: { keep?: boolean } = {},
): Promise<RestoreReport> {
  assertDestructiveAllowed(testTarget, testId, devId, others, cfg, "db:restore:verify (scratch cluster)");
  assertContainerMatches(testTarget, testId, cfg);
  const checksumOk = sha256File(snap.dump) === snap.meta.sha256;
  if (!checksumOk) throw new Error(`snapshot checksum mismatch for ${snap.dump}`);

  const scratch = `hc_restore_check_${Date.now()}`;
  if (!/^hc_restore_check_\d+$/.test(scratch)) throw new Error("bad scratch name");
  const su = cfg.containerSuperuser;
  const c = testTarget.container;
  dockerPsql(c, "postgres", `CREATE DATABASE ${scratch};`, su);
  let dropped = false;
  try {
    dockerPsql(
      c,
      scratch,
      `CREATE SCHEMA hc_safety;
       CREATE TABLE hc_safety.database_identity (singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton), environment text NOT NULL, database_name text NOT NULL, instance_id uuid NOT NULL DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now());
       INSERT INTO hc_safety.database_identity (environment, database_name) VALUES ('disposable-restore-check', '${scratch}');
       CREATE FUNCTION hc_safety.cluster_system_identifier() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$ SELECT system_identifier::text FROM pg_control_system() $$;`,
      su,
    );
    await new Promise<void>((resolve, reject) => {
      // Event triggers are database-level objects that pg_dump includes even
      // with --exclude-schema; the guard function lives in hc_safety (not
      // dumped), so the TOC entry is filtered out. The scratch DB is
      // disposable and needs no guard.
      const script =
        'f=$(mktemp) && cat > "$f" && pg_restore -l "$f" | grep -v " EVENT TRIGGER " > "$f.list" && ' +
        'pg_restore -U "$1" -d "$2" --no-owner --no-privileges --exit-on-error -L "$f.list" "$f"; rc=$?; rm -f "$f" "$f.list"; exit $rc';
      const p = spawn("docker", ["exec", "-i", c, "sh", "-c", script, "sh", su, scratch]);
      let err = "";
      p.stderr.on("data", (d) => (err += d.toString()));
      fs.createReadStream(snap.dump).pipe(p.stdin);
      p.on("error", reject);
      p.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`pg_restore exited ${code}: ${err.trim()}`))));
    });
    const restored = collectFacts(c, scratch, su);
    const exp = snap.meta.facts;
    const mism: string[] = [];
    const allTables = new Set([...Object.keys(exp.rowCounts), ...Object.keys(restored.rowCounts)]);
    for (const t of allTables) {
      if (exp.rowCounts[t] !== restored.rowCounts[t]) mism.push(`${t}: expected ${exp.rowCounts[t]}, restored ${restored.rowCounts[t]}`);
    }
    const sum = (r: Record<string, number>) => Object.values(r).reduce((a, b) => a + b, 0);
    const strip = (f: DbFacts) => ({ migrations: f.migrations, tables: f.tables, rlsEnabled: f.rlsEnabled, rlsForced: f.rlsForced, policies: f.policies, totalRows: sum(f.rowCounts) });
    const report: RestoreReport = {
      snapshot: snap.dump,
      scratchDatabase: scratch,
      container: c,
      checksumOk,
      tablesMatch: exp.tables === restored.tables,
      rowCountMismatches: mism,
      migrationsMatch: JSON.stringify(exp.migrations) === JSON.stringify(restored.migrations),
      rlsMatch: exp.rlsEnabled === restored.rlsEnabled && exp.rlsForced === restored.rlsForced && exp.policies === restored.policies,
      expected: strip(exp),
      restored: strip(restored),
      dropped: false,
      ok: false,
    };
    report.ok = report.checksumOk && report.tablesMatch && mism.length === 0 && report.migrationsMatch && report.rlsMatch;
    if (!opts.keep) {
      dockerPsql(c, "postgres", `DROP DATABASE ${scratch} WITH (FORCE);`, su);
      dropped = true;
    }
    report.dropped = dropped;
    return report;
  } catch (e) {
    if (!opts.keep && !dropped) {
      try {
        dockerPsql(c, "postgres", `DROP DATABASE IF EXISTS ${scratch} WITH (FORCE);`, su);
      } catch {
        /* surface the original error */
      }
    }
    throw e;
  }
}

// ---------------------------------------------------------------- post-reset grants

/**
 * The runtime role never needs Prisma's migration history; default
 * privileges would otherwise give app_user INSERT/UPDATE/DELETE on it.
 * Run by the migrator (table owner) after every deploy/reset. Idempotent.
 */
export async function hardenMigrationHistory(url: string): Promise<void> {
  const client = new PrismaClient({ datasourceUrl: url, log: [] });
  try {
    await client.$executeRawUnsafe(`REVOKE ALL ON TABLE public._prisma_migrations FROM app_user`);
  } finally {
    await client.$disconnect().catch(() => undefined);
  }
}

/** After Prisma drops/recreates schema public on a disposable DB, app_user loses USAGE. */
export async function reapplyDisposableGrants(url: string, migratorRole: string): Promise<void> {
  if (!/^[a-z_][a-z0-9_]*$/.test(migratorRole)) throw new Error("bad role name");
  const client = new PrismaClient({ datasourceUrl: url, log: [] });
  try {
    await client.$executeRawUnsafe(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);
    await client.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO app_user`);
    await client.$executeRawUnsafe(`ALTER DEFAULT PRIVILEGES FOR ROLE ${migratorRole} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_user`);
    await client.$executeRawUnsafe(`ALTER DEFAULT PRIVILEGES FOR ROLE ${migratorRole} IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO app_user`);
  } finally {
    await client.$disconnect().catch(() => undefined);
  }
}
