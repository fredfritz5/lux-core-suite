// Staging smoke test (fictional data only). Usage: node scripts/staging/staging-smoke.mjs <apiBase> scripts/staging [cookiePrefix]
// e.g. on the staging server: node scripts/staging/staging-smoke.mjs http://127.0.0.1:8080/api scripts/staging stg_
// Creates two FICTIONAL organizations in the target database; run it only against staging, never production.
// Proves, against a process started with the STAGING configuration: mode flags in /health; payments & webhook closed;
// prefixed host-only HttpOnly cookie; sign-up/login; add units by count; 30-unit Excel import; tenant isolation.
import { readFileSync } from "node:fs";

const API = process.argv[2];
const WB = process.argv[3];
const PREFIX = process.argv[4] ?? "stg_";
let PLAN = ""; // plan ids differ per database, so it is discovered from the public endpoint the signup page uses
const RUN = Date.now().toString(36);
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`); };
const ms = (t0) => Math.round(performance.now() - t0);

async function http(path, { method = "GET", cookie, json, body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  let payload = body;
  if (json) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(json); }
  const res = await fetch(API + path, { method, headers, body: payload });
  const text = await res.text(); let data = text; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, res };
}
async function newOrg(tag) {
  const email = `owner.${tag}.${RUN}@razzo-isolated.example`, password = `Smoke-${tag}-${RUN}-2026!`;
  const reg = await http("/tenants", { method: "POST", json: { onboarding: true, name: `Smoke ${tag} ${RUN}`, email: `org.${tag}.${RUN}@razzo-isolated.example`, ownerEmail: email, ownerPassword: password, businessUnitIds: ["accommodation"], planId: PLAN, properties: [{ name: `Smoke ${tag} Main`, email: `b.${tag}.${RUN}@razzo-isolated.example` }] } });
  if (reg.status >= 300) throw new Error(`signup ${tag}: ${reg.status} ${JSON.stringify(reg.data).slice(0, 160)}`);
  const login = await http("/auth/login", { method: "POST", json: { email, password } });
  const setCookies = login.res.headers.getSetCookie();
  const cookie = setCookies.map((c) => c.split(";")[0]).join("; ");
  const props = await http("/properties", { cookie });
  return { cookie, setCookies, propertyId: props.data[0].id, loginStatus: login.status };
}

const plans = await fetch(API + "/subscription-plans").then((r) => r.json());
PLAN = (Array.isArray(plans) ? plans : plans.plans ?? []).find((x) => /professional/i.test(x.name))?.id ?? (Array.isArray(plans) ? plans[0]?.id : "");
if (!PLAN) { console.log("FAIL  could not discover a subscription plan"); process.exit(1); }

// 1. /health proves which mode this process is in (no secrets in it)
const health = await http("/health");
check("1. /health reports staging · integrations disabled · workers disabled", health.status === 200 && health.data.environment === "staging" && health.data.integrations === "disabled" && health.data.workers === "disabled", JSON.stringify({ e: health.data.environment, i: health.data.integrations, w: health.data.workers }));

// 2. Payment webhook is closed (a blank-secret signature would otherwise authenticate)
const wh = await http("/payments/razzo-pay/webhook", { method: "POST", json: { data: { id: "gw_x" } } });
check("2. payment webhook answers 503", wh.status === 503, `${wh.status}`);

// 3. Sign-up + login: only the prefixed, host-only, HttpOnly cookie
const A = await newOrg("A");
const sc = A.setCookies[0] ?? "";
check("3a. login sets exactly one cookie, named with the staging prefix", A.setCookies.length === 1 && sc.startsWith(`${PREFIX}hc_session=`), sc.split("=")[0]);
check("3b. cookie is HttpOnly, SameSite=Lax and has NO Domain attribute (host-only)", /HttpOnly/i.test(sc) && /SameSite=Lax/i.test(sc) && !/Domain=/i.test(sc));
check("3c. in production mode the cookie is Secure", /;\s*Secure/i.test(sc) || process.env.EXPECT_SECURE === "false", /Secure/i.test(sc) ? "Secure present" : "Secure absent");
const token = sc.split(";")[0].split("=").slice(1).join("=");
check("3d. the same token under the production cookie name is NOT accepted", (await http("/auth/me", { cookie: `hc_session=${token}` })).status === 401);
check("3e. the staging cookie is accepted", (await http("/auth/me", { cookie: A.cookie })).status === 200);

// 4. Add units by count (the Owner's simple path)
const quick = await http("/rooms/quick-setup", { method: "POST", cookie: A.cookie, json: { propertyId: A.propertyId, groups: [{ name: "Smoke Standard", basePrice: 6500, maxAdults: 2, count: 12, labelPrefix: "SS-" }, { name: "Smoke Deluxe", basePrice: 11000, maxAdults: 3, count: 8, labelPrefix: "SD-" }] } });
check("4. 12 + 8 units added in one step", quick.status === 201 && quick.data.totalUnits === 20, `${quick.status}`);

// 5. Excel import of a fictional ~30-unit workbook
const fd = new FormData();
fd.append("file", new Blob([readFileSync(`${WB}/pilot-30-units.xlsx`)]), "pilot-30-units.xlsx");
let t0 = performance.now();
const prev = await http(`/imports/ACCOMMODATION/validate?propertyId=${A.propertyId}`, { method: "POST", cookie: A.cookie, body: fd });
check("5a. upload + preview (nothing written yet)", prev.status === 201 && prev.data.status === "VALIDATED" && prev.data.createRows === 34, `${prev.data.createRows} would create, ${ms(t0)} ms`);
t0 = performance.now();
const conf = await http(`/imports/jobs/${prev.data.id}/confirm?propertyId=${A.propertyId}`, { method: "POST", cookie: A.cookie, json: {} });
check("5b. confirm creates the 34 records", conf.status === 201 && conf.data.job.status === "COMPLETED", `${ms(t0)} ms`);
const rooms = (await http(`/rooms?propertyId=${A.propertyId}`, { cookie: A.cookie })).data;
check("5c. 50 rooms now exist (20 + 30) in this property", Array.isArray(rooms) && rooms.length === 50, `${rooms.length}`);

// 6. Isolation
const B = await newOrg("B");
check("6a. a second organization sees none of it", (await http(`/rooms?propertyId=${B.propertyId}`, { cookie: B.cookie })).data.length === 0);
check("6b. and gets 404 on the first organization's import job", (await http(`/imports/jobs/${prev.data.id}?propertyId=${B.propertyId}`, { cookie: B.cookie })).status === 404);

const failed = results.filter((r) => !r).length;
console.log(`\nSMOKE: ${results.length - failed} passed, ${failed} failed of ${results.length}`);
process.exit(failed ? 1 : 0);
