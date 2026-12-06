// Admin 3 browser acceptance.
//
// Serves the repository statically, stubs /api/* with realistic fixtures and
// drives the admin in Chromium at every required width in light and dark
// themes. Fails on: horizontal overflow, elements outside the viewport,
// touch targets under 44px (≤820px), page errors, broken navigation, inbox
// actions, drawer, command palette, theme persistence, role restrictions and
// a service-worker reload on first visit.
//
// Usage: node scripts/test-admin-ui-browser.mjs [--shots DIR]

import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WIDTHS = [320, 375, 390, 393, 414, 430, 768, 1024, 1440];
const VIEWS = ["overview", "inbox", "activity", "clients", "requests", "nfc", "auramenu", "operations", "finance", "invoices", "catalog", "settingsgroup"];
const shotsIndex = process.argv.indexOf("--shots");
const SHOTS = shotsIndex > 0 ? process.argv[shotsIndex + 1] : null;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webp": "image/webp", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".json": "application/json" };

const now = Date.now();
const iso = minutesAgo => new Date(now - minutesAgo * 60000).toISOString();
const sql = minutesAgo => iso(minutesAgo).replace("T", " ").slice(0, 19);
const today = iso(0).slice(0, 10);
const month = d => { const x = new Date(now); x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() - d); return x.toISOString().slice(0, 7); };

const OWNER = { id: "u1", username: "owner", displayName: "Dhia Eddine Mahouachi", role: "owner" };
const FIXTURES = {
  "/api/admin/session": { authenticated: true, user: OWNER },
  "/api/admin/v2/me": { user: OWNER, capabilities: ["dashboard.view", "finance.view", "finance.write", "finance.targets", "crm.view", "crm.write", "products.view", "ops.view", "ops.write", "auri.use", "team.manage", "audit.view"] },
  "/api/admin/v2/registry": { products: [
    { key: "auramenu", name: "AuraMenu", status: "active", adminView: "auramenu", missing: [] },
    { key: "websites", name: "Websites", status: "partial", adminView: "quicksite", missing: [] },
    { key: "nfc-shop", name: "NFC Shop", status: "active", adminView: "nfc", missing: [] },
    { key: "auracontrol", name: "AuraControl", status: "planned", adminView: null, missing: [] },
    { key: "other", name: "Other services", status: "active", adminView: "orders", missing: [] },
  ] },
  "/api/admin/v2/command-center": {
    generatedAt: iso(0),
    dates: { today, weekStart: today, monthStart: today.slice(0, 8) + "01", yearStart: today.slice(0, 5) + "01-01", in7: today, in30: today, period: today.slice(0, 7), from: today, to: today },
    restricted: [],
    finance: {
      collected: { today: { TRY: 1500 }, week: { TRY: 8200 }, month: { TRY: 48250.75, EUR: 120 }, year: { TRY: 412000, EUR: 120 }, range: { TRY: 48250.75 } },
      revenueByProduct: [], outstandingInvoices: { count: 4, amount: 12500, currency: "TRY" }, overdueInvoices: { count: 2, amount: 6000, currency: "TRY" },
      expenses: { month: 7400, range: 7400, currency: "TRY" }, netCashMonth: { amount: 40850.75, currency: "TRY" }, grossProfit: null,
      mrr: { amount: 21433.33, currency: "TRY" }, arr: { amount: 257200, currency: "TRY" }, activeSubscriptions: 17, upcomingRenewals: [],
      target: { period: today.slice(0, 7), currency: "TRY", amount: 60000, collected: 48250.75, progress: 80 },
    },
    sales: { newLeads: 9, openLeads: 23, activeCustomers: 41, winRate: null },
    operations: { overdueTasks: [], openOrders: 6, overdueOrders: 1, pendingRequests: [] },
    actions: [
      { severity: "high", kind: "invoice", title: "2 overdue invoices", view: "invoices" },
      { severity: "medium", kind: "task", title: "Overdue task: Deliver menu photos for the Beyoğlu branch with a very long title", detail: "Köşe Kahvecisi", view: "operations" },
    ],
    products: [],
  },
  "/api/admin/v2/finance/payments": { items: [
    { id: "p1", client: "Köşe Kahvecisi", amount: 1500, currency: "TRY", receivedAt: today, createdAt: iso(30), reference: "TR-1" },
    { id: "p2", client: "Lezzet Durağı", amount: 12000, currency: "TRY", receivedAt: month(1) + "-12", createdAt: iso(60 * 24 * 30) },
    { id: "p3", client: "Mutlu Nakliyat", amount: 8000, currency: "TRY", receivedAt: month(2) + "-03", createdAt: iso(60 * 24 * 60) },
    { id: "p4", client: "Erhan Oto", amount: 120, currency: "EUR", receivedAt: today, createdAt: iso(90) },
  ] },
  "/api/admin/overview": { leads: 23, activeClients: 41, openOrders: 6, unpaidInvoices: 4, recurringRevenue: 21433 },
  "/api/admin/clients": { items: [
    { id: 1, name: "Ayşe Yılmaz", company: "Köşe Kahvecisi — Beyoğlu Şubesi Uzun İsim", email: "ayse@example.com", phone: "0532 000 00 00", service: "AuraMenu", status: "active", renewal_date: today, created_at: sql(300) },
    { id: 2, name: "Mehmet Kaya", company: "", email: "", phone: "", service: "Website", status: "lead", renewal_date: null, created_at: sql(60 * 26) },
  ] },
  "/api/admin/nfc": { requests: [
    { id: "a1b2c3d4-0000-0000-0000-000000000001", status: "pending", paymentStatus: "paid", businessName: "Erhan Oto Elektrik", contactName: "Erhan", contactPhone: "0555 555 55 55", cardType: "reviews", quantity: 50, finish: "matte", createdAt: iso(12) },
    { id: "a1b2c3d4-0000-0000-0000-000000000002", status: "approved", paymentStatus: "paid", businessName: "Mutlu Nakliyat", contactName: "Mutlu", contactPhone: "0544", cardType: "website", quantity: 20, createdAt: iso(60 * 50) },
  ] },
  "/api/admin/auramenu": { requests: [
    { id: "b1b2c3d4-0000-0000-0000-000000000001", status: "pending", paymentStatus: "unpaid", businessName: "Lezzet Durağı Restoran ve Kafe Uzun İsim", contactName: "Ali", contactPhone: "0544 111 22 33", email: "ali@lezzet.example", templateId: "classic", slug: "lezzet-duragi-uzun-adres-istanbul", categories: [{ name: "Ana yemek", items: [{ name: "Köfte" }] }], createdAt: iso(95), ownerNote: "" },
  ] },
  "/api/admin/quicksite": { projects: [
    { id: "c1", status: "rejected", paymentStatus: "unpaid", businessName: "Decoration Gateaux", contactName: "Sara", email: "sara@example.com", templateId: "bakery", slug: "gateaux", createdAt: iso(60 * 24 * 9) },
  ] },
  "/api/admin/aurapops/pops": { items: [
    { id: "d1", status: "pending", paymentStatus: "unpaid", title: "Dhia's card", subtitle: "Founder · AuraDigital", createdAt: iso(60 * 5) },
  ] },
  "/api/admin/orders": { items: [{ id: 3, client_id: 1, type: "NFC", quantity: 100, amount: 4500, status: "new", due_date: today, created_at: sql(60 * 30) }] },
  "/api/admin/invoices": { items: [{ id: 1, client_id: 1, invoice_number: "INV-2026-0001", amount: 6000, status: "overdue", due_date: "2026-11-30" }] },
  "/api/admin/subscriptions": { items: [] },
  "/api/admin/expenses": { items: [] },
  "/api/admin/audit-logs": { items: [
    { id: "l1", username: "owner", action: "login", resource: "session", targetId: "", createdAt: sql(5) },
    { id: "l2", username: "owner", action: "update", resource: "nfc", targetId: "a1b2c3d4", createdAt: sql(70) },
  ] },
  "/api/admin/ops/snapshot": { clients: [], employees: [], tasks: [], pipeline: [], assignments: [], quotes: [], alerts: [], activity: [{ actor: "Yessine", action: "task_done", resource: "task", target_id: "t1", created_at: sql(200) }], catalogue: [], insights: [] },
};
const posted = [];

function serve() {
  return new Promise(resolve => {
    const server = createServer(async (req, res) => {
      let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (path === "/admin" || path === "/admin/") path = "/admin/index.html";
      const file = normalize(join(ROOT, path));
      if (!file.startsWith(ROOT) || !existsSync(file)) { res.writeHead(404); return res.end("not found"); }
      try { res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" }); res.end(await readFile(file)); }
      catch { res.writeHead(404); res.end(); }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

async function stub(page, overrides = {}) {
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET") {
      posted.push({ method: request.method(), path: url.pathname, body: request.postDataJSON?.() ?? null });
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, id: "x" }) });
    }
    const data = overrides[url.pathname] ?? FIXTURES[url.pathname] ?? { items: [], requests: [], projects: [] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
  });
}

const failures = [];
const fail = (context, message) => failures.push(`[${context}] ${message}`);

async function layoutProblems(page) {
  return page.evaluate(() => {
    const problems = [];
    const vw = document.documentElement.clientWidth;
    const scrollers = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (["auto", "scroll", "hidden", "clip"].includes(o) && p.getBoundingClientRect().right <= vw + 1) return true; } return false; };
    if (document.documentElement.scrollWidth > vw + 1) {
      const widest = [...document.querySelectorAll("body *")].filter(el => getComputedStyle(el).position !== "fixed" && !scrollers(el)).map(el => [el, el.getBoundingClientRect().right]).filter(([, r]) => r > vw + 1).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([el, r]) => `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}→${Math.round(r)}`);
      problems.push(`page scrollWidth ${document.documentElement.scrollWidth} > ${vw} (${widest.join(", ") || "?"})`);
    }
    for (const el of document.querySelectorAll("body *")) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || el.closest("[hidden]")) continue;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if ((rect.right > vw + 1 || rect.left < -1) && !scrollers(el)) { problems.push(`${el.tagName.toLowerCase()}${el.id ? "#" + el.id : ""}.${[...el.classList].join(".")} spans ${Math.round(rect.left)}–${Math.round(rect.right)}`); if (problems.length > 6) break; }
    }
    return problems;
  });
}

async function smallTargets(page, scope) {
  return page.evaluate(scope => {
    const out = [];
    for (const el of document.querySelectorAll(`${scope} button, ${scope} a[href], ${scope} input:not([type=hidden]), ${scope} select, ${scope} [role=button]`)) {
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || el.closest("[hidden]") || el.matches("input[type=checkbox],input[type=radio]")) continue;
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (rect.width < 43.5 || rect.height < 43.5) out.push(`${el.tagName.toLowerCase()}.${[...el.classList].join(".")} "${(el.textContent || el.getAttribute("aria-label") || el.name || "").trim().slice(0, 24)}" ${Math.round(rect.width)}×${Math.round(rect.height)}`);
    }
    return out.slice(0, 8);
  }, scope);
}

async function newPage(browser, width, theme, { overrides = {}, serviceWorkers = "block" } = {}) {
  const mobile = width <= 820;
  const context = await browser.newContext({ viewport: { width, height: mobile ? 844 : 900 }, hasTouch: mobile, isMobile: mobile && width < 768, deviceScaleFactor: 2, serviceWorkers, colorScheme: theme });
  const page = await context.newPage();
  page.on("pageerror", error => fail(`${width}px ${theme} page error`, error.message));
  await stub(page, overrides);
  return { context, page, mobile };
}

async function run() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM || process.env.CHROMIUM_PATH || (existsSync("/usr/bin/google-chrome") ? "/usr/bin/google-chrome" : undefined);
  const browser = await chromium.launch({ executablePath, args: ["--no-sandbox"] });
  if (SHOTS) await mkdir(SHOTS, { recursive: true });
  let checks = 0;

  for (const theme of ["light", "dark"]) for (const width of WIDTHS) {
    if (theme === "dark" && ![320, 390, 768, 1440].includes(width)) continue;
    const { context, page, mobile } = await newPage(browser, width, theme);
    await page.goto(`${base}/admin/index.html`);
    await page.waitForSelector("#dashboardView:not(.hidden)");
    await page.waitForSelector("[data-kpis] .ax-kpi-value", { timeout: 8000 }).catch(async () => fail(`${width}px ${theme}`, "home KPIs did not render: " + await page.evaluate(() => `view=${state.view} hash=${location.hash} title=${document.getElementById("pageTitle").textContent} content=${document.getElementById("content").innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 300)}`)));
    await page.waitForSelector('[data-slot="feed"] .ax-feed, [data-slot="feed"] .ax-empty', { timeout: 8000 }).catch(() => fail(`${width}px ${theme}`, "activity feed did not render"));
    checks++;
    if (await page.evaluate(() => document.documentElement.dataset.theme) !== theme) fail(`${width}px`, `system theme ${theme} not applied`);

    for (const view of VIEWS) {
      await page.evaluate(v => openView(v), view);
      await page.waitForTimeout(view === "overview" ? 600 : 300);
      checks++;
      const problems = await layoutProblems(page);
      if (problems.length) fail(`${width}px ${theme} ${view}`, "overflow: " + problems.join("; "));
      if (mobile) {
        checks++;
        const small = await smallTargets(page, "#dashboardView");
        if (small.length) fail(`${width}px ${theme} ${view}`, "touch targets < 44px: " + small.join("; "));
      }
      if (SHOTS && ["overview", "inbox", "activity", "nfc", "clients", "finance"].includes(view) && [390, 1440].includes(width)) await page.screenshot({ path: `${SHOTS}/${theme}-${width}-${view}.png`, fullPage: false });
    }

    checks++;
    const bottomNav = await page.isVisible("#ad-bottom-nav");
    if (mobile !== bottomNav) fail(`${width}px`, `bottom nav visible=${bottomNav}, expected ${mobile}`);
    const sidebar = await page.isVisible("#ax-sidebar");
    if (mobile === sidebar) fail(`${width}px`, `sidebar visible=${sidebar}, expected ${!mobile}`);

    if (theme === "light" && [390, 1440].includes(width)) {
      let step = "start";
      const mark = name => { step = name; };
      try {
        mark("approve");
        // Inbox: approve a paid request inline, then open drawer of an unpaid one and mark paid.
        await page.evaluate(() => openView("inbox"));
        await page.waitForSelector(".ax-inbox-row");
        const before = posted.length;
        await page.locator('.ax-inbox-row[data-key^="nfc:"] [data-act="approve"]').first().click();
        await page.waitForTimeout(250);
        const approve = posted.slice(before).find(p => p.path.startsWith("/api/admin/nfc/"));
        checks++;
        if (!approve || approve.body.status !== "approved" || approve.method !== "PATCH") fail(`${width}px inbox`, "inline approve did not PATCH status=approved " + JSON.stringify(approve));
        await page.evaluate(() => openView("inbox"));
        await page.waitForSelector(".ax-inbox-row");
        mark("drawer");
        await page.locator('.ax-inbox-row[data-key^="menu:"] .ax-row-title').first().click();
        await page.waitForSelector(".ax-drawer");
        await page.waitForTimeout(350);
        checks++;
        const drawerProblems = await layoutProblems(page);
        if (drawerProblems.length) fail(`${width}px drawer`, drawerProblems.join("; "));
        if (mobile) { const small = await smallTargets(page, ".ax-drawer"); if (small.length) fail(`${width}px drawer`, "touch targets: " + small.join("; ")); }
        const links = await page.$$eval(".ax-drawer a", as => as.map(a => a.getAttribute("href")));
        if (!links.some(h => h.startsWith("tel:")) || !links.some(h => h.startsWith("https://wa.me/90")) || !links.some(h => h.startsWith("mailto:"))) fail(`${width}px drawer`, "contact links missing: " + links.join(","));
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-${width}-drawer.png` });
        const b2 = posted.length;
        await page.click('.ax-drawer [data-act="paid"]');
        await page.waitForTimeout(250);
        const paid = posted.slice(b2).find(p => p.path.startsWith("/api/admin/auramenu/"));
        checks++;
        if (!paid || paid.body.paymentStatus !== "paid") fail(`${width}px drawer`, "mark paid did not PATCH paymentStatus=paid");
        mark("reject");
        // Reject requires confirmation; cancelling sends nothing.
        await page.evaluate(() => openView("inbox"));
        await page.waitForSelector(".ax-inbox-row");
        await page.locator('.ax-inbox-row[data-key^="menu:"] .ax-row-title').first().click();
        await page.click('.ax-drawer [data-act="reject"]');
        await page.waitForSelector(".ad-sheet [data-no]");
        const b3 = posted.length;
        await page.click(".ad-sheet [data-no]");
        await page.waitForTimeout(200);
        checks++;
        if (posted.length !== b3) fail(`${width}px reject`, "cancelled reject still sent a request");
        await page.keyboard.press("Escape");

        mark("palette");
        // Command palette
        await page.keyboard.press("Control+k");
        await page.waitForSelector(".ax-palette input");
        await page.keyboard.type("lezzet");
        await page.waitForTimeout(300);
        const items = await page.$$eval(".ax-palette-item", els => els.map(e => e.textContent));
        checks++;
        if (!items.some(t => t.includes("Lezzet"))) fail(`${width}px palette`, "search did not find request: " + items.join("|"));
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-${width}-palette.png` });
        await page.keyboard.press("Escape");
        checks++;
        if (await page.isVisible(".ax-palette")) fail(`${width}px palette`, "Escape did not close");

        mark("theme");
        // Theme toggle persists
        await page.evaluate(() => openView("overview"));
        await page.click("#ax-theme");
        checks++;
        if (await page.evaluate(() => [document.documentElement.dataset.theme, localStorage.getItem("aura-admin-theme")].join()) !== "dark,dark") fail(`${width}px theme`, "toggle did not switch to dark and persist");
        await page.reload();
        await page.waitForSelector("#dashboardView:not(.hidden)");
        if (await page.evaluate(() => document.documentElement.dataset.theme) !== "dark") fail(`${width}px theme`, "dark theme not restored after reload");
        await page.evaluate(() => localStorage.removeItem("aura-admin-theme"));

        if (mobile) {
          mark("mobile-more");
        // Bottom nav, More sheet, quick actions, payment form
          const tabs = await page.$$eval("#ad-bottom-nav button", b => b.map(x => x.textContent.replace(/\d+/g, "").trim() || x.getAttribute("aria-label")));
          checks++;
          if (tabs.join(",") !== "Home,Inbox,Quick actions,Customers,More") fail(`${width}px`, "bottom nav: " + tabs.join(","));
          await page.click('#ad-bottom-nav [data-tab="more"]');
          await page.waitForSelector(".ad-sheet .ax-menu-entry");
          const more = await page.textContent(".ad-sheet");
          checks++;
          for (const label of ["Activity", "Customers", "NFC cards", "Invoices", "Settings", "Log out", " theme"]) if (!more.includes(label)) fail(`${width}px more`, "missing " + label);
          const sheetSmall = await smallTargets(page, ".ad-sheet");
          if (sheetSmall.length) fail(`${width}px more`, sheetSmall.join("; "));
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-${width}-more.png` });
          await page.keyboard.press("Escape");
          mark("quick");
          await page.click("#ad-fab");
          await page.waitForSelector(".ad-action");
          checks++;
          const actions = await page.$$eval(".ad-action", b => b.map(x => x.dataset.action));
          for (const a of ["customer", "lead", "payment", "invoice", "task", "expense", "approve", "contact", "auri"]) if (!actions.includes(a)) fail(`${width}px quick`, "missing action " + a);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-${width}-actions.png` });
          mark("payment");
          await page.click('.ad-action[data-action="payment"]');
          await page.waitForSelector('.ad-form [name="amount"]');
          await page.fill('.ad-form [name="amount"]', "1250.50");
          await page.selectOption('.ad-form [name="clientId"]', "1");
          const b4 = posted.length;
          await page.click('.ad-form button[type="submit"]');
          await page.waitForTimeout(300);
          const sent = posted.slice(b4).find(p => p.path === "/api/admin/v2/finance/payments");
          checks++;
          if (!sent || sent.body.amount !== 1250.5 || sent.body.clientId !== 1) fail(`${width}px payment`, "payment POST malformed " + JSON.stringify(sent));
        } else {
          mark("desktop");
        // Desktop: sidebar groups, collapse, New menu
          checks++;
          const groups = await page.$$eval("#sideNav .ax-nav-group", g => g.map(x => x.dataset.group));
          if (groups.join(",") !== "workspace,sales,products,finance,company") fail(`${width}px sidebar`, "groups: " + groups.join(","));
          await page.click("#ax-collapse");
          const w = await page.evaluate(() => document.getElementById("ax-sidebar").getBoundingClientRect().width);
          if (w > 80) fail(`${width}px sidebar`, "collapse did not shrink sidebar: " + w);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-${width}-collapsed.png` });
          await page.click("#ax-collapse");
          await page.click("#ax-new");
          await page.waitForSelector(".ax-menu-pop [data-action]");
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-${width}-new.png` });
          await page.keyboard.press("Escape");
          await page.click("#ax-bell");
          await page.waitForSelector(".ax-menu-pop");
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/light-${width}-bell.png` });
          await page.keyboard.press("Escape");
        }
      } catch (error) { fail(`${width}px interaction (${step})`, String(error.message).split("\n")[0]); }
    }
    await context.close();
  }

  // Viewer: no finance, no write actions, no security log in activity.
  {
    const viewer = { id: "v", username: "viewer", displayName: "Viewer", role: "viewer" };
    const { context, page } = await newPage(browser, 390, "light", { overrides: {
      "/api/admin/session": { authenticated: true, user: viewer },
      "/api/admin/v2/me": { capabilities: ["dashboard.view", "crm.view", "products.view", "ops.view"] },
      "/api/admin/v2/command-center": { ...FIXTURES["/api/admin/v2/command-center"], finance: null, restricted: ["finance"] },
    } });
    try {
      await page.goto(`${base}/admin/index.html`);
      await page.waitForSelector("[data-kpis] .ax-kpi-value");
      await page.waitForTimeout(500);
      const text = await page.textContent("#content");
      checks++;
      if (text.includes("Collected this month") || !text.includes("Hidden for your role")) fail("viewer", "finance leaked or restriction missing");
      if (await page.locator('[data-act="approve"],[data-act="paid"]').count()) fail("viewer", "write actions shown to viewer");
      await page.click("#ad-fab");
      await page.waitForSelector(".ad-sheet");
      const actions = await page.$$eval(".ad-action", b => b.map(x => x.dataset.action));
      checks++;
      if (actions.some(a => ["customer", "lead", "payment", "invoice", "expense", "task"].includes(a))) fail("viewer", "write actions offered: " + actions.join(","));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/viewer-390.png` });
    } catch (error) { fail("viewer", String(error.message).split("\n")[0]); }
    await context.close();
  }

  // RTL
  {
    const { context, page } = await newPage(browser, 390, "light");
    try {
      await page.goto(`${base}/admin/index.html`);
      await page.waitForSelector("[data-kpis] .ax-kpi-value");
      await page.evaluate(() => { document.documentElement.dir = "rtl"; return openView("inbox"); });
      await page.waitForSelector(".ax-inbox-row");
      const problems = await layoutProblems(page);
      checks++;
      if (problems.length) fail("rtl", problems.join("; "));
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/rtl-390-inbox.png` });
    } catch (error) { fail("rtl", String(error.message).split("\n")[0]); }
    await context.close();
  }

  // Service worker must not reload on first install and must not cache API.
  {
    const { context, page } = await newPage(browser, 390, "light", { serviceWorkers: "allow" });
    let navigations = 0;
    page.on("framenavigated", frame => { if (frame === page.mainFrame()) navigations++; });
    try {
      await page.goto(`${base}/admin/index.html`);
      await page.waitForSelector("#dashboardView:not(.hidden)");
      await page.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 8000 }).catch(() => fail("service worker", "did not take control"));
      await page.waitForTimeout(1000);
      checks++;
      if (navigations !== 1) fail("service worker", `page navigated ${navigations} times on first visit`);
      const apiCached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys()).map(r => r.url)))).flat().filter(url => url.includes("/api/")));
      if (apiCached.length) fail("service worker", "API cached: " + apiCached.join(", "));
    } catch (error) { fail("service worker", String(error.message).split("\n")[0]); }
    await context.close();
  }

  // Login screen in both themes
  for (const theme of ["light", "dark"]) {
    const { context, page } = await newPage(browser, 1440, theme, { overrides: { "/api/admin/session": { authenticated: false } } });
    await page.goto(`${base}/admin/index.html`);
    await page.waitForSelector("#loginView:not(.hidden) #loginForm");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${theme}-login.png` });
    await context.close();
  }

  await browser.close();
  server.close();
  console.log(`Admin UI acceptance: ${checks} checks, ${failures.length} failure(s).`);
  for (const failure of failures.slice(0, 60)) console.log("FAIL " + failure);
  process.exit(failures.length ? 1 : 0);
}

run().catch(error => { console.error(error); process.exit(1); });
