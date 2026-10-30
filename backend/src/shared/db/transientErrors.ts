import { Prisma } from "@prisma/client";

// Phase 5 - database errors that mean "too busy / briefly unreachable", not "this request is wrong". They are answered with a
// controlled 503, counted, and never allowed to terminate the process.
//   P2024  timed out fetching a connection from the pool          (pool exhausted)
//   P2028  transaction API error (expired / not found / cannot start in time)
//   P1001/P1002/P1008/P1017  cannot reach / timed out / connection closed
const TRANSIENT_CODES = new Set(["P2024", "P2028", "P1001", "P1002", "P1008", "P1017"]);

export type TransientDbError = { code: string };

export function classifyTransientDbError(err: unknown): TransientDbError | null {
  if (err instanceof Prisma.PrismaClientKnownRequestError && TRANSIENT_CODES.has(err.code)) return { code: err.code };
  if (err instanceof Prisma.PrismaClientInitializationError) return { code: err.errorCode ?? "INIT" };
  return null;
}

// Counters for monitoring (exposed by /health/db and logged). A burst is summarised once every few seconds instead of one stack trace
// per failed request, which itself becomes load during an incident.
const counts: Record<string, number> = {};
let total = 0;
let lastLog = 0;
let lastAt: string | null = null;

export function recordTransientDbError(e: TransientDbError): void {
  counts[e.code] = (counts[e.code] ?? 0) + 1;
  total += 1;
  lastAt = new Date().toISOString();
  const now = Date.now();
  if (now - lastLog > 5000) {
    lastLog = now;
    console.error(`[db] transient database errors (answered 503, process kept running): total=${total} ${JSON.stringify(counts)}`);
  }
}

export function transientDbErrorStats() {
  return { total, byCode: { ...counts }, lastAt };
}

/** Parse the pool settings the running process was started with (from DATABASE_URL), for the startup log and the health check. */
export function describePool(databaseUrl: string | undefined): { connectionLimit: number | null; poolTimeoutSeconds: number | null } {
  if (!databaseUrl) return { connectionLimit: null, poolTimeoutSeconds: null };
  try {
    const u = new URL(databaseUrl);
    const n = (k: string) => (u.searchParams.get(k) ? Number(u.searchParams.get(k)) : null);
    return { connectionLimit: n("connection_limit"), poolTimeoutSeconds: n("pool_timeout") };
  } catch {
    return { connectionLimit: null, poolTimeoutSeconds: null };
  }
}
