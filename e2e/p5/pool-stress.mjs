// Disposable-environment pool stress: a backend with a 2-connection pool (pool_timeout 2 s) hit by many concurrent authenticated requests.
// Reports: status histogram, whether the process stayed alive, and whether it served a normal request after the storm.
import fs from "node:fs";
const seed = JSON.parse(fs.readFileSync(new URL("./seed-p4-out.json", import.meta.url), "utf8"));
const H = seed.hotel;
const API = process.argv[2] ?? "http://127.0.0.1:4021";
const N = Number(process.argv[3] ?? 150);

async function login(who) {
  const r = await fetch(API + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: who.email, password: seed.password }) });
  const b = await r.json().catch(() => ({}));
  return { status: r.status, token: b.token, cookie: (r.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ") };
}
const L = await login(H.waiter);
console.log("login", L.status);
const headers = { "x-property-id": H.main, cookie: L.cookie, ...(L.token ? { Authorization: `Bearer ${L.token}` } : {}) };
const paths = ["/kitchen-orders", "/menu-items", "/restaurant/service-floor", "/restaurant/kitchen-display", "/permissions/catalog"];
const hist = {};
const bodies = {};
const t0 = Date.now();
await Promise.all(
  Array.from({ length: N }, async (_, i) => {
    try {
      const r = await fetch(API + paths[i % paths.length], { headers, signal: AbortSignal.timeout(60000) });
      hist[r.status] = (hist[r.status] ?? 0) + 1;
      const t = await r.text();
      if (r.status !== 200 && r.status !== 503) { const k = `${r.status} ${paths[i % paths.length]} ${t.slice(0, 90)}`; bodies[k] = (bodies[k] ?? 0) + 1; }
    } catch (e) {
      hist[`ERR:${e.cause?.code ?? e.name}`] = (hist[`ERR:${e.cause?.code ?? e.name}`] ?? 0) + 1;
    }
  }),
);
console.log("storm", N, "requests in", Date.now() - t0, "ms:", JSON.stringify(hist));
let alive = false;
for (let i = 0; i < 5 && !alive; i++) {
  await new Promise((r) => setTimeout(r, 1500));
  try { const r = await fetch(API + "/health", { signal: AbortSignal.timeout(5000) }); alive = r.status === 200; } catch { /* retry */ }
}
console.log("other responses:", JSON.stringify(bodies));
console.log("process alive after storm:", alive);
if (alive) {
  const r = await fetch(API + "/restaurant/service-floor", { headers });
  console.log("normal request after storm:", r.status);
}
