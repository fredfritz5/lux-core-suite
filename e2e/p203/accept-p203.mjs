// P2-03 / P2-05 / P2-06 browser acceptance. Isolated test stack only (backend 4014 -> disposable test DB, frontend 8094),
// fictional organizations. Never run against production.
import { chromium } from "playwright-core";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const seed = JSON.parse(fs.readFileSync(new URL("./seed-p203-out.json", import.meta.url), "utf8"));
const H = seed.hotel;
const WEB = "http://127.0.0.1:8094";
const API = "http://127.0.0.1:4014";
const shots = new URL("./shots-p203/", import.meta.url);
fs.mkdirSync(shots, { recursive: true });
const shotPath = (n) => fileURLToPath(new URL(n, shots));
const results = [];
const check = (n, name, ok, detail = "") => {
  results.push({ n, name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${n}. ${name}${detail ? " -- " + detail : ""}`);
};
const browser = await chromium.launch({ channel: "chrome", headless: true });

async function newSession(who, viewport = { width: 1280, height: 900 }, property = null) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  if (property) await ctx.addInitScript((p) => window.localStorage.setItem("hc_selected_property_id", p), property);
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
const api = (page, method, path, body, property) =>
  page.evaluate(
    async ([base, m, p, b, prop]) => {
      const headers = { "Content-Type": "application/json", ...(prop ? { "x-property-id": prop } : {}) };
      const r = await fetch(base + p, { method: m, headers, body: b ? JSON.stringify(b) : undefined, credentials: "include" });
      let json = null;
      try { json = await r.json(); } catch {}
      return { status: r.status, body: json };
    },
    [API, method, path, body, property],
  );
const pageText = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ");
const settle = async (page) => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(1500); };
const go = async (page, path) => { await page.goto(WEB + path, { waitUntil: "domcontentloaded" }); await settle(page); };

try {
  // 1 ------------------------------------------------------------ cleaner: assigned-task notification
  const cleaner = await newSession(H.cleaner, { width: 1280, height: 900 }, H.main);
  await go(cleaner.page, "/dashboard/notifications");
  await cleaner.page.getByTestId("notification-list").waitFor({ timeout: 30000 });
  const t1 = await pageText(cleaner.page);
  check(1, "Cleaner sees the real 'New task assigned' notification (high priority) and 1 unread", /New task assigned/.test(t1) && /high priority/.test(t1) && /1 unread/.test(t1));
  await cleaner.page.screenshot({ path: shotPath("01-cleaner-inbox.png") });
  await cleaner.page.getByRole("button", { name: /^Mark read$/ }).first().click();
  await cleaner.page.getByText("0 unread").waitFor({ timeout: 20000 });
  check(2, "Marking it read updates the unread count to 0 (persisted by the server)", true);
  const mineApi = await api(cleaner.page, "GET", "/my-notifications/unread-count", null, H.main);
  check("2b", "Server agrees: unread-count is 0", mineApi.body?.unreadCount === 0);

  // 3 ------------------------------------------------------------ manager: approval needed; no amounts in the text
  const mgr = await newSession(H.manager, { width: 1280, height: 900 }, H.main);
  await go(mgr.page, "/dashboard/notifications");
  await mgr.page.getByTestId("notification-list").waitFor({ timeout: 30000 });
  const t3 = await pageText(mgr.page);
  check(3, "Manager (can decide refunds) sees 'Approval needed' with no amount or customer text", /Approval needed/.test(t3) && !/600/.test(t3) && !/dish/.test(t3));
  await mgr.page.screenshot({ path: shotPath("03-manager-inbox.png") });
  // the cashier is NOT told to approve their own request
  const cash = await newSession(H.cashier, { width: 1280, height: 900 }, H.main);
  await go(cash.page, "/dashboard/notifications");
  await settle(cash.page);
  const c3 = await pageText(cash.page);
  check("3b", "The cashier who asked is not asked to approve it", !/Approval needed/.test(c3));

  // 4 ------------------------------------------------------------ the decision flows back to the requester
  const dec = await api(mgr.page, "POST", `/approvals/${H.approvalId}/approve`, {}, H.main);
  check(4, "Manager approves via the API (status 200)", dec.status === 200, `status=${dec.status}`);
  await go(cash.page, "/dashboard/notifications");
  await cash.page.getByTestId("notification-list").waitFor({ timeout: 30000 });
  check("4b", "The cashier now sees 'Request approved' in their inbox", /Request approved/.test(await pageText(cash.page)));
  await cash.page.screenshot({ path: shotPath("04-cashier-approved.png") });

  // 5 ------------------------------------------------------------ isolation
  const others = await api(cleaner.page, "GET", "/my-notifications?limit=100", null, H.main);
  const types = new Set((others.body?.items ?? []).map((n) => n.type));
  const mgrFirst = (await api(mgr.page, "GET", "/my-notifications?limit=5", null, H.main)).body?.items?.[0];
  const cross = await api(cleaner.page, "POST", `/my-notifications/${mgrFirst.id}/read`, {}, H.main);
  check(5, "A colleague's inbox is private: the cleaner sees only own types and cannot touch the manager's notification", [...types].every((t) => t.startsWith("work.")) && cross.status === 404, `types=${[...types].join(",")} cross=${cross.status}`);

  // 6 ------------------------------------------------------------ mobile
  const mob = await newSession(H.manager, { width: 375, height: 800 }, H.main);
  await go(mob.page, "/dashboard/notifications");
  await mob.page.getByTestId("notification-list").waitFor({ timeout: 30000 });
  const overflow = await mob.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(6, "Inbox is usable at 375px width (no horizontal overflow)", overflow <= 1, `overflow=${overflow}px`);
  await mob.page.screenshot({ path: shotPath("06-mobile-inbox.png") });
  await mob.ctx.close();

  // 7 ------------------------------------------------------------ operating day: owner sets up and closes
  const own = await newSession(H.owner, { width: 1280, height: 900 }, H.main);
  await go(own.page, "/dashboard/operating-day");
  await own.page.getByTestId("business-date-status").waitFor({ timeout: 30000 });
  const before = await pageText(own.page);
  check(7, "Owner sees the branch has NO time zone and no business date yet (nothing is assumed)", /Not set/.test(before) && /Not started/.test(before));
  await own.page.getByTestId("tz-input").fill("Africa/Nairobi");
  await own.page.getByRole("button", { name: /save time zone/i }).click();
  await own.page.getByTestId("bd-timezone").filter({ hasText: "Africa/Nairobi" }).waitFor({ timeout: 20000 });
  check("7b", "Owner sets Africa/Nairobi through the page", true);
  await own.page.getByTestId("start-business-date").click();
  await own.page.getByTestId("close-panel").waitFor({ timeout: 30000 });
  const day1 = (await own.page.getByTestId("bd-date").innerText()).trim();
  check("7c", "Owner starts the business date; it is a real date", /^\d{4}-\d{2}-\d{2}$/.test(day1), day1);
  const panel = await own.page.getByTestId("close-panel").innerText();
  check("7d", "The close panel says it is an operating-date change only (no financial close claimed)", /operating-date change only/i.test(panel) && /accounting close/i.test(panel));
  await own.page.screenshot({ path: shotPath("07-operating-day.png") });
  await own.page.getByTestId("close-day").click();
  await own.page.waitForFunction((d) => document.querySelector('[data-testid="bd-date"]')?.textContent?.trim() !== d, day1, { timeout: 20000 });
  const day2 = (await own.page.getByTestId("bd-date").innerText()).trim();
  const expected = new Date(Date.parse(day1) + 86400000).toISOString().slice(0, 10);
  check("7e", "Closing the day advanced the business date by exactly one day", day2 === expected, `${day1} -> ${day2}`);

  // 8 ------------------------------------------------------------ operating day: a cashier can SEE but not change
  await go(cash.page, "/dashboard/operating-day");
  await cash.page.getByTestId("business-date-status").waitFor({ timeout: 30000 });
  const ct = await pageText(cash.page);
  const closeAttempt = await api(cash.page, "POST", "/business-date/close", { expectedBusinessDate: day2, expectedVersion: 1 }, H.main);
  const tzAttempt = await api(cash.page, "PUT", "/business-date/timezone", { timezone: "Europe/London" }, H.main);
  check(8, "Cashier sees the business date but has no set-up or close controls; the API refuses both (403)", ct.includes(day2) && !(await cash.page.getByTestId("close-panel").count()) && closeAttempt.status === 403 && tzAttempt.status === 403, `close=${closeAttempt.status} tz=${tzAttempt.status}`);

  // 9 ------------------------------------------------------------ cleaner cannot open the page
  await go(cleaner.page, "/dashboard/operating-day");
  const cl = await pageText(cleaner.page);
  const clApi = await api(cleaner.page, "GET", "/business-date", null, H.main);
  check(9, "A cleaner (no payment role) is denied the operating-day page and API", (/don.t have access|not available|access/i.test(cl) && !(await cleaner.page.getByTestId("business-date-status").count())) && clApi.status === 403, `api=${clApi.status}`);

  // 10 ----------------------------------------------------------- charge to room from the Restaurant POS
  await go(cash.page, "/dashboard/kitchen");
  const card = cash.page.locator("div", { hasText: "Table 4" }).filter({ has: cash.page.getByRole("button", { name: /charge to room/i }) }).last();
  await card.getByRole("button", { name: /charge to room/i }).first().waitFor({ timeout: 40000 });
  await card.getByRole("button", { name: /charge to room/i }).first().click();
  await card.locator("select").last().selectOption({ label: "Room 12" });
  await cash.page.getByText("Jane Mwangi").first().waitFor({ timeout: 20000 });
  check(10, "Cashier opens Charge to room on the Restaurant order, picks Room 12 and the guest's name is shown for confirmation", true);
  await cash.page.screenshot({ path: shotPath("10-charge-confirm.png") });
  await cash.page.getByRole("button", { name: /confirm charge to room/i }).first().click();
  await cash.page.getByText(/Charged to room 12/i).first().waitFor({ timeout: 20000 });
  const list = await api(cash.page, "GET", `/room-charges?reservationId=${H.stayMain.res}`, null, H.main);
  const posted = list.body?.items?.[0];
  check("10b", "The charge is recorded: Restaurant unit, 900.00, POSTED, no payment collected", posted?.businessUnitId === "restaurant" && posted?.amount === "900.00" && posted?.status === "POSTED" && posted?.paymentCollected === false, JSON.stringify({ bu: posted?.businessUnitId, amt: posted?.amount }));

  // 11 ----------------------------------------------------------- boundaries
  const annex = await newSession(H.annexCashier, { width: 1280, height: 900 }, H.annex);
  const wrongProp = await api(annex.page, "POST", "/room-charges", { sourceType: "kitchen_order", sourceId: H.order2, reservationId: H.stayAnnex.res, idempotencyKey: "annex-attempt-0001" }, H.annex);
  const wrongStay = await api(cash.page, "POST", "/room-charges", { sourceType: "kitchen_order", sourceId: H.order2, reservationId: H.stayAnnex.res, idempotencyKey: "main-wrong-stay-01" }, H.main);
  const dup = await api(cash.page, "POST", "/room-charges", { sourceType: "kitchen_order", sourceId: H.order, reservationId: H.stayMain.res, idempotencyKey: "second-click-key-0001" }, H.main);
  check(11, "Other-branch cashier cannot charge Main's sale (404); a stay at another branch is refused (404); a second click does not charge twice (200, same posting)", wrongProp.status === 404 && wrongStay.status === 404 && dup.status === 200 && dup.body?.id === posted?.id, `annex=${wrongProp.status} stay=${wrongStay.status} dup=${dup.status}`);

  fs.writeFileSync(fileURLToPath(new URL("./accept-p203-results.json", import.meta.url)), JSON.stringify(results, null, 2));
} catch (e) {
  console.log("ERROR", e.message);
  results.push({ n: "error", name: e.message, ok: false });
  fs.writeFileSync(fileURLToPath(new URL("./accept-p203-results.json", import.meta.url)), JSON.stringify(results, null, 2));
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} browser checks passed`);
process.exit(failed.length ? 1 : 0);
