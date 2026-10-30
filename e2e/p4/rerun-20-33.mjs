// Focused re-run of journeys 20 (revocation) and 33 (stale-data warning) after two harness faults in the full run.
import { chromium } from "playwright-core";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const seed = JSON.parse(fs.readFileSync(new URL("./seed-p4-out.json", import.meta.url), "utf8"));
const H = seed.hotel, S = seed.solo, WEB = "http://127.0.0.1:8098", API = "http://127.0.0.1:4018";
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-dev-shm-usage", "--disable-gpu"] });
const out = [];
async function session(who, property) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(30000); page.setDefaultNavigationTimeout(120000);
  await ctx.addInitScript((p) => window.localStorage.setItem("hc_selected_property_id", p), property);
  for (let a = 1; a <= 4; a++) {
    await page.goto(WEB + "/dashboard-login", { waitUntil: "domcontentloaded" }); await page.waitForTimeout(2500 * a);
    await page.locator('input[type="email"]').fill(who.email); await page.locator('input[type="password"]').fill(seed.password);
    await page.getByRole("button", { name: /sign in/i }).click();
    try { await page.waitForURL((u) => !u.pathname.startsWith("/dashboard-login"), { timeout: 25000 }); break; } catch (e) { if (a === 4) throw e; }
  }
  await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(1500);
  return { ctx, page };
}
const api = (page, path) => page.evaluate(async ([b, p, prop]) => { const r = await fetch(b + p, { headers: { "x-property-id": prop }, credentials: "include" }); return r.status; }, [API, path, H.main]);
try {
  const hh = await session(H.host, H.main);
  await hh.page.goto(WEB + "/dashboard/floor", { waitUntil: "domcontentloaded" }); await hh.page.waitForTimeout(4000);
  const before = (await hh.page.getByTestId("tables").count()) === 1 && (await api(hh.page, "/restaurant/service-floor")) === 200;
  fs.writeFileSync(new URL("./revoke-request.json", import.meta.url), JSON.stringify({ tenantId: H.tenantId, role: "HOST" }));
  const log = execFileSync("powershell", ["-NoProfile", "-File", fileURLToPath(new URL("../p4-revoke.ps1", import.meta.url))], { encoding: "utf8" });
  const revoked = /revoked HOST/.test(log);
  await hh.page.waitForTimeout(32000); // the server's 30-second in-process grant cache (an in-process revocation clears it at once)
  const serverAfter = await api(hh.page, "/restaurant/service-floor");
  await hh.page.goto(WEB + "/dashboard/floor", { waitUntil: "domcontentloaded" }); await hh.page.waitForTimeout(5000);
  const screenBlocked = (await hh.page.getByTestId("tables").count()) === 0;
  out.push({ n: 20, ok: before && revoked && serverAfter === 403 && screenBlocked, detail: `before ${before}, revoke ran ${revoked}, server ${serverAfter} 32 s later, screen blocked ${screenBlocked}` });
  await hh.ctx.close();
  const sc = await session(S.cook, S.property);
  await sc.page.goto(WEB + "/dashboard/kds", { waitUntil: "domcontentloaded" }); await sc.page.waitForTimeout(4000);
  const empty = (await sc.page.getByTestId("kds-empty").count()) === 1;
  await sc.ctx.setOffline(true);
  await sc.page.waitForTimeout(40000); // react-query retries a failed poll before it reports an error
  const stale = (await sc.page.getByTestId("stale-banner").count()) === 1 || (await sc.page.getByTestId("kds-error").count()) === 1;
  await sc.page.screenshot({ path: fileURLToPath(new URL("./shots-p4/33-stale.png", import.meta.url)) });
  out.push({ n: 33, ok: empty && stale, detail: `empty state ${empty}, out-of-date/error notice ${stale}` });
} catch (e) { out.push({ n: "ERR", ok: false, detail: String(e.message).slice(0, 200) }); }
fs.writeFileSync(new URL("./rerun-20-33.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out));
await browser.close();
