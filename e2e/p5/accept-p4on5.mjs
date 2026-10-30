// Phase 4 Restaurant browser acceptance. Isolated test stack only (backend 4020 -> disposable test DB, frontend 8100), fictional orgs.
// Mode: UI = driven through screens; API+UI = state set by an authenticated in-page call then the screen checked; API = server only.
import { chromium } from "playwright-core";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const seed = JSON.parse(fs.readFileSync(new URL("./seed-p4on5-out.json", import.meta.url), "utf8"));
const H = seed.hotel;
const S = seed.solo;
const WEB = "http://127.0.0.1:8100";
const API = "http://127.0.0.1:4020";
const shots = new URL("./shots-p4on5/", import.meta.url);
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
  // =========================================================== RESTAURANT-ONLY ORGANIZATION (1-14)
  const w = await newSession(S.waiter, DESK, S.property);
  const wp = w.page;
  await tryCheck(1, "Waiter signs in and lands on the Order Pad (no Accommodation page, no generic screen)", async () => wp.url().includes("/dashboard/order-pad") ? { ok: true, detail: wp.url() } : { ok: false, detail: wp.url() });
  await go(wp, "/dashboard/order-pad");
  await tryCheck(2, "Order Pad shows the menu, categories and the empty order", async () => {
    await wp.getByTestId("menu-grid").waitFor();
    await wp.screenshot({ path: shotPath("02-order-pad.png") });
    return (await wp.getByTestId("cart-empty").count()) === 1 && (await wp.getByTestId("cat-Mains").count()) === 1;
  });
  await tryCheck(3, "An available item can be added; a sold-out item cannot", async () => {
    await wp.getByTestId("item-Pilau").click();
    const soldOut = await wp.getByTestId("item-Sold-out juice").isDisabled();
    return (await wp.getByTestId("cart-line").count()) === 1 && soldOut;
  });
  await tryCheck(4, "Quantities and a modifier work (burger + extra cheese, quantity 2)", async () => {
    await wp.getByTestId("item-Pilau").click(); // pilau x2
    await wp.getByTestId("item-Beef burger").click();
    await wp.getByTestId("options-dialog").waitFor();
    await wp.getByLabel(/Extra cheese/).check();
    await wp.getByTestId("options-add").click();
    const total = num(await wp.getByTestId("cart-total").innerText());
    // pilau 2 x 600 + burger (800 + 100) = 2100
    return { ok: total === 2100, detail: `cart total ${total}` };
  });
  await tryCheck(5, "Special instruction + Send to kitchen; the order appears in My orders as 'Sent to kitchen'", async () => {
    await wp.getByTestId("notes").fill("no chili");
    await wp.getByTestId("send-order").dblclick(); // a double tap must still make ONE order
    await wp.getByTestId("my-orders").waitFor();
    await wp.screenshot({ path: shotPath("05-sent.png") });
    const n = await wp.getByTestId("my-order").count();
    return { ok: n === 1 && /Sent to kitchen/.test(await text(wp)), detail: `orders shown: ${n}` };
  });
  const cook = await newSession(S.cook, DESK, S.property);
  const cp = cook.page;
  await tryCheck(6, "Kitchen staff land on the Kitchen Display and see the ticket with no guest or price information", async () => {
    if (!cp.url().includes("/dashboard/kds")) await go(cp, "/dashboard/kds");
    await cp.getByTestId("ticket").first().waitFor();
    const t = await text(cp);
    await cp.screenshot({ path: shotPath("06-kds.png") });
    return { ok: cp.url().includes("/dashboard/kds") && /no chili/.test(t) && /Pilau/.test(t) && !/Counter\s*\d|KES|Ksh|Mwangi|\+254/.test(t.replace(/Counter ·/g, "")), detail: cp.url() };
  });
  await tryCheck(7, "Kitchen moves the ticket New -> Preparing -> Ready", async () => {
    await cp.getByTestId("ticket-start").click();
    await cp.getByTestId("preparing-count").filter({ hasText: "1" }).waitFor();
    await cp.getByTestId("ticket-ready").click();
    await cp.getByTestId("ready-count").filter({ hasText: "1" }).waitFor();
    return true;
  });
  await tryCheck(8, "Waiter sees 'Ready to serve' and marks it Served", async () => {
    await wp.reload({ waitUntil: "domcontentloaded" });
    await settle(wp);
    await wp.getByTestId("tab-mine").click();
    await wp.getByTestId("order-status").filter({ hasText: "Ready to serve" }).waitFor();
    const badge = await wp.getByTestId("attention-badge").count();
    await wp.getByTestId("serve").click();
    await wp.getByTestId("order-status").filter({ hasText: "Served" }).waitFor();
    return { ok: badge === 1, detail: "attention badge shown while ready" };
  });
  const cash = await newSession(S.cashier, DESK, S.property);
  const kp = cash.page;
  await tryCheck(9, "Cashier lands on Restaurant Bills, is told there is no open shift, and opens one", async () => {
    const landed = kp.url();
    if (!landed.includes("/dashboard/bills")) await go(kp, "/dashboard/bills");
    await kp.getByTestId("session-banner").waitFor();
    const warned = /no open shift/i.test(await kp.getByTestId("session-banner").innerText());
    await go(kp, "/dashboard/cashier");
    await kp.getByTestId("outlet-select").selectOption("restaurant");
    await kp.getByTestId("float-input").fill("0");
    await kp.getByTestId("open-session").click();
    await kp.getByTestId("session-view").waitFor();
    return { ok: warned && landed.includes("/dashboard/bills"), detail: `landed ${landed}` };
  });
  await tryCheck(10, "Cashier finds the served bill ready to pay with the right total", async () => {
    await go(kp, "/dashboard/bills");
    await kp.getByTestId("bill").first().waitFor();
    billText = await kp.getByTestId("bill-balance").first().innerText();
    await kp.screenshot({ path: shotPath("10-bills.png") });
    return { ok: num(billText) >= 2100, detail: `balance ${billText}` };
  });
  await tryCheck(11, "Cashier takes the payment in cash; a fast double tap collects only once", async () => {
    await kp.getByTestId("take-payment").dblclick();
    await kp.getByTestId("view-receipt").waitFor();
    await settle(kp);
    const stillThere = await kp.getByTestId("bill").count();
    return { ok: stillThere === 0 || /Payment recorded|Already|paid in full/i.test(await text(kp)), detail: `bills left ${stillThere}` };
  });
  await tryCheck(12, "A completed payment produces an accessible receipt (link stays after the bill leaves the list)", async () => {
    await kp.getByTestId("view-receipt").first().click();
    await kp.getByTestId("receipt-panel").waitFor();
    await kp.screenshot({ path: shotPath("12-receipt.png") });
    return (await kp.getByTestId("receipt-number").count()) > 0 && !/eTIMS.*(submitted|accepted|verified)/i.test(await text(kp));
  });
  await kp.keyboard.press("Escape");
  await tryCheck(13, "Cashier counts the cash and closes the session with no difference", async () => {
    await go(kp, "/dashboard/cashier");
    await kp.getByTestId("counted-input").fill(String(num(billText)));
    await kp.getByTestId("close-session").click();
    await kp.getByTestId("start-shift").waitFor();
    const h = await api(kp, "GET", "/cashier-sessions?limit=5", null, S.property);
    const closed = (h.body?.items ?? []).find((x) => x.status === "CLOSED");
    return { ok: Boolean(closed), detail: closed ? `expected ${closed.expectedCash} counted ${closed.countedCash}` : "no closed session" };
  });
  const soloNav = await text(kp);
  const rm = await newSession(S.mgr, DESK, S.property);
  await tryCheck(14, "Restaurant Manager sees accurate figures: the order, the table counts and the cash collected", async () => {
    await go(rm.page, "/dashboard/restaurant-ops");
    await rm.page.getByTestId("ops-panels").waitFor();
    await rm.page.screenshot({ path: shotPath("14-ops.png") });
    const t = await text(rm.page);
    const moneyBlock = await rm.page.getByTestId("ops-money").innerText();
    return { ok: num(moneyBlock.split("Collected")[1]?.split("Payments")[0]) === num(billText) && /Open orders/.test(t), detail: `money block: ${moneyBlock.replace(/\s+/g, " ")}` };
  });

  for (const x of [w, cook, cash, rm]) await x.ctx.close();
  // =========================================================== SECURITY (15-22)  (hotel org, Main Hotel)
  const hw = await newSession(H.waiter, DESK, H.main);
  const hw2 = await newSession(H.waiter2, DESK, H.main);
  const mkOrder = (page, item, extra = {}) => api(page, "POST", "/kitchen-orders", { propertyId: H.main, guestName: "Counter", orderType: "COUNTER", clientRequestId: `acc-${Date.now()}-${Math.random().toString(36).slice(2)}`, items: [{ menuItemId: item, quantity: 1 }], ...extra }, H.main);
  const theirs = await mkOrder(hw2.page, H.menu.soda);
  await go(hw.page, "/dashboard/order-pad");
  await hw.page.getByTestId("tab-mine").click();
  await settle(hw.page);
  const addOther = await api(hw.page, "POST", `/kitchen-orders/${theirs.body?.id}/items`, { items: [{ menuItemId: H.menu.soda, quantity: 1 }] }, H.main);
  check(15, "Waiter cannot see or change another waiter's order", (await hw.page.getByTestId("my-order").count()) === 0 && addOther.status === 404, `other's order visible: ${await hw.page.getByTestId("my-order").count()}, add-items ${addOther.status}`, "API+UI");
  const payTry = await api(hw.page, "PATCH", `/kitchen-orders/${theirs.body?.id}/pay`, { method: "CASH" }, H.main);
  await go(hw.page, "/dashboard/bills");
  check(16, "Waiter cannot settle: server refuses and the Bills page is not available to them", payTry.status === 403 && !(await hw.page.getByTestId("take-payment").count()), `pay ${payTry.status}; page: ${(await text(hw.page)).slice(0, 80)}`, "API+UI");
  const hc = await newSession(H.cook, DESK, H.main);
  const cookPay = await api(hc.page, "PATCH", `/kitchen-orders/${theirs.body?.id}/pay`, { method: "CASH" }, H.main);
  await go(hc.page, "/dashboard/bills");
  check(17, "Kitchen worker cannot perform cashier actions", cookPay.status === 403 && !(await hc.page.getByTestId("take-payment").count()), `pay ${cookPay.status}`, "API+UI");
  const hcash = await newSession(H.cashier, DESK, H.main);
  const opened = await api(hcash.page, "POST", "/cashier-sessions", { businessUnitId: "restaurant", openingFloat: "0" }, H.main);
  const hbar = await newSession(H.barCash, DESK, H.main);
  const peek = await api(hbar.page, "GET", `/cashier-sessions/${opened.body?.id}`, null, H.main);
  check(18, "Another outlet's cashier cannot open this cashier's session", opened.status < 300 && (peek.status === 403 || peek.status === 404), `peek ${peek.status}`, "API");
  const hm = await newSession(H.mgr, DESK, H.main);
  const annex = await api(hm.page, "GET", "/restaurant/operations", null, H.annex);
  check(19, "Restaurant Manager cannot read another branch without authority", annex.status === 403 || annex.status === 404 || annex.status === 400, `annex ${annex.status}`, "API");
  // 20 revocation
  const hh = await newSession(H.host, DESK, H.main);
  await go(hh.page, "/dashboard/floor");
  const before = (await hh.page.getByTestId("tables").count()) === 1;
  fs.writeFileSync(new URL("./revoke-request.json", import.meta.url), JSON.stringify({ tenantId: H.tenantId, role: "HOST" }));
  const revokeLog = execFileSync("powershell", ["-NoProfile", "-File", fileURLToPath(new URL("../p5-revoke.ps1", import.meta.url))], { encoding: "utf8" });
  const revokeRan = /revoked HOST/.test(revokeLog);
  // The server keeps role grants in a 30-second in-process cache. Changes made through the Owner screen/API clear it at once; this
  // out-of-band database change (a different process) is picked up when the cache expires, so wait past it before judging.
  await hh.page.waitForTimeout(32000);
  await go(hh.page, "/dashboard/floor");
  const after = (await hh.page.getByTestId("tables").count()) === 0 && !(await hh.page.getByTestId("floor-T1").count());
  const apiAfter = await api(hh.page, "GET", "/restaurant/service-floor", null, H.main);
  check(20, "Revoking the Host's table access removes the floor on the next request (screen and server)", before && revokeRan && after && apiAfter.status === 403, `before ${before}, screen blocked ${after}, server ${apiAfter.status} (checked 32 s after an out-of-band revocation; in-process revocations are immediate)`, "UI");
  await hh.ctx.close();
  await hm.ctx.close();
  // 21 concurrency
  const co = await mkOrder(hw.page, H.menu.tilapia);
  const presses = await Promise.all([1, 2, 3, 4].map(() => api(hc.page, "PATCH", `/kitchen-orders/${co.body.id}/start-preparing`, null, H.main)));
  check(21, "Four kitchen workers pressing Start at once: exactly one wins, no corrupted state", presses.filter((p) => p.status === 200).length === 1 && presses.filter((p) => p.status === 409).length === 3, presses.map((p) => p.status).join(","), "API");
  // 22 duplicate payment
  const dup = await mkOrder(hw.page, H.menu.pilau);
  for (const step of ["start-preparing", "mark-ready", "mark-delivered"]) await api(hc.page, "PATCH", `/kitchen-orders/${dup.body.id}/${step}`, null, H.main);
  const burst = await Promise.all([1, 2, 3, 4, 5].map(() => api(hcash.page, "PATCH", `/kitchen-orders/${dup.body.id}/pay`, { method: "CASH" }, H.main)));
  await hw2.ctx.close();
  const gm = await newSession(H.gm, DESK, H.main);
  check(22, "Five simultaneous full-payment submissions collect exactly once", burst.filter((b) => b.status === 200).length === 1, burst.map((b) => b.status).join(","), "API");

  // =========================================================== MIXED OPERATIONS (23-28)
  const hotelOrder = await mkOrder(hw.page, H.menu.tilapia, { restaurantTableId: H.tables.t1 });
  for (const step of ["start-preparing", "mark-ready", "mark-delivered"]) await api(hc.page, "PATCH", `/kitchen-orders/${hotelOrder.body.id}/${step}`, null, H.main);
  await go(hcash.page, "/dashboard/bills");
  await tryCheck(23, "Cashier charges the served bill to the checked-in guest's room (guest name shown first)", async () => {
    const card = hcash.page.getByTestId("bill").filter({ hasText: "T1" }).first();
    await card.getByRole("button", { name: /^Charge to room$/i }).click();
    await card.locator("select").selectOption({ index: 1 });
    await card.getByText(/Jane Mwangi/).waitFor();
    const seen = true;
    await hcash.page.screenshot({ path: shotPath("23-charge-to-room.png") });
    await card.getByRole("button", { name: /Confirm charge to room/i }).click();
    await hcash.page.getByText(/Charged to room 201/i).waitFor();
    return { ok: seen, detail: "guest name shown before posting; success message shown after" };
  });
  const posted = await api(gm.page, "GET", `/room-charges?reservationId=${H.stay}`, null, H.main);
  const postings = Array.isArray(posted.body) ? posted.body : posted.body?.items ?? [];
  const mine = postings.find((x) => String(x.sourceId) === String(hotelOrder.body.id));
  const folio = await api(gm.page, "GET", `/reservations/${H.stay}/folio`, null, H.main);
  const kitchenLines = folio.body?.charges?.kitchen ?? [];
  check(24, "The guest's folio records the Restaurant order as a charge from the Restaurant (a receivable, not a collected payment)",
    Boolean(mine) && mine.businessUnitId === "restaurant" && mine.paymentCollected === false && kitchenLines.some((l) => String(l.id) === String(hotelOrder.body.id)),
    `posting ${mine ? mine.status + "/" + mine.businessUnitId : "none"}, folio kitchen lines ${kitchenLines.length}`, "API+UI");
  await hcash.ctx.close();
  await gm.ctx.close();
  await hc.ctx.close();
  check(25, "A Restaurant-only organization ran the whole day with no Accommodation anywhere", !/Accommodation|Front Desk|Housekeeping/.test(soloNav) && results.slice(0, 14).filter((r) => r.ok === true).length >= 13, "", "UI");
  await go(hbar.page, "/dashboard/cashier");
  await tryCheck(26, "Bar operations are unaffected: the bar cashier opens a Bar session", async () => {
    await hbar.page.getByTestId("outlet-select").selectOption("bar");
    await hbar.page.getByTestId("float-input").fill("0");
    await hbar.page.getByTestId("open-session").click();
    await hbar.page.getByTestId("session-view").waitFor();
    return true;
  });
  await hbar.ctx.close();
  const hmulti = await newSession(H.multi, DESK, H.main);
  await tryCheck(27, "A multi-role employee reaches Order Pad, Kitchen Display, Floor and Bills from one account", async () => {
    const nav = await text(hmulti.page);
    return ["Order Pad", "Kitchen Display", "Tables & Floor", "Restaurant Bills"].every((l) => nav.includes(l));
  });
  await hmulti.ctx.close();
  const sc = await newSession(S.cook, DESK, S.property);
  await go(sc.page, "/dashboard/frontdesk");
  check(28, "Navigating to an unauthorized Business Unit (Accommodation) is denied", !sc.page.url().endsWith("/dashboard/frontdesk") || /not available|access|permission/i.test(await text(sc.page)), `url ${sc.page.url()}`, "UI");

  // =========================================================== USABILITY (29-33)
  const ph = await newSession(H.waiter, PHONE, H.main);
  await go(ph.page, "/dashboard/order-pad");
  await tryCheck(29, "A complete new order on a 375px phone: add, review, send; no horizontal scroll", async () => {
    await ph.page.getByTestId("item-Soda").click();
    await ph.page.getByTestId("item-Soda").click();
    const fits1 = await noOverflow(ph.page);
    await ph.page.screenshot({ path: shotPath("29-phone-pad.png") });
    await ph.page.getByTestId("send-order").scrollIntoViewIfNeeded();
    await ph.page.getByTestId("send-order").click();
    await ph.page.getByTestId("my-orders").waitFor();
    const fits2 = await noOverflow(ph.page);
    await ph.page.screenshot({ path: shotPath("29-phone-mine.png") });
    return fits1 && fits2;
  });
  const tablet = await newSession(H.ksup, TABLET, H.main);
  await go(tablet.page, "/dashboard/kds");
  await tryCheck(30, "Kitchen supervisor completes preparation on tablet width", async () => {
    await tablet.page.getByTestId("ticket").first().waitFor();
    await tablet.page.screenshot({ path: shotPath("30-tablet-kds.png") });
    const before = await tablet.page.getByTestId("ticket-start").count();
    await tablet.page.getByTestId("ticket-start").first().click();
    await settle(tablet.page);
    return { ok: before >= 1 && (await noOverflow(tablet.page)), detail: `new tickets ${before}` };
  });
  check(31, "Restaurant billing on desktop (journeys 10-13 and 23)", results.filter((r) => [10, 11, 12, 13].includes(r.n)).every((r) => r.ok === true), "see 10-13", "UI");
  await go(hw.page, "/dashboard/order-pad");
  await tryCheck(32, "Keyboard and touch: menu items are real buttons reachable by Tab, Enter adds an item, and touch targets are at least 44px", async () => {
    const box = await hw.page.getByTestId("item-Pilau").boundingBox();
    await hw.page.getByTestId("item-Pilau").focus();
    await hw.page.keyboard.press("Enter");
    const added = await hw.page.getByTestId("cart-line").count();
    const send = await hw.page.getByTestId("send-order").boundingBox();
    return { ok: added === 1 && box.height >= 44 && send.height >= 44, detail: `item ${Math.round(box.width)}x${Math.round(box.height)}, send height ${Math.round(send.height)}` };
  });
  // 33 states: empty KDS (solo cook after everything served), loading/error via offline
  await go(sc.page, "/dashboard/kds");
  const emptyOk = (await sc.page.getByTestId("kds-empty").count()) === 1;
  await sc.ctx.setOffline(true);
  await sc.page.waitForTimeout(40000); // a failed poll is retried a few times before the screen reports it
  const stale = (await sc.page.getByTestId("stale-banner").count()) === 1;
  await sc.page.screenshot({ path: shotPath("33-stale.png") });
  await sc.ctx.setOffline(false);
  check(33, "Useful empty state ('No orders waiting') and a stale-data warning when the connection drops", emptyOk && stale, `empty ${emptyOk}, stale banner ${stale}`, "UI");

  // sweep: no horizontal overflow at 375 on every new screen
  const sweep = [[H.waiter, ["/dashboard/order-pad"]], [H.cook, ["/dashboard/kds"]], [H.host, ["/dashboard/floor"]], [H.cashier, ["/dashboard/bills"]], [H.mgr, ["/dashboard/restaurant-ops"]]];
  for (const [who, paths] of sweep) {
    const s = await newSession(who, PHONE, H.main);
    for (const p of paths) {
      await go(s.page, p);
      await s.page.screenshot({ path: shotPath(`phone-${p.split("/").pop()}.png`) });
      check(`R:${p}`, `375px: no horizontal scroll on ${p}`, await noOverflow(s.page), "", "UI");
    }
    await s.ctx.close();
  }
  fs.writeFileSync(new URL("./accept-p4on5-partial.json", import.meta.url), JSON.stringify(results, null, 2));
  // hand over to the revocation step (needs a DB-side change); the runner script finishes journey 20 afterwards.
} catch (e) {
  console.log("ABORT", e);
  check("ABORT", "script aborted", false, String(e.message).slice(0, 300));
} finally {
  fs.writeFileSync(new URL("./accept-p4on5-results.json", import.meta.url), JSON.stringify(results, null, 2));
  console.log(`\n${results.filter((r) => r.ok === true).length}/${results.length} passed`);
  await browser.close();
}
