import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const seed = JSON.parse(fs.readFileSync(new URL("./seed-p4-out.json", import.meta.url), "utf8"));
const H = seed.hotel, API = "http://127.0.0.1:4021";
const ps1 = fileURLToPath(new URL("../p5-xact.ps1", import.meta.url));
const read = () => Number(/XACT (\d+)/.exec(execFileSync("powershell", ["-NoProfile", "-File", ps1], { encoding: "utf8" }))[1]);
const lr = await fetch(API + "/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: H.ksup.email, password: seed.password }) });
const cookie = (lr.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
const body = await lr.json().catch(() => ({}));
const headers = { "x-property-id": H.main, cookie, ...(body.token ? { Authorization: `Bearer ${body.token}` } : {}) };
const paths = ["/restaurant/kitchen-display", "/kitchen-orders", "/menu-items", "/restaurant/service-floor", "/permissions/catalog", "/health"];
const f = async (u, o) => { for (let i = 0; i < 3; i++) { try { return await fetch(u, { ...o, headers: { ...(o?.headers ?? {}), connection: "close" } }); } catch (e) { if (i === 2) throw e; await new Promise((r) => setTimeout(r, 500)); } } };
const base = read(); const idle0 = read(); const overhead = idle0 - base; // cost of taking one reading
for (const p of paths) {
  const a = read();
  const N = 20;
  for (let i = 0; i < N; i++) { const r = await f(API + p, { headers }); await r.text(); }
  const b = read();
  console.log(p.padEnd(32), "transactions per request:", ((b - a - overhead) / N).toFixed(1), `(status ${(await f(API + p, { headers })).status})`);
}
