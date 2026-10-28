// WP-8C browser acceptance. Isolated test stack only (backend 4012 -> disposable test DB, frontend 8093),
// fictional organizations. Never run against production.
import { chromium } from "playwright-core";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const seed = JSON.parse(fs.readFileSync(new URL("./seed-out.json", import.meta.url), "utf8"));
const WEB = "http://127.0.0.1:8093";
const API = "http://127.0.0.1:4012";
const shots = new URL("./shots/", import.meta.url);
fs.mkdirSync(shots, { recursive: true });
const shotPath = (n) => fileURLToPath(new URL(n, shots));
const results = [];
const check = (n, name, ok, detail = "") => {
  results.push({ n, name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${n}. ${name}${detail ? " -- " + detail : ""}`);
};

const browser = await chromium.launch({ channel: "chrome", headless: true });

async function newSession(who, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  // The dev build can submit the form natively if clicked before hydration finishes; retry a few times.
  for (let attempt = 1; attempt <= 4; attempt++) {
    await page.goto(WEB + "/dashboard-login", { waitUntil: "networkidle" });
    await page.waitForTimeout(2500 * attempt);
    await page.locator('input[type="email"]').fill(who.email);
    await page.locator('input[type="password"]').fill(seed.password);
    await page.getByRole("button", { name: /sign in/i }).click();
    try {
      await page.waitForURL((u) => u.pathname.startsWith("/dashboard") && !u.pathname.startsWith("/dashboard-login"), { timeout: 20000 });
      break;
    } catch (e) {
      if (attempt === 4) throw e;
    }
  }
  await page.waitForLoadState("networkidle").catch(() => {});
  return { ctx, page };
}

const apiStatus = (page, path, init = {}, property) =>
  page.evaluate(
    async ([api, p, i, prop]) => {
      const headers = { ...(i.headers || {}), ...(prop ? { "x-property-id": prop } : {}) };
      const r = await fetch(api + p, { ...i, headers, credentials: "include" });
      return r.status;
    },
    [API, path, init, property],
  );

const pageText = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ");
async function settle(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1500);
}

try {
  // 1 ---------------------------------------------------------------- Owner signs in
  const own = await newSession(seed.hotel.owner);
  await settle(own.page);
  check(1, "Owner signs in and lands in the dashboard", own.page.url().includes("/dashboard"), own.page.url().replace(WEB, ""));
  await own.page.screenshot({ path: shotPath("01-owner.png") });

  // Employee session opened BEFORE any change (to prove the update needs no fresh login)
  const wan = await newSession(seed.hotel.waiter);
  await settle(wan.page);
  await wan.page.goto(`${WEB}/dashboard/payments`, { waitUntil: "domcontentloaded" });
  await settle(wan.page);
  const beforeTxt = await pageText(wan.page);
  const deniedBefore = /You don.t have access/i.test(beforeTxt);
  const apiBefore = await apiStatus(wan.page, "/payments", {}, seed.hotel.main);
  check("3a", "Before the change the waiter cannot use Payments (UI denies, API 403)", deniedBefore && apiBefore === 403, `api=${apiBefore}`);

  // 2 -------------------------------------------------------------- Manager views staff assignments
  const gm = await newSession(seed.hotel.gm);
  await gm.page.goto(`${WEB}/dashboard/restaurant/staff`, { waitUntil: "domcontentloaded" });
  await settle(gm.page);
  const row = gm.page.locator("tr", { hasText: "Wanjiru Waiter" });
  const rolesBtn = row.getByRole("button", { name: /roles\s*&?\s*access/i });
  await rolesBtn.waitFor({ timeout: 30000 });
  await rolesBtn.click();
  await gm.page.getByTestId("staff-role-assignments").waitFor({ timeout: 20000 });
  await gm.page.getByText("No extra roles").waitFor({ timeout: 20000 }).catch(() => {});
  const t2 = await pageText(gm.page);
  check(2, "Manager (GM) opens the staff member's Roles & access and sees the primary role and 'No extra roles'", /Primary/.test(t2) && /No extra roles/.test(t2));
  await gm.page.screenshot({ path: shotPath("02-gm-roles.png") });

  // 3 ------------------------------------------------------------- Manager assigns a second role
  const pick = async (label, option) => {
    await gm.page.getByLabel(label, { exact: true }).click();
    await gm.page.getByRole("option", { name: option }).click();
  };
  await pick("Role", /^Cashier/);
  await pick("Branch", "Main Hotel");
  await gm.page.getByRole("button", { name: /add role/i }).click();
  await gm.page.locator('[data-testid="assignment-row"]').first().waitFor({ timeout: 20000 });
  const t3 = await pageText(gm.page);
  check(3, "Manager assigns Cashier at Main Hotel; the extra role appears", /Cashier/.test(t3) && /Main Hotel/.test(t3) && /Extra/.test(t3));

  // 4 --------------------------------------------------- Employee's workspace updates (no fresh login)
  await wan.page.goto(`${WEB}/dashboard/payments`, { waitUntil: "domcontentloaded" });
  await settle(wan.page);
  const apiAfter = await apiStatus(wan.page, "/payments", {}, seed.hotel.main);
  const afterTxt = await pageText(wan.page);
  const accessUi = !/don.t have access/i.test(afterTxt);
  check(4, "Same session, no re-login: the employee now reaches Payments (API no longer 403)", apiAfter !== 403 && accessUi, `api=${apiAfter}`);
  await wan.page.screenshot({ path: shotPath("04-employee-after.png") });

  // 5 ------------------------------------------------------------------- Restaurant-only user
  const rw = await newSession(seed.restaurant.waiter);
  await settle(rw.page);
  const landing5 = new URL(rw.page.url()).pathname;
  const rtxt = await pageText(rw.page);
  const hasAccommodationNav = /Front Desk|Reservations|Housekeeping|Accommodation/i.test(rtxt);
  const kitchenOk = (await apiStatus(rw.page, "/kitchen-orders", {}, seed.restaurant.branch)) !== 403;
  await rw.page.goto(`${WEB}/dashboard/frontdesk`, { waitUntil: "domcontentloaded" });
  await settle(rw.page);
  const fdTxt = await pageText(rw.page);
  check(5, "Restaurant-only user: lands in a workspace, sees no Accommodation navigation, Front Desk is refused", !hasAccommodationNav && /You don.t have access/i.test(fdTxt), `landing=${landing5} kitchenApiAllowed=${kitchenOk}`);
  await rw.page.screenshot({ path: shotPath("05-restaurant-only.png") });

  // 6 ---------------------------------------------------------- Two roles, two authorized workspaces
  const mw = await newSession(seed.hotel.multi);
  await settle(mw.page);
  const accessMain = await mw.page.evaluate(async ([api]) => (await (await fetch(api + "/my-access", { credentials: "include" })).json()), [API]);
  const branchesSeen = accessMain.branches.map((b) => b.propertyId).sort();
  const mainRes = accessMain.branches.find((b) => b.propertyId === seed.hotel.main)?.resources ?? [];
  const annexRes = accessMain.branches.find((b) => b.propertyId === seed.hotel.annex)?.resources ?? [];
  const kitchenAtMain = (await apiStatus(mw.page, "/restaurant/tables", {}, seed.hotel.main)) !== 403;
  const kitchenAtAnnex = (await apiStatus(mw.page, "/restaurant/tables", {}, seed.hotel.annex)) === 403;
  const reserveAtAnnex = (await apiStatus(mw.page, "/reservations", {}, seed.hotel.annex)) !== 403;
  const reserveAtMain = (await apiStatus(mw.page, "/reservations", {}, seed.hotel.main)) === 403;
  check(6, "Two roles: waiter at Main Hotel + reception at Beach Annex; each workspace works only where granted", branchesSeen.length === 2 && mainRes.includes("kitchen_orders") && !mainRes.includes("reservations") && annexRes.includes("reservations") && !annexRes.includes("kitchen_orders") && kitchenAtMain && kitchenAtAnnex && reserveAtAnnex && reserveAtMain, `main-kitchen=${kitchenAtMain} annex-kitchen-denied=${kitchenAtAnnex} annex-reservations=${reserveAtAnnex} main-reservations-denied=${reserveAtMain}`);
  // UI: switch branch via the stored selection and reload; the Annex shows the Front Desk workspace.
  await mw.page.evaluate((id) => localStorage.setItem("hc_selected_property_id", id), seed.hotel.annex);
  await mw.page.goto(`${WEB}/dashboard/frontdesk`, { waitUntil: "domcontentloaded" });
  await settle(mw.page);
  const annexTxt = await pageText(mw.page);
  check("6b", "UI: at Beach Annex the Front Desk page opens for the two-role user", !/don.t have access/i.test(annexTxt) && /Front Desk|Arrivals|Departures/i.test(annexTxt));
  await mw.page.screenshot({ path: shotPath("06-multi-annex.png") });
  await mw.page.evaluate((id) => localStorage.setItem("hc_selected_property_id", id), seed.hotel.main);

  // 7 ------------------------------------------------------ Another property's records
  const w7 = await apiStatus(wan.page, "/reservations", {}, seed.hotel.annex);
  const w7b = await apiStatus(wan.page, "/rooms", {}, seed.hotel.annex);
  check(7, "A single-branch user cannot read another branch's records (403 on Beach Annex)", w7 === 403 && w7b === 403, `reservations=${w7} rooms=${w7b}`);

  // 8 ------------------------------------------------------ Another Business Unit's operations
  const bar = await apiStatus(wan.page, "/bar/areas", {}, seed.hotel.main);
  await wan.page.goto(`${WEB}/dashboard/bar/areas`, { waitUntil: "domcontentloaded" });
  await settle(wan.page);
  const barTxt = await pageText(wan.page);
  check(8, "A Restaurant waiter cannot use Bar operations (API 403, UI refuses)", bar === 403 && /You don.t have access/i.test(barTxt), `api=${bar}`);

  // 10 ----------------------------------------------- Unauthorized assignment requests refused
  const wanStaff = seed.hotel.waiter.staffId;
  const post = (page, staffId, body, prop) => apiStatus(page, `/staff/${staffId}/role-assignments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, prop);
  const s10a = await post(wan.page, seed.hotel.bar.staffId, { roleKey: "RECEPTION", propertyId: seed.hotel.main }, seed.hotel.main); // no staff permission
  const s10b = await post(gm.page, seed.hotel.gm.staffId, { roleKey: "RECEPTION", propertyId: seed.hotel.main }, seed.hotel.main); // self
  const s10c = await post(gm.page, seed.hotel.bar.staffId, { roleKey: "OWNER", propertyId: seed.hotel.main }, seed.hotel.main); // bypass role
  const s10d = await post(gm.page, seed.hotel.bar.staffId, { roleKey: "RECEPTION", propertyId: seed.hotel.annex }, seed.hotel.main); // other branch than context
  check(10, "Unauthorized assignment requests are refused (no staff permission, self-grant, Owner role, other branch)", s10a === 403 && s10b === 403 && s10c === 400 && [403, 404].includes(s10d), `noPermission=${s10a} self=${s10b} owner=${s10c} otherBranch=${s10d}`);

  // 9 --------------------------------------------- Revocation without a fresh login
  const revokeBtn = gm.page.getByRole("button", { name: /^Remove Cashier/ });
  await revokeBtn.click();
  await gm.page.getByRole("button", { name: /confirm remove/i }).click();
  await gm.page.locator('[data-testid="assignment-row"]').first().waitFor({ state: "detached", timeout: 20000 });
  const apiRevoked = await apiStatus(wan.page, "/payments", {}, seed.hotel.main);
  await wan.page.goto(`${WEB}/dashboard/payments`, { waitUntil: "domcontentloaded" });
  await settle(wan.page);
  const revTxt = await pageText(wan.page);
  check(9, "Revoking the role removes access on the employee's very next request, without re-login", apiRevoked === 403 && /You don.t have access/i.test(revTxt), `api=${apiRevoked}`);
  await gm.page.screenshot({ path: shotPath("09-gm-after-revoke.png") });

  // 12-15 ----------------------------------------------------------- Phase 1(b): granular order permissions (browser session, real UI sign-in)
  const nina = await newSession(seed.hotel.nina);
  await settle(nina.page);
  const ninaLanding = new URL(nina.page.url()).pathname;
  const listIds = async (page) => page.evaluate(async ([api, main]) => (await (await fetch(api + "/kitchen-orders", { credentials: "include", headers: { "x-property-id": main } })).json()).map((o) => o.id), [API, seed.hotel.main]);
  const seen = await listIds(nina.page);
  check(12, "Narrow waiter signs in to a workspace and SEES only their own order", !ninaLanding.includes("access-unavailable") && seen.includes(seed.hotel.orderNina) && !seen.includes(seed.hotel.orderNed), "landing=" + ninaLanding + " seen=" + seen.length);
  const holdOwn = await apiStatus(nina.page, "/kitchen-orders/" + seed.hotel.orderNina + "/hold", { method: "PATCH" }, seed.hotel.main);
  const holdOther = await apiStatus(nina.page, "/kitchen-orders/" + seed.hotel.orderNed + "/hold", { method: "PATCH" }, seed.hotel.main);
  check(13, "Waiter can hold their own order, not another waiter's (404)", holdOwn === 200 && holdOther === 404, "own=" + holdOwn + " other=" + holdOther);
  const pay = await apiStatus(nina.page, "/kitchen-orders/" + seed.hotel.orderNina + "/pay", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ method: "CASH" }) }, seed.hotel.main);
  const voidS = await apiStatus(nina.page, "/kitchen-orders/" + seed.hotel.orderNina + "/void", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: "x" }) }, seed.hotel.main);
  const stations = await apiStatus(nina.page, "/kitchen-stations", {}, seed.hotel.main);
  check(14, "Order-taking grants no settlement, void or kitchen-station access (all 403)", pay === 403 && voidS === 403 && stations === 403, "pay=" + pay + " void=" + voidS + " stations=" + stations);
  await nina.page.goto(WEB + "/dashboard/payments", { waitUntil: "domcontentloaded" });
  await settle(nina.page);
  check(15, "UI: the waiter is refused the Payments workspace", /You don.t have access/i.test(await pageText(nina.page)));
  const gmCross = await apiStatus(gm.page, "/kitchen-orders/" + seed.hotel.orderNed + "/hold", { method: "PATCH" }, seed.hotel.annex);
  check(16, "A Main Hotel manager naming the Beach Annex cannot touch a Main Hotel order through it (refused or not found)", gmCross === 403 || gmCross === 404, "status=" + gmCross);

  // 11 -------------------------------------------------------------- Mobile width
  const mob = await newSession(seed.hotel.multi, { width: 375, height: 812 });
  await settle(mob.page);
  const overflow = await mob.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const menu = mob.page.getByRole("button", { name: /open navigation menu/i });
  const hasMenu = (await menu.count()) > 0;
  let navLinks = 0;
  if (hasMenu) {
    await menu.first().click();
    await mob.page.waitForTimeout(600);
    navLinks = await mob.page.locator("a[href^='/dashboard']").count();
  }
  await mob.page.screenshot({ path: shotPath("11-mobile-nav.png") });
  check(11, "Mobile (375px): no horizontal overflow, navigation menu opens and lists workspaces", overflow <= 1 && hasMenu && navLinks > 0, `overflowPx=${overflow} menu=${hasMenu} links=${navLinks}`);
  // And the Roles & access section stays usable at 375px.
  const mobGm = await newSession(seed.hotel.gm, { width: 375, height: 812 });
  await mobGm.page.goto(`${WEB}/dashboard/restaurant/staff`, { waitUntil: "domcontentloaded" });
  await settle(mobGm.page);
  const rb = mobGm.page.locator("tr", { hasText: "Wanjiru Waiter" }).getByRole("button", { name: /roles\s*&?\s*access/i });
  const rbVisible = (await rb.count()) > 0;
  if (rbVisible) {
    await rb.first().scrollIntoViewIfNeeded();
    await rb.first().click();
    await mobGm.page.getByTestId("staff-role-assignments").waitFor({ timeout: 20000 });
    const bw = await mobGm.page.getByTestId("staff-role-assignments").boundingBox();
    check("11b", "Mobile (375px): the Roles & access dialog fits the screen", bw && bw.width <= 375, `width=${bw?.width}`);
    await mobGm.page.screenshot({ path: shotPath("11b-mobile-roles.png") });
  } else {
    check("11b", "Mobile (375px): the Roles & access button is reachable", false, "button not found");
  }
} catch (e) {
  console.log("ERROR", e.message.split("\n")[0]);
  results.push({ n: "error", name: e.message.split("\n")[0], ok: false });
} finally {
  await browser.close();
  fs.writeFileSync(new URL("./accept-results.json", import.meta.url), JSON.stringify(results, null, 2));
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
}
