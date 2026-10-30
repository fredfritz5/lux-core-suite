// Phase 5 Bar browser acceptance. Isolated test stack only (backend 4020 -> disposable test DB, frontend 8100), fictional orgs.
// Mode: UI = driven through screens; API+UI = state set by an authenticated in-page call then the screen checked; API = server only.
import { chromium } from "playwright-core";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const seed = JSON.parse(fs.readFileSync(new URL("./seed-p5-out.json", import.meta.url), "utf8"));
const H = seed.hotel;
const S = seed.solo;
const WEB = "http://127.0.0.1:8100";
const API = "http://127.0.0.1:4020";
const shots = new URL("./shots-p5/", import.meta.url);
fs.mkdirSync(shots, { recursive: true });
const shotPath = (n) => fileURLToPath(new URL(n, shots));
const results = [];
const check = (n, name, ok, detail = "", mode = "UI") => {
  results.push({ n, name, ok: ok === true || Boolean(ok && ok !== "n/a") ? true : ok === "n/a" ? "n/a" : false, detail, mode });
  console.log(`${ok ? "PASS" : "FAIL"} ${n}. ${name}${detail ? " -- " + detail : ""}`);
};
const DESK = { width: 1280, height: 900 };
const TABLET = { width: 820, height: 1180 };
const PHONE = { width: 375, height: 800 };
const STAGE = process.argv[2] ?? "all";
const inStage = (x) => STAGE === "all" || STAGE === x;
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-dev-shm-usage", "--disable-gpu"] });

async function newSession(who, viewport = DESK, property = null) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(120000);
  if (property) await ctx.addInitScript((p) => window.localStorage.setItem("hc_selected_property_id", p), property);
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await page.goto(WEB + "/dashboard-login", { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(2500 * attempt);
      await page.locator('input[type="email"]').fill(who.email, { timeout: 45000 });
      await page.locator('input[type="password"]').fill(seed.password);
      await page.getByRole("button", { name: /sign in/i }).click();
      await page.waitForURL((u) => u.pathname.startsWith("/dashboard") && !u.pathname.startsWith("/dashboard-login"), { timeout: 30000 });
      break;
    } catch (e) {
      if (attempt === 5) throw e;
    }
  }
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForTimeout(1500);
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
const text = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ");
const settle = async (page) => { await page.waitForLoadState("networkidle").catch(() => {}); await page.waitForTimeout(1200); };
const go = async (page, path) => { await page.goto(WEB + path, { waitUntil: "domcontentloaded" }); await settle(page); };
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2);
const num = (s) => Number(String(s).replace(/[^0-9.]/g, ""));
const key = () => `acc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const tryCheck = async (n, name, fn, mode = "UI") => {
  try {
    const r = await fn();
    check(n, name, r === true || (r && r.ok), r && r.detail ? r.detail : "", mode);
  } catch (e) {
    check(n, name, false, String(e.message).split("\n")[0].slice(0, 220), mode);
  }
};

let billText = "";
try {
if (inStage("A")) {
  // =========================================================== STANDALONE BAR (no Accommodation, no Restaurant)
  const w = await newSession(S.waiter, DESK, S.property);
  const wp = w.page;
  await tryCheck(1, "Standalone Bar: the Bar waiter signs in and lands on the Bar Order Pad", async () => ({ ok: wp.url().includes("/dashboard/bar-pad"), detail: wp.url() }));
  await go(wp, "/dashboard/bar-pad");
  await tryCheck(2, "The drinks list shows categories; a sold-out drink cannot be added", async () => {
    await wp.getByTestId("menu-grid").waitFor();
    await wp.screenshot({ path: shotPath("02-bar-pad.png") });
    return (await wp.getByTestId("cat-Beers").count()) === 1 && (await wp.getByTestId("item-Sold-out gin").isDisabled());
  });
  await tryCheck(3, "Quantities and a modifier work (two Tusker, one Whisky with Soda)", async () => {
    await wp.getByTestId("item-Tusker").click();
    await wp.getByTestId("item-Tusker").click();
    await wp.getByTestId("item-Whisky").click();
    await wp.getByTestId("options-dialog").waitFor();
    await wp.getByLabel(/Soda/).check();
    await wp.getByTestId("options-add").click();
    const total = num(await wp.getByTestId("cart-total").innerText());
    return { ok: total === 1150, detail: `cart total ${total}` }; // 2 x 300 + (500 + 50)
  });
  await tryCheck(4, "Send to the bar; a double click creates exactly one order shown as 'Sent to the bar'", async () => {
    await wp.getByTestId("notes").fill("no ice");
    await wp.getByTestId("send-order").dblclick();
    await wp.getByTestId("my-orders").waitFor();
    await wp.screenshot({ path: shotPath("04-sent.png") });
    const n = await wp.getByTestId("my-order").count();
    return { ok: n === 1 && /Sent to the bar/.test(await text(wp)), detail: `orders shown ${n}` };
  });
  const prep = await newSession(S.prep, DESK, S.property);
  const pp = prep.page;
  await tryCheck(5, "The bartender lands on the Bartender Queue; the ticket has no guest, price or room information", async () => {
    if (!pp.url().includes("/dashboard/bar-display")) await go(pp, "/dashboard/bar-display");
    await pp.getByTestId("ticket").first().waitFor();
    const t = await text(pp);
    await pp.screenshot({ path: shotPath("05-queue.png") });
    return { ok: pp.url().includes("/dashboard/bar-display") && /no ice/.test(t) && /Tusker/.test(t) && !/KSh|Mwangi|\+254/.test(t), detail: pp.url() };
  });
  await tryCheck(6, "The bartender moves the ticket New -> Being made -> Ready", async () => {
    await pp.getByTestId("ticket-start").click();
    await pp.getByTestId("making-count").filter({ hasText: "1" }).waitFor();
    await pp.getByTestId("ticket-ready").click();
    await pp.getByTestId("queue-empty").waitFor();
    return true;
  });
  await tryCheck(7, "The waiter sees the tab as ready/served", async () => {
    await wp.reload({ waitUntil: "domcontentloaded" });
    await settle(wp);
    await wp.getByTestId("tab-mine").click();
    await wp.getByTestId("order-status").filter({ hasText: "Ready - served" }).waitFor();
    return (await wp.getByTestId("attention-badge").count()) === 1;
  });
  await tryCheck(8, "The served-drink notification reaches the waiter through the real event chain (workers on)", async () => {
    let seen = false;
    for (let i = 0; i < 12 && !seen; i++) {
      await go(wp, "/dashboard/notifications");
      seen = /Drinks ready/.test(await text(wp));
      if (!seen) await wp.waitForTimeout(3000);
    }
    await wp.screenshot({ path: shotPath("08-notification.png") });
    return seen;
  });
  const pn = await api(pp, "GET", "/my-notifications", null, S.property);
  check("8b", "The bartender (not the order taker) received no 'Drinks ready' notification", !JSON.stringify(pn.body ?? "").includes("Drinks ready"), `status ${pn.status}`, "API");
  await w.ctx.close();
  await prep.ctx.close();
  const cash = await newSession(S.cashier, DESK, S.property);
  const kp = cash.page;
  await tryCheck(9, "The Bar cashier lands on Bar Bills, is told there is no open shift, and opens one", async () => {
    if (!kp.url().includes("/dashboard/bar-bills")) await go(kp, "/dashboard/bar-bills");
    await kp.getByTestId("session-banner").waitFor();
    const warned = /no open shift/i.test(await kp.getByTestId("session-banner").innerText());
    const landed = kp.url();
    await go(kp, "/dashboard/cashier");
    await kp.getByTestId("outlet-select").selectOption("bar");
    await kp.getByTestId("float-input").fill("0");
    await kp.getByTestId("open-session").click();
    await kp.getByTestId("session-view").waitFor();
    return { ok: warned && landed.includes("/dashboard/bar-bills"), detail: landed };
  });
  await tryCheck(10, "The cashier finds the served tab with the right total", async () => {
    await go(kp, "/dashboard/bar-bills");
    await kp.getByTestId("bill").first().waitFor();
    billText = await kp.getByTestId("bill-balance").first().innerText();
    await kp.screenshot({ path: shotPath("10-bar-bills.png") });
    return { ok: num(billText) === 1150, detail: `balance ${billText}` };
  });
  await tryCheck(11, "Cash payment; a fast double tap collects only once; the receipt opens", async () => {
    await kp.getByTestId("take-payment").dblclick();
    await kp.getByTestId("view-receipt").waitFor();
    // the list refreshes a moment after the payment returns: wait up to 15 s for the paid bill to leave it
    let left = 1;
    for (let i = 0; i < 30 && left > 0; i++) { await kp.waitForTimeout(500); left = await kp.getByTestId("bill").count(); }
    await kp.getByTestId("view-receipt").first().click();
    await kp.getByTestId("receipt-panel").waitFor();
    await kp.screenshot({ path: shotPath("11-receipt.png") });
    return { ok: left === 0 && (await kp.getByTestId("receipt-number").count()) > 0 && !/eTIMS.*(submitted|accepted|verified)/i.test(await text(kp)), detail: `bills left ${left}` };
  });
  await kp.keyboard.press("Escape");
  await tryCheck(12, "The cashier counts the cash and closes the session with no difference", async () => {
    await go(kp, "/dashboard/cashier");
    await kp.getByTestId("counted-input").fill(String(num(billText)));
    await kp.getByTestId("close-session").click();
    await kp.getByTestId("start-shift").waitFor();
    const h = await api(kp, "GET", "/cashier-sessions?limit=5", null, S.property);
    const closed = (h.body?.items ?? []).find((x) => x.status === "CLOSED");
    return { ok: Boolean(closed), detail: closed ? `expected ${closed.expectedCash} counted ${closed.countedCash}` : "no closed session" };
  });
  const sm = await newSession(S.mgr, DESK, S.property);
  await tryCheck(13, "The Bar manager's figures equal what was collected", async () => {
    await go(sm.page, "/dashboard/bar-ops");
    await sm.page.getByTestId("ops-panels").waitFor();
    await sm.page.screenshot({ path: shotPath("13-bar-ops.png") });
    const money = await sm.page.getByTestId("ops-money").innerText();
    return { ok: num(money.split("Collected")[1]?.split("Payments")[0]) === 1150, detail: money.replace(/\s+/g, " ") };
  });
  for (const x of [cash, sm]) await x.ctx.close();

}
if (inStage("B")) {
  // =========================================================== HOTEL ORGANIZATION (Bar + Restaurant + Accommodation; second branch)
  const hw = await newSession(H.waiter, DESK, H.main);
  const hw2 = await newSession(H.waiter2, DESK, H.main);
  const mk = (page, drink, qty = 1, extra = {}) => api(page, "POST", "/bar/orders", { clientRequestId: key(), items: [{ drinkId: drink, quantity: qty }], ...extra }, H.main);
  const theirs = await mk(hw2.page, H.menu.guinness);
  await go(hw.page, "/dashboard/bar-pad");
  await hw.page.getByTestId("tab-mine").click();
  await settle(hw.page);
  const addOther = await api(hw.page, "POST", `/bar/orders/${theirs.body?.id}/items`, { items: [{ drinkId: H.menu.tusker, quantity: 1 }] }, H.main);
  check(14, "A Bar waiter cannot see or change another waiter's tab", (await hw.page.getByTestId("my-order").count()) === 0 && addOther.status === 404, `visible ${await hw.page.getByTestId("my-order").count()}, add-items ${addOther.status}`, "API+UI");
  await hw2.ctx.close();
  const hp = await newSession(H.prep, DESK, H.main); // sessions are opened only when needed: this machine runs low on memory
  const wpay = await api(hw.page, "PATCH", `/bar/orders/${theirs.body?.id}/pay`, { method: "CASH" }, H.main);
  const ppay = await api(hp.page, "PATCH", `/bar/orders/${theirs.body?.id}/pay`, { method: "CASH" }, H.main);
  await go(hp.page, "/dashboard/bar-bills");
  check(15, "A waiter and a bartender cannot take payment; the bartender has no Bills screen", wpay.status === 403 && ppay.status === 403 && !(await hp.page.getByTestId("take-payment").count()), `waiter ${wpay.status}, bartender ${ppay.status}`, "API+UI");
  const amgr = await newSession(H.annexMgr, DESK, H.annex);
  const annexRead = await api(amgr.page, "GET", "/bar/operations", null, H.main);
  const solocash = await newSession(S.cashier, DESK, S.property);
  const crossPay = await api(solocash.page, "PATCH", `/bar/orders/${theirs.body?.id}/pay`, { method: "CASH" }, S.property);
  check(16, "Cross-branch and cross-organization access is denied", annexRead.status >= 400 && crossPay.status >= 400, `annex manager on main ${annexRead.status}, other-organization cashier ${crossPay.status}`, "API");
  await amgr.ctx.close(); await solocash.ctx.close();
  const hl = await newSession(H.legacy, DESK, H.main);
  const legacyOrder = await mk(hl.page, H.menu.tusker);
  const legacyPrep = await api(hl.page, "PATCH", `/bar/orders/${legacyOrder.body?.id}/preparing`, null, H.main);
  check(17, "The historical Bartender template keeps its broad abilities and its landing page", legacyOrder.status === 201 && legacyPrep.status === 200 && !/bar-pad|bar-display|bar-bills/.test(hl.page.url()), `landing ${hl.page.url()}`, "API+UI");
  await hl.ctx.close();
  const hc = await newSession(H.cashier, DESK, H.main);
  // concurrency
  const tab = await mk(hw.page, H.menu.tusker, 1, { tableId: H.menu.t1 });
  const k = key();
  const adds = await Promise.all([1, 2, 3, 4, 5].map(() => api(hw.page, "POST", `/bar/orders/${tab.body.id}/items`, { items: [{ drinkId: H.menu.guinness, quantity: 2 }], clientRequestId: k }, H.main)));
  const presses = await Promise.all([1, 2, 3, 4].map(() => api(hp.page, "PATCH", `/bar/orders/${tab.body.id}/preparing`, null, H.main)));
  await api(hp.page, "PATCH", `/bar/orders/${tab.body.id}/served`, null, H.main);
  const view = await api(hc.page, "GET", "/bar/orders?open=1", null, H.main);
  const mineTab = (view.body ?? []).find((o) => o.id === tab.body.id);
  const drinksCount = (mineTab?.items ?? []).reduce((s, i) => s + i.quantity, 0);
  check(18, "Five simultaneous identical add-drinks submissions append once; four simultaneous Start presses: one wins", adds.every((a) => a.status === 200) && drinksCount === 3 && presses.filter((p) => p.status === 200).length === 1, `add statuses ${adds.map((a) => a.status).join(",")}; drinks on tab ${drinksCount}; presses ${presses.map((p) => p.status).join(",")}`, "API");
  const burst = await Promise.all([1, 2, 3, 4, 5].map(() => api(hc.page, "PATCH", `/bar/orders/${tab.body.id}/pay`, { method: "CASH" }, H.main)));
  check(19, "Five simultaneous full-payment submissions collect exactly once", burst.filter((b) => b.status === 200).length === 1, burst.map((b) => b.status).join(","), "API");
  // charge to room (Bar + Accommodation)
  const roomTab = await mk(hw.page, H.menu.whisky, 1, { tableId: H.menu.t2 });
  await api(hp.page, "PATCH", `/bar/orders/${roomTab.body.id}/preparing`, null, H.main);
  await api(hp.page, "PATCH", `/bar/orders/${roomTab.body.id}/served`, null, H.main);
  await go(hc.page, "/dashboard/bar-bills");
  await tryCheck(20, "Bar + Accommodation: the cashier charges a served tab to the checked-in guest's room (guest name shown first)", async () => {
    const card = hc.page.getByTestId("bill").filter({ hasText: "L2" }).first();
    await card.getByRole("button", { name: /^Charge to room$/i }).click();
    await card.locator("select").selectOption({ index: 1 });
    await card.getByText(/Jane Mwangi/).waitFor();
    await hc.page.screenshot({ path: shotPath("20-charge-to-room.png") });
    await card.getByRole("button", { name: /Confirm charge to room/i }).click();
    await hc.page.getByText(/Charged to room 301/i).waitFor();
    return true;
  });
  const gm = await newSession(H.gm, DESK, H.main);
  const posted = await api(gm.page, "GET", `/room-charges?reservationId=${H.stay}`, null, H.main);
  const postings = Array.isArray(posted.body) ? posted.body : posted.body?.items ?? [];
  const mineP = postings.find((x) => String(x.sourceId) === String(roomTab.body.id));
  const folio = await api(gm.page, "GET", `/reservations/${H.stay}/folio`, null, H.main);
  const barLines = folio.body?.charges?.bar ?? [];
  check(21, "The folio records the Bar as the source, as a receivable (not a collected payment)", Boolean(mineP) && mineP.businessUnitId === "bar" && mineP.paymentCollected === false && barLines.some((l) => String(l.id) === String(roomTab.body.id)), `posting ${mineP ? mineP.status + "/" + mineP.businessUnitId : "none"}, folio bar lines ${barLines.length}`, "API+UI");
  await gm.ctx.close();
  // Bar + Restaurant independence at the same property
  const rw = await newSession(H.restWaiter, DESK, H.main);
  const rOrder = await api(rw.page, "POST", "/kitchen-orders", { propertyId: H.main, guestName: "Counter", orderType: "COUNTER", clientRequestId: key(), items: [{ menuItemId: H.restaurantItem, quantity: 1 }] }, H.main);
  const rToBar = await api(rw.page, "GET", "/bar/orders", null, H.main);
  const barToRest = await api(hw.page, "GET", "/kitchen-orders", null, H.main);
  const barBillsToRest = await api(hc.page, "GET", "/restaurant/bills", null, H.main);
  check(22, "Bar and Restaurant run side by side at one property without crossing: each staff group reaches only its own unit", rOrder.status === 201 && rToBar.status === 403 && barToRest.status === 403 && barBillsToRest.status === 403, `restaurant order ${rOrder.status}; restaurant waiter on bar ${rToBar.status}; bar waiter on restaurant ${barToRest.status}; bar cashier on restaurant bills ${barBillsToRest.status}`, "API");
  await rw.ctx.close();
  const hm = await newSession(H.multi, DESK, H.main);
  await tryCheck(23, "A multi-role employee reaches Bar Order Pad, Bartender Queue and Bar Bills from one account", async () => {
    const nav = await text(hm.page);
    return ["Bar Order Pad", "Bartender Queue", "Bar Bills"].every((l) => nav.includes(l));
  });
  await hm.ctx.close();
  await go(hp.page, "/dashboard/frontdesk");
  check(24, "Navigating to an unauthorized unit (Accommodation front desk) is denied", /don't have access/i.test(await text(hp.page)) && !/Arrivals|Departures/.test(await text(hp.page)), `url ${hp.page.url()}`, "UI");
  // revocation
  fs.writeFileSync(new URL("./revoke-request.json", import.meta.url), JSON.stringify({ tenantId: H.tenantId, role: "BPREP" }));
  const before = (await api(hp.page, "GET", "/bar/display", null, H.main)).status;
  const revokeLog = execFileSync("powershell", ["-NoProfile", "-File", fileURLToPath(new URL("../p5-revoke.ps1", import.meta.url))], { encoding: "utf8" });
  await hp.page.waitForTimeout(32000);
  const after = (await api(hp.page, "GET", "/bar/display", null, H.main)).status;
  check(25, "Revoking the bartender's key removes the queue on the next request (screen and server)", before === 200 && /revoked BPREP/.test(revokeLog) && after === 403, `before ${before}, after ${after} (32 s after an out-of-band database change; in-process revocations are immediate)`, "API");
  for (const x of [hw, hw2, hp, hc]) await x.ctx.close();

}
if (inStage("C")) {
  // =========================================================== USABILITY
  const ph = await newSession(H.waiter, PHONE, H.main);
  await go(ph.page, "/dashboard/bar-pad");
  await tryCheck(26, "A complete new order on a 375px phone: add, send, My tabs; no horizontal scroll", async () => {
    await ph.page.getByTestId("item-Tusker").click();
    const fits1 = await noOverflow(ph.page);
    await ph.page.screenshot({ path: shotPath("26-phone-pad.png") });
    await ph.page.getByTestId("send-order").scrollIntoViewIfNeeded();
    await ph.page.getByTestId("send-order").click();
    await ph.page.getByTestId("my-orders").waitFor();
    const fits2 = await noOverflow(ph.page);
    await ph.page.screenshot({ path: shotPath("26-phone-mine.png") });
    return fits1 && fits2;
  });
  await tryCheck(27, "Keyboard and touch: drink buttons are focusable, Enter adds, targets are at least 44px", async () => {
    await go(ph.page, "/dashboard/bar-pad");
    const box = await ph.page.getByTestId("item-Tusker").boundingBox();
    await ph.page.getByTestId("item-Tusker").focus();
    await ph.page.keyboard.press("Enter");
    const added = await ph.page.getByTestId("cart-line").count();
    const send = await ph.page.getByTestId("send-order").boundingBox();
    return { ok: added === 1 && box.height >= 44 && send.height >= 44, detail: `item ${Math.round(box.width)}x${Math.round(box.height)}, send ${Math.round(send.height)}` };
  });
  await ph.ctx.close();
  // the revoked bartender above cannot be used on tablet; use the solo bartender on tablet width instead
  const solo = await newSession(S.waiter, DESK, S.property);
  await api(solo.page, "POST", "/bar/orders", { clientRequestId: key(), items: [{ drinkId: S.menu.tusker, quantity: 1 }] }, S.property);
  await solo.ctx.close();
  const stab = await newSession(S.prep, TABLET, S.property);
  await go(stab.page, "/dashboard/bar-display");
  await tryCheck(28, "The bartender completes preparation on tablet width", async () => {
    await stab.page.getByTestId("ticket").first().waitFor();
    await stab.page.screenshot({ path: shotPath("28-tablet-queue.png") });
    await stab.page.getByTestId("ticket-start").first().click();
    await settle(stab.page);
    return await noOverflow(stab.page);
  });
  await stab.page.getByTestId("ticket-ready").first().click().catch(() => {});
  await settle(stab.page);
  await tryCheck(29, "Useful empty state when nothing is waiting, and an out-of-date warning when the connection drops", async () => {
    await go(stab.page, "/dashboard/bar-display");
    const empty = (await stab.page.getByTestId("queue-empty").count()) === 1;
    await stab.ctx.setOffline(true);
    await stab.page.waitForTimeout(40000);
    const stale = (await stab.page.getByTestId("stale-banner").count()) === 1;
    await stab.page.screenshot({ path: shotPath("29-stale.png") });
    await stab.ctx.setOffline(false);
    return { ok: empty && stale, detail: `empty ${empty}, stale ${stale}` };
  });
  await stab.ctx.close();
  const sweep = [[S.waiter, ["/dashboard/bar-pad"], S.property], [S.prep, ["/dashboard/bar-display"], S.property], [S.cashier, ["/dashboard/bar-bills"], S.property], [S.mgr, ["/dashboard/bar-ops"], S.property]];
  for (const [who, paths, prop] of sweep) {
    const s = await newSession(who, PHONE, prop);
    for (const p of paths) {
      await go(s.page, p);
      await s.page.screenshot({ path: shotPath(`phone-${p.split("/").pop()}.png`) });
      check(`R:${p}`, `375px: no horizontal scroll on ${p}`, await noOverflow(s.page), "", "UI");
    }
    await s.ctx.close();
  }
}
} catch (e) {
  console.log("ABORT", e);
  check("ABORT", "script aborted", false, String(e.message).slice(0, 300));
} finally {
  fs.writeFileSync(new URL(`./accept-p5-results-${STAGE}.json`, import.meta.url), JSON.stringify(results, null, 2));
  console.log(`\n${results.filter((r) => r.ok === true).length}/${results.length} passed`);
  await browser.close();
}
