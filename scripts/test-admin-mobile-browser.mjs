// Mobile acceptance run for /admin (Admin 2.0, section 21).
//
// Serves the repository statically, stubs /api/* with realistic fixtures and
// drives the dashboard in Chromium at every required viewport width. Checks:
// no horizontal overflow, no element outside the viewport, 44 × 44 touch
// targets on interactive elements, bottom navigation + sheets + quick actions,
// RTL and dark mode. Exits non-zero on any failure.
//
// Usage: node scripts/test-admin-mobile-browser.mjs [--shots DIR]
// Chromium: uses PLAYWRIGHT_CHROMIUM or /usr/bin/google-chrome when Playwright's
// bundled browser is not installed. Safari/iOS and real Android devices still
// need manual verification (see AURADIGITAL_ADMIN_V2_ACCEPTANCE.md).

import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WIDTHS = [320, 375, 390, 393, 414, 430, 768, 1024];
const VIEWS = ["overview", "clients", "requests", "nfc", "auramenu", "operations", "finance", "invoices", "settingsgroup", "catalog"];
const shotsIndex = process.argv.indexOf("--shots");
const SHOTS = shotsIndex > 0 ? process.argv[shotsIndex + 1] : null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".json": "application/json" };

const today = new Date().toISOString().slice(0, 10);
const FIXTURES = {
  "/api/admin/session": { authenticated: true, user: { id: "u1", username: "owner", displayName: "Dhia Eddine Mahouachi", role: "owner" } },
  "/api/admin/v2/me": { user: { role: "owner" }, capabilities: ["dashboard.view", "finance.view", "finance.write", "finance.targets", "crm.view", "crm.write", "products.view", "ops.view", "ops.write", "auri.use"] },
  "/api/admin/v2/registry": { products: [
    { key: "auramenu", name: "AuraMenu", icon: "◫", status: "active", adminView: "auramenu", sources: [], missing: ["QR/NFC scan analytics"] },
    { key: "websites", name: "Websites", icon: "◎", status: "partial", adminView: "quicksite", sources: [], missing: ["domain/SSL registry"] },
    { key: "nfc-shop", name: "NFC Shop", icon: "▣", status: "active", adminView: "nfc", sources: [], missing: [] },
    { key: "auracontrol", name: "AuraControl", icon: "⚙", status: "planned", adminView: null, sources: [], missing: ["AuraControl runs outside this repository"] },
    { key: "other", name: "Other services", icon: "◈", status: "active", adminView: "orders", sources: [], missing: [] },
  ] },
  "/api/admin/v2/command-center": {
    generatedAt: new Date().toISOString(),
    dates: { today, weekStart: today, monthStart: today.slice(0, 8) + "01", yearStart: today.slice(0, 5) + "01-01", in7: today, in30: today, period: today.slice(0, 7), from: today, to: today, basis: "UTC" },
    restricted: [],
    finance: {
      collected: { today: { TRY: 1500 }, week: { TRY: 8200, EUR: 40 }, month: { TRY: 48250.75, EUR: 120 }, year: { TRY: 412000 }, range: { TRY: 48250.75 } },
      revenueByProduct: [{ product: "auramenu", name: "AuraMenu", currency: "TRY", amount: 30000 }, { product: "websites", name: "Websites", currency: "TRY", amount: 18250.75 }],
      legacyPaidInvoices: { count: 3, amount: 9000, currency: "TRY" },
      outstandingInvoices: { count: 4, amount: 12500, currency: "TRY" }, overdueInvoices: { count: 2, amount: 6000, currency: "TRY" },
      expenses: { month: 7400, range: 7400, currency: "TRY" }, netCashMonth: { amount: 40850.75, currency: "TRY" }, grossProfit: null,
      mrr: { amount: 21433.33, currency: "TRY" }, arr: { amount: 257200, currency: "TRY" }, activeSubscriptions: 17,
      upcomingRenewals: [{ id: 1, plan: "AuraMenu Pro", amount: 1200, date: today, client: "Köşe Kahvecisi — Beyoğlu Şubesi", overdue: false }],
      target: { period: today.slice(0, 7), currency: "TRY", amount: 60000, collected: 48250.75, progress: 80 },
    },
    sales: { newLeads: 9, openLeads: 23, activeCustomers: 41, winRate: { percent: 62, won: 13, lost: 8 } },
    operations: { overdueTasks: [{ id: "t", title: "Deliver menu photos", dueDate: "2026-12-01", priority: "high", client: "Cafe" }], openOrders: 6, overdueOrders: 1,
      pendingRequests: [{ product: "auramenu", name: "AuraMenu", view: "auramenu", pending: 3, paidAwaitingApproval: 1 }, { product: "nfc-shop", name: "NFC Shop", view: "nfc", pending: 2, paidAwaitingApproval: 0 }] },
    actions: [
      { severity: "high", kind: "approval", title: "1 paid AuraMenu request awaiting approval", view: "auramenu" },
      { severity: "high", kind: "invoice", title: "2 overdue invoices", view: "invoices" },
      { severity: "medium", kind: "task", title: "Overdue task: Deliver menu photos with a very long title that should wrap nicely on small phones", detail: "Cafe", view: "operations" },
    ],
    products: [],
  },
  "/api/admin/overview": { leads: 23, activeClients: 41, openOrders: 6, unpaidInvoices: 4, recurringRevenue: 21433 },
  "/api/admin/clients": { items: [
    { id: 1, name: "Ayşe Yılmaz", company: "Köşe Kahvecisi — Beyoğlu Şubesi Uzun İsim", email: "ayse@example.com", phone: "0532 000 00 00", service: "AuraMenu", status: "active", renewal_date: today },
    { id: 2, name: "Mehmet Kaya", company: "", email: "", phone: "", service: "Website", status: "lead", renewal_date: null },
  ] },
  "/api/admin/nfc": { requests: [{ id: "a1b2c3d4-0000-0000-0000-000000000000", status: "pending", paymentStatus: "paid", businessName: "Erhan Oto Elektrik", contactName: "Erhan", contactPhone: "0555 555 55 55", cardType: "reviews", quantity: 50, finish: "matte", createdAt: new Date().toISOString() }] },
  "/api/admin/auramenu": { requests: [{ id: "b1b2c3d4-0000-0000-0000-000000000000", status: "pending", paymentStatus: "unpaid", businessName: "Lezzet Durağı", contactName: "Ali", contactPhone: "0544", templateId: "classic", slug: "lezzet-duragi-uzun-adres", categories: [{ name: "Ana yemek", items: [{ name: "Köfte" }] }], createdAt: new Date().toISOString() }] },
  "/api/admin/quicksite": { projects: [] },
  "/api/admin/aurapops/pops": { items: [] },
  "/api/admin/orders": { items: [{ id: 3, client_id: 1, type: "NFC", quantity: 100, amount: 4500, status: "in-progress", due_date: today }] },
  "/api/admin/invoices": { items: [{ id: 1, client_id: 1, invoice_number: "INV-2026-0001", amount: 6000, status: "overdue", due_date: "2026-11-30" }] },
  "/api/admin/subscriptions": { items: [] },
  "/api/admin/expenses": { items: [] },
  "/api/admin/ops/snapshot": { clients: [], employees: [], tasks: [], pipeline: [], assignments: [], quotes: [], catalogue: { items: [] } },
};
const posted = [];

function serve() {
  return new Promise(resolve => {
    const server = createServer(async (req, res) => {
      let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (path === "/admin" || path === "/admin/") path = "/admin/index.html";
      const file = normalize(join(ROOT, path));
      if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); return res.end("not found"); }
      try {
        const body = await readFile(file);
        res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" });
        res.end(body);
      } catch { res.writeHead(404); res.end(); }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function stub(page) {
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      posted.push({ method: request.method(), path: url.pathname, body: request.postDataJSON?.() ?? null });
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ok: true, id: "x" }) });
    }
    const data = FIXTURES[url.pathname] ?? { items: [], requests: [], projects: [] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
  });
}

const failures = [];
const fail = (context, message) => failures.push(`[${context}] ${message}`);

async function layoutProblems(page) {
  return page.evaluate(() => {
    const problems = [];
    const vw = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > vw + 1) {
      const widest = [...document.querySelectorAll("body *")].filter(el => getComputedStyle(el).position !== "fixed" && !el.closest(".ad-bottom-nav") && ![...(function*(){for(let p=el.parentElement;p&&p!==document.body;p=p.parentElement)yield p;})()].some(p => ["auto","scroll","hidden","clip"].includes(getComputedStyle(p).overflowX))).map(el => [el, el.getBoundingClientRect().right]).filter(([, r]) => r > vw + 1).sort((a, b) => b[1] - a[1]).slice(0, 3)
        .map(([el, r]) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}→${Math.round(r)}`);
      problems.push(`page scrollWidth ${document.documentElement.scrollWidth} > ${vw} (widest: ${widest.join(", ") || "none"})`);
    }
    const clipped = el => {
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if ((o === "auto" || o === "scroll" || o === "hidden" || o === "clip") && p.getBoundingClientRect().right <= vw + 1) return true;
      }
      return false;
    };
    for (const el of document.querySelectorAll("body *")) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.position === "fixed" && el.closest(".ad-sheet-root[hidden]")) continue;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if ((rect.right > vw + 1 || rect.left < -1) && !clipped(el)) {
        problems.push(`${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${[...el.classList].join(".")} spans ${Math.round(rect.left)}–${Math.round(rect.right)}`);
        if (problems.length > 6) break;
      }
    }
    return problems;
  });
}

async function smallTargets(page, scope) {
  return page.evaluate(scope => {
    const out = [];
    for (const el of document.querySelectorAll(`${scope} button, ${scope} a[href], ${scope} input:not([type=hidden]), ${scope} select`)) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || el.closest("[hidden]")) continue;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (el.matches("input[type=checkbox],input[type=radio]")) continue;
      if (rect.width < 43.5 || rect.height < 43.5) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join(".")} "${(el.textContent || el.getAttribute("aria-label") || el.name || "").trim().slice(0, 24)}" ${Math.round(rect.width)}×${Math.round(rect.height)}`);
    }
    return out.slice(0, 8);
  }, scope);
}

async function run() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
  const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  const consoleErrors = new Set();
  let checks = 0;

  for (const width of WIDTHS) {
    const mobile = width <= 820;
    const context = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile && width < 768, deviceScaleFactor: 2, serviceWorkers: "block" });
    const page = await context.newPage();
    page.on("pageerror", error => consoleErrors.add(`${width}px: ${error.message}`));
    await stub(page);
    await page.goto(`${base}/admin/index.html`);
    await page.waitForSelector("#dashboardView:not(.hidden)");
    await page.waitForSelector(".ad-cc .ad-kpi", { timeout: 8000 }).catch(() => fail(`${width}px overview`, "command center did not render"));

    for (const view of VIEWS) {
      await page.evaluate(v => openView(v), view);
      await page.waitForTimeout(250);
      const problems = await layoutProblems(page);
      checks++;
      if (problems.length) fail(`${width}px ${view}`, "overflow: " + problems.join("; "));
      if (mobile) {
        const small = await smallTargets(page, "#dashboardView main");
        checks++;
        if (small.length) fail(`${width}px ${view}`, "touch targets < 44px: " + small.join("; "));
      }
      if (SHOTS && ["overview", "clients", "nfc"].includes(view)) await page.screenshot({ path: `${SHOTS}/${width}-${view}.png`, fullPage: view === "overview" });
    }

    const navVisible = await page.isVisible("#ad-bottom-nav");
    checks++;
    if (mobile !== navVisible) fail(`${width}px`, `bottom navigation visible=${navVisible}, expected ${mobile}`);
    if (!mobile) { await context.close(); continue; }
    try {

    const tabs = await page.$$eval("#ad-bottom-nav button", buttons => buttons.map(b => b.textContent.trim()));
    checks++;
    if (tabs.join(",") !== "⌂Home,♙CRM,▦Products,✦Auri,≡More") fail(`${width}px`, "bottom nav tabs: " + tabs.join(","));
    const chromeSmall = await smallTargets(page, "#ad-bottom-nav");
    const fab = await page.locator("#ad-fab").boundingBox();
    checks++;
    if (chromeSmall.length || !fab || fab.width < 44 || fab.height < 44) fail(`${width}px`, "nav/FAB targets too small " + chromeSmall.join(";"));

    // Home → CRM → Home keeps the active tab in sync.
    await page.click('#ad-bottom-nav [data-tab="crm"]');
    await page.waitForTimeout(150);
    checks++;
    if (await page.getAttribute('#ad-bottom-nav [data-tab="crm"]', "aria-current") !== "page") fail(`${width}px`, "CRM tab not marked current");

    // More sheet.
    await page.click('#ad-bottom-nav [data-tab="more"]');
    await page.waitForSelector(".ad-sheet");
    const moreText = await page.textContent(".ad-sheet");
    checks++;
    for (const label of ["Finance", "Projects & orders", "Employees", "Marketing & growth", "Infrastructure", "Settings & security", "Log out"]) if (!moreText.includes(label)) fail(`${width}px more`, "missing " + label);
    const sheetProblems = await layoutProblems(page);
    const sheetSmall = await smallTargets(page, ".ad-sheet");
    checks++;
    if (sheetProblems.length || sheetSmall.length) fail(`${width}px more`, [...sheetProblems, ...sheetSmall].join("; "));
    if (SHOTS && width === 390) await page.screenshot({ path: `${SHOTS}/${width}-more.png` });
    await page.keyboard.press("Escape");
    checks++;
    if (await page.isVisible(".ad-sheet")) fail(`${width}px more`, "Escape did not close the sheet");

    // Products sheet shows planned modules as planned.
    await page.click('#ad-bottom-nav [data-tab="products"]');
    await page.waitForSelector(".ad-sheet .ad-menu-item");
    const planned = await page.locator('.ad-sheet .ad-menu-item[aria-disabled="true"]', { hasText: "AuraControl" }).count();
    checks++;
    if (planned !== 1) fail(`${width}px products`, "AuraControl not shown as planned");
    if (SHOTS && width === 390) await page.screenshot({ path: `${SHOTS}/${width}-products.png` });
    await page.click(".ad-sheet-close");

    // Quick actions → register payment.
    await page.click("#ad-fab");
    await page.waitForSelector(".ad-action");
    const actionCount = await page.locator(".ad-action").count();
    checks++;
    if (actionCount !== 9) fail(`${width}px quick actions`, `expected 9 actions for an owner, got ${actionCount}`);
    if (SHOTS && width === 390) await page.screenshot({ path: `${SHOTS}/${width}-actions.png` });
    await page.click('.ad-action[data-action="payment"]');
    await page.waitForSelector('.ad-form [name="amount"]');
    await page.fill('.ad-form [name="amount"]', "1250.50");
    await page.selectOption('.ad-form [name="clientId"]', "1");
    const formProblems = await layoutProblems(page);
    const formSmall = await smallTargets(page, ".ad-sheet");
    checks++;
    if (formProblems.length || formSmall.length) fail(`${width}px payment form`, [...formProblems, ...formSmall].join("; "));
    if (SHOTS && width === 390) await page.screenshot({ path: `${SHOTS}/${width}-payment.png` });
    const before = posted.length;
    await page.click('.ad-form button[type="submit"]');
    await page.waitForTimeout(300);
    const sent = posted.slice(before).find(p => p.path === "/api/admin/v2/finance/payments");
    checks++;
    if (!sent || sent.body.amount !== 1250.5 || sent.body.clientId !== 1) fail(`${width}px payment form`, "payment POST missing or malformed " + JSON.stringify(sent));

    // Contact sheet has phone / WhatsApp / email actions.
    await page.click("#ad-fab");
    await page.click('.ad-action[data-action="contact"]');
    await page.waitForSelector(".ad-contact");
    const links = await page.$$eval(".ad-contact-links a", as => as.map(a => a.getAttribute("href")));
    checks++;
    if (!links.some(h => h.startsWith("tel:")) || !links.some(h => h.startsWith("https://wa.me/90")) || !links.some(h => h.startsWith("mailto:"))) fail(`${width}px contact`, "missing call/WhatsApp/email links: " + links.join(","));
    await page.keyboard.press("Escape");

    if (width === 390) {
      // RTL mirror check and dark mode screenshot.
      await page.evaluate(() => { document.documentElement.dir = "rtl"; return openView("overview"); });
      await page.waitForSelector(".ad-cc .ad-kpi");
      const rtl = await layoutProblems(page);
      checks++;
      if (rtl.length) fail("390px rtl", rtl.join("; "));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/390-rtl.png` });
      await page.evaluate(() => { document.documentElement.dir = "ltr"; });
      await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
      await page.evaluate(() => openView("overview"));
      await page.waitForSelector(".ad-cc .ad-kpi");
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/390-dark.png` });
    }
    } catch (error) {
      fail(`${width}px interaction`, String(error.message).split("\n")[0]);
    }
    await context.close();
  }

  // Read-only viewer: no finance, no write quick actions.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: "block" });
    const page = await context.newPage();
    await page.route("**/api/**", route => {
      const path = new URL(route.request().url()).pathname;
      const override = {
        "/api/admin/session": { authenticated: true, user: { id: "v", username: "viewer", displayName: "Viewer", role: "viewer" } },
        "/api/admin/v2/me": { capabilities: ["dashboard.view", "crm.view", "products.view", "ops.view"] },
        "/api/admin/v2/command-center": { ...FIXTURES["/api/admin/v2/command-center"], finance: null, restricted: ["finance"] },
      }[path];
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(override ?? FIXTURES[path] ?? { items: [] }) });
    });
    try {
    await page.goto(`${base}/admin/index.html`);
    await page.waitForSelector(".ad-cc .ad-kpi");
    const viewerLayout = await layoutProblems(page);
    checks++;
    if (viewerLayout.length) fail("viewer 390px", "overflow: " + viewerLayout.join("; "));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/390-viewer.png` });
    const text = await page.textContent(".ad-cc");
    checks++;
    if (text.includes("Collected") || !text.includes("hidden for your role")) fail("viewer", "finance figures leaked or restriction notice missing");
    await page.click("#ad-fab");
    await page.waitForSelector(".ad-sheet");
    const actions = await page.$$eval(".ad-action", buttons => buttons.map(b => b.dataset.action));
    checks++;
    if (actions.some(a => ["customer", "lead", "payment", "invoice", "expense", "task"].includes(a))) fail("viewer", "write actions offered to read-only role: " + actions.join(","));
    } catch (error) { fail("viewer", String(error.message).split("\n")[0]); }
    await context.close();
  }

  // First visit with the service worker enabled must never reload the page
  // (clients.claim fires controllerchange on install).
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await stub(page);
    let navigations = 0;
    page.on("framenavigated", frame => { if (frame === page.mainFrame()) navigations++; });
    await page.goto(`${base}/admin/index.html`);
    await page.waitForSelector("#dashboardView:not(.hidden)");
    await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 8000 }).catch(() => fail("service worker", "did not take control of the page"));
    await page.waitForTimeout(1000);
    checks++;
    if (navigations !== 1) fail("service worker", `page navigated ${navigations} times on first visit (expected 1, no reload)`);
    const apiCached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys()).map(r => r.url)))).flat().filter(url => url.includes("/api/")));
    checks++;
    if (apiCached.length) fail("service worker", "API responses were cached: " + apiCached.join(", "));
    await context.close();
  }

  await browser.close();
  server.close();
  for (const error of consoleErrors) fail("page error", error);
  console.log(`Mobile acceptance: ${checks} checks across ${WIDTHS.length} widths, ${failures.length} failure(s).`);
  for (const failure of failures) console.log("FAIL " + failure);
  process.exit(failures.length ? 1 : 0);
}

run().catch(error => { console.error(error); process.exit(1); });
