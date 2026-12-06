/* AuraDigital Admin 2.0 — mobile shell, executive command center and PWA client.
 *
 * Loaded after admin.js and the legacy panels. It relies on their globals
 * (state, api, openView, visibleNav, canWrite) and always calls openView at
 * click time so every panel wrapper stays in effect. All numbers come from
 * /api/admin/v2/command-center; nothing is estimated client-side.
 */
(() => {
  "use strict";
  if (window.AuraMobileShell) return;

  const MOBILE = window.matchMedia("(max-width: 820px)");
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = id => document.getElementById(id);
  const call = (path, options) => (typeof api === "function" ? api(path, options) : Promise.reject(new Error("Not ready")));
  const allowed = view => typeof visibleNav === "function" && visibleNav().some(([id]) => id === view);
  const writable = () => typeof canWrite === "function" && canWrite();
  const currentView = () => (typeof state === "object" && state?.view) || "overview";
  const today = () => new Date().toISOString().slice(0, 10);

  const CURRENCY_LOCALE = { TRY: "tr-TR", USD: "en-US", EUR: "de-DE", TND: "fr-TN" };
  function fmt(amount, currency = "TRY") {
    if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return "—";
    try { return new Intl.NumberFormat(CURRENCY_LOCALE[currency] || "en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(Number(amount)); }
    catch { return `${Math.round(Number(amount))} ${currency}`; }
  }
  function fmtCurrencies(map) {
    if (map === null || map === undefined) return null;
    const entries = Object.entries(map);
    if (!entries.length) return fmt(0, "TRY");
    return entries.map(([currency, amount]) => fmt(amount, currency)).join(" · ");
  }

  let me = null;
  let registry = null;
  const positions = (() => { try { return JSON.parse(sessionStorage.getItem("ad-scroll") || "{}"); } catch { return {}; } })();
  function savePositions() { try { sessionStorage.setItem("ad-scroll", JSON.stringify(positions)); } catch { /* private mode */ } }

  async function capabilities() {
    if (me) return me.capabilities;
    try { me = await call("/api/admin/v2/me"); } catch { me = { capabilities: [] }; }
    return me.capabilities || [];
  }
  const has = (caps, cap) => Array.isArray(caps) && caps.includes(cap);

  async function loadRegistry() {
    if (registry) return registry;
    try { registry = (await call("/api/admin/v2/registry")).products || []; }
    catch { registry = []; }
    return registry;
  }

  /* ---------------- navigation ---------------- */
  const PRODUCT_VIEWS = new Set(["auramenu", "nfc", "quicksite", "aurapops", "menuaccess", "orders", "shop"]);
  const tabFor = view => view === "overview" ? "home" : (view === "clients" || view === "crm") ? "crm" : PRODUCT_VIEWS.has(view) ? "products" : view === "ai" ? "auri" : "more";

  async function go(view) {
    positions[currentView()] = window.scrollY;
    savePositions();
    closeSheet();
    if (typeof openView === "function") await openView(view);
    requestAnimationFrame(() => window.scrollTo(0, positions[view] || 0));
    syncNav();
  }

  function syncNav() {
    const nav = $("ad-bottom-nav");
    if (!nav) return;
    const tab = tabFor(currentView());
    nav.querySelectorAll("button[data-tab]").forEach(button => {
      if (button.dataset.tab === tab) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
  }

  function buildChrome() {
    if ($("ad-bottom-nav")) return;
    document.body.classList.add("ad-shell-on");
    const nav = document.createElement("nav");
    nav.id = "ad-bottom-nav";
    nav.className = "ad-bottom-nav";
    nav.setAttribute("aria-label", "Primary");
    nav.innerHTML = [
      ["home", "⌂", "Home"], ["crm", "♙", "CRM"], ["products", "▦", "Products"], ["auri", "✦", "Auri"], ["more", "≡", "More"],
    ].map(([tab, icon, label]) => `<button type="button" data-tab="${tab}"><span aria-hidden="true">${icon}</span>${label}</button>`).join("");
    nav.addEventListener("click", event => {
      const button = event.target.closest("button[data-tab]");
      if (!button) return;
      const tab = button.dataset.tab;
      if (tab === "home") go("overview");
      else if (tab === "crm") go("clients");
      else if (tab === "products") openProducts(button);
      else if (tab === "auri") openAuri(button);
      else openMore(button);
    });
    const fab = document.createElement("button");
    fab.type = "button";
    fab.id = "ad-fab";
    fab.className = "ad-fab";
    fab.setAttribute("aria-label", "Quick actions");
    fab.innerHTML = '<span aria-hidden="true">＋</span>';
    fab.addEventListener("click", () => openQuickActions(fab));
    const sheetRoot = document.createElement("div");
    sheetRoot.id = "ad-sheet-root";
    sheetRoot.className = "ad-sheet-root";
    sheetRoot.hidden = true;
    const toast = document.createElement("div");
    toast.id = "ad-toast";
    toast.className = "ad-toast";
    toast.setAttribute("role", "status");
    toast.hidden = true;
    const net = document.createElement("div");
    net.id = "ad-net";
    net.className = "ad-net";
    net.setAttribute("role", "status");
    net.hidden = navigator.onLine !== false;
    net.textContent = "You are offline. Data cannot load or be saved until the connection returns.";
    document.body.append(nav, fab, sheetRoot, toast, net);
    syncNav();
  }

  function removeChrome() {
    document.body.classList.remove("ad-shell-on");
    ["ad-bottom-nav", "ad-fab", "ad-sheet-root", "ad-toast", "ad-net"].forEach(id => $(id)?.remove());
    me = null;
    registry = null;
  }

  /* ---------------- bottom sheet ---------------- */
  let lastOpener = null;
  let sheetKeyHandler = null;

  function openSheet(title, html, opener) {
    const root = $("ad-sheet-root");
    if (!root) return null;
    lastOpener = opener || document.activeElement;
    root.innerHTML = `<button type="button" class="ad-sheet-backdrop" aria-label="Close" tabindex="-1"></button>
      <section class="ad-sheet is-entering" role="dialog" aria-modal="true" aria-labelledby="ad-sheet-title">
        <button type="button" class="ad-sheet-grip" aria-label="Drag down or tap to close"></button>
        <div class="ad-sheet-head"><h2 id="ad-sheet-title">${esc(title)}</h2><button type="button" class="ad-sheet-close" aria-label="Close">×</button></div>
        <div class="ad-sheet-body">${html}</div>
      </section>`;
    root.hidden = false;
    document.body.style.overflow = "hidden";
    const sheet = root.querySelector(".ad-sheet");
    requestAnimationFrame(() => sheet.classList.remove("is-entering"));
    root.querySelector(".ad-sheet-backdrop").addEventListener("click", closeSheet);
    root.querySelector(".ad-sheet-close").addEventListener("click", closeSheet);
    bindSwipeToClose(root.querySelector(".ad-sheet-grip"), sheet);
    sheetKeyHandler = event => {
      if (event.key === "Escape") { event.preventDefault(); closeSheet(); return; }
      if (event.key !== "Tab") return;
      const focusable = [...sheet.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null);
      if (!focusable.length) return;
      const firstEl = focusable[0], lastEl = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === firstEl) { event.preventDefault(); lastEl.focus(); }
      else if (!event.shiftKey && document.activeElement === lastEl) { event.preventDefault(); firstEl.focus(); }
    };
    document.addEventListener("keydown", sheetKeyHandler);
    sheet.querySelectorAll("input,select,textarea").forEach(field => field.addEventListener("focus", () => setTimeout(() => field.scrollIntoView({ block: "center", behavior: "smooth" }), 250)));
    (sheet.querySelector(".ad-sheet-body input,.ad-sheet-body select,.ad-sheet-body button,.ad-sheet-body a") || sheet.querySelector(".ad-sheet-close")).focus({ preventScroll: true });
    return sheet;
  }

  function closeSheet() {
    const root = $("ad-sheet-root");
    if (!root || root.hidden) return;
    root.hidden = true;
    root.innerHTML = "";
    document.body.style.overflow = "";
    if (sheetKeyHandler) document.removeEventListener("keydown", sheetKeyHandler);
    sheetKeyHandler = null;
    if (lastOpener && document.body.contains(lastOpener)) lastOpener.focus({ preventScroll: true });
  }

  function bindSwipeToClose(handle, sheet) {
    let startY = null;
    handle.addEventListener("click", closeSheet);
    handle.addEventListener("pointerdown", event => { startY = event.clientY; handle.setPointerCapture(event.pointerId); });
    handle.addEventListener("pointermove", event => {
      if (startY === null) return;
      const delta = Math.max(0, event.clientY - startY);
      sheet.style.transform = `translateY(${delta}px)`;
    });
    const end = event => {
      if (startY === null) return;
      const delta = event.clientY - startY;
      startY = null;
      sheet.style.transform = "";
      if (delta > 80) closeSheet();
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  function toast(message, actionLabel, onAction) {
    const el = $("ad-toast");
    if (!el) return;
    el.innerHTML = `<span>${esc(message)}</span>${actionLabel ? `<button type="button">${esc(actionLabel)}</button>` : ""}`;
    el.hidden = false;
    if (actionLabel) el.querySelector("button").addEventListener("click", () => { el.hidden = true; onAction?.(); });
    else setTimeout(() => { el.hidden = true; }, 3500);
  }

  /* ---------------- sheets: products, more, auri ---------------- */
  function menuItem({ icon, title, detail, view, pill, pillClass, disabled }) {
    const tag = disabled ? "div" : "button";
    return `<${tag} ${disabled ? 'aria-disabled="true"' : `type="button" data-go="${esc(view)}"`} class="ad-menu-item"><span class="ad-ico" aria-hidden="true">${esc(icon)}</span><span><strong>${esc(title)}</strong>${detail ? `<small>${esc(detail)}</small>` : ""}</span>${pill ? `<span class="ad-pill ${esc(pillClass || "")}">${esc(pill)}</span>` : '<span aria-hidden="true">›</span>'}</${tag}>`;
  }
  function bindGo(sheet) {
    sheet?.querySelectorAll("[data-go]").forEach(button => button.addEventListener("click", () => go(button.dataset.go)));
  }

  async function openProducts(opener) {
    const sheet = openSheet("Products & services", '<div class="ad-skeleton"><i></i><i></i></div>', opener);
    const products = await loadRegistry();
    if (!sheet?.isConnected) return;
    const body = sheet.querySelector(".ad-sheet-body");
    const list = products.length ? products : [];
    body.innerHTML = list.length ? `<div class="ad-menu">${list.map(product => {
      const usable = product.adminView && allowed(product.adminView) && product.status !== "planned";
      const label = product.status === "active" ? "Active" : product.status === "partial" ? "Partial" : "Planned";
      const detail = product.status === "active" ? (product.missing.length ? "Missing: " + product.missing.join(", ") : "Connected to live records") : (product.missing || []).join("; ");
      return menuItem({ icon: product.icon, title: product.name, detail, view: product.adminView, pill: label, pillClass: product.status, disabled: !usable });
    }).join("")}</div>` : '<p class="ad-empty">The product registry could not be loaded. Check your connection and try again.</p>';
    bindGo(sheet);
  }

  function openMore(opener) {
    const groups = [
      ["Command center", [
        ["finance", "◫", "Finance", "Invoices, subscriptions, expenses"],
        ["requests", "▣", "Projects & orders", "Every customer request in one list"],
        ["operations", "▥", "Tasks & operations", "Pipeline, tasks, quotations"],
        ["analytics", "⌁", "Marketing & growth", "Website traffic and key actions (campaign tracking is planned)"],
      ]],
      ["Company", [
        ["staff", "♙", "Employees", "Employee dashboards and activity"],
        ["catalog", "◈", "Services & pricing", "Packages, services, global pricing"],
        ["settingsgroup", "⚙", "Settings & security", "Team access, audit log, notes"],
        [null, "☁", "Infrastructure", "Planned — needs a read-only Cloudflare API integration"],
      ]],
    ];
    const user = typeof state === "object" ? state.user : null;
    const html = groups.map(([title, items]) => {
      const visible = items.filter(([view]) => view === null || allowed(view));
      if (!visible.length) return "";
      return `<section class="ad-sheet-group"><h3>${esc(title)}</h3><div class="ad-menu">${visible.map(([view, icon, label, detail]) => menuItem({ icon, title: label, detail, view, disabled: view === null, pill: view === null ? "Planned" : "", pillClass: "planned" })).join("")}</div></section>`;
    }).join("") + `<section class="ad-sheet-group"><h3>Account</h3><div class="ad-menu"><div class="ad-menu-item" aria-disabled="true"><span class="ad-ico" aria-hidden="true">◎</span><span><strong>${esc(user?.displayName || user?.username || "Signed in")}</strong><small>${esc(user?.role || "")}</small></span><span></span></div><button type="button" class="ad-menu-item" data-logout><span class="ad-ico" aria-hidden="true">⇥</span><span><strong>Log out</strong><small>Ends this session on this device</small></span><span aria-hidden="true">›</span></button></div></section>`;
    const sheet = openSheet("More", html, opener);
    bindGo(sheet);
    sheet?.querySelector("[data-logout]")?.addEventListener("click", () => { closeSheet(); $("logoutBtn")?.click(); });
  }

  function openAuri(opener) {
    if (allowed("ai")) return go("ai");
    openSheet("Auri", `<div class="ad-card ad-briefing"><img src="/media/auri/studio-v1/avatar.webp" alt="Auri" width="52" height="52" loading="lazy"><div><h3>Auri needs owner or manager access</h3><ul><li>Your account can read the command center and CRM.</li><li>Ask the owner to change your role in Settings &amp; security.</li></ul></div></div>`, opener);
  }

  /* ---------------- quick actions ---------------- */
  const SERVICES = ["Website", "AuraMenu", "NFC / QR", "AuraPops", "AuraWeddings", "AuraControl", "Other"];
  const EXPENSE_CATEGORIES = ["Tools", "Hosting", "Advertising", "Production", "Freelancer", "Office", "Tax / Accounting", "Other"];
  let clientsCache = null;
  async function clients() {
    if (clientsCache) return clientsCache;
    try { clientsCache = (await call("/api/admin/clients")).items || []; } catch { clientsCache = []; }
    setTimeout(() => { clientsCache = null; }, 60_000);
    return clientsCache;
  }
  const clientOptions = (list, optional = true) => `${optional ? '<option value="">No customer</option>' : ""}${list.map(c => `<option value="${esc(c.id)}">${esc(c.company || c.name)}</option>`).join("")}`;

  async function openQuickActions(opener) {
    const caps = await capabilities();
    const write = writable();
    const actions = [
      ["customer", "♙", "Add customer", write],
      ["lead", "✚", "Add lead", write],
      ["payment", "₺", "Register payment", has(caps, "finance.write")],
      ["invoice", "≡", "Create invoice", write],
      ["task", "☑", "Create task", write && allowed("operations")],
      ["approve", "✓", "Approve request", allowed("requests")],
      ["contact", "☎", "Contact customer", allowed("clients")],
      ["expense", "−", "Record expense", write],
      ["auri", "✦", "Ask Auri", allowed("ai")],
    ].filter(([, , , ok]) => ok);
    const sheet = openSheet("Quick actions", actions.length ? `<div class="ad-actions-grid">${actions.map(([key, icon, label]) => `<button type="button" class="ad-action" data-action="${key}"><span aria-hidden="true">${icon}</span>${label}</button>`).join("")}</div>` : '<p class="ad-empty">Your account is read-only, so no quick actions are available.</p>', opener);
    sheet?.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", () => runAction(button.dataset.action, opener)));
  }

  function formSheet(title, fieldsHtml, submitLabel, onSubmit, opener) {
    const sheet = openSheet(title, `<form class="ad-form" novalidate>${fieldsHtml}<p class="ad-form-notice" role="status"></p><div class="ad-form-actions"><button type="button" class="ad-btn ad-btn-light" data-cancel>Cancel</button><button type="submit" class="ad-btn">${esc(submitLabel)}</button></div></form>`, opener);
    if (!sheet) return;
    const form = sheet.querySelector("form");
    const notice = form.querySelector(".ad-form-notice");
    form.querySelector("[data-cancel]").addEventListener("click", closeSheet);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      if (navigator.onLine === false) { notice.className = "ad-form-notice error"; notice.textContent = "You are offline. Nothing was saved."; return; }
      const submit = form.querySelector("button[type=submit]");
      submit.disabled = true;
      notice.className = "ad-form-notice";
      notice.textContent = "Saving…";
      try {
        await onSubmit(Object.fromEntries(new FormData(form)));
        closeSheet();
        clientsCache = null;
        toast("Saved.");
        if (typeof openView === "function") await openView(currentView());
      } catch (error) {
        notice.className = "ad-form-notice error";
        notice.textContent = error.message || "Could not save.";
        submit.disabled = false;
      }
    });
    return sheet;
  }

  const input = (name, label, attrs = "") => `<label>${esc(label)}<input name="${name}" ${attrs}></label>`;
  const select = (name, label, options, attrs = "") => `<label>${esc(label)}<select name="${name}" ${attrs}>${options}</select></label>`;
  const opts = list => list.map(item => Array.isArray(item) ? `<option value="${esc(item[0])}">${esc(item[1])}</option>` : `<option>${esc(item)}</option>`).join("");
  const post = (path, body, method = "POST") => call(path, { method, body: JSON.stringify(body) });

  async function runAction(key, opener) {
    if (key === "approve") return go("requests");
    if (key === "auri") return go("ai");
    if (key === "contact") return openContacts(opener);
    if (key === "customer" || key === "lead") {
      return formSheet(key === "lead" ? "Add lead" : "Add customer",
        input("name", "Contact name", 'required minlength="2" maxlength="120" autocomplete="name"') +
        input("company", "Business", 'maxlength="160" autocomplete="organization"') +
        `<div class="ad-row">${input("phone", "Phone / WhatsApp", 'type="tel" inputmode="tel" maxlength="40" autocomplete="tel"')}${input("email", "Email", 'type="email" inputmode="email" maxlength="160" autocomplete="email"')}</div>` +
        select("service", "Interested in", opts(SERVICES)) +
        `<label>Notes<textarea name="notes" maxlength="2000"></textarea></label>`,
        key === "lead" ? "Add lead" : "Add customer",
        data => post("/api/admin/clients", { name: data.name, company: data.company || "", email: data.email || "", phone: data.phone || "", service: data.service || "", status: key === "lead" ? "lead" : "active", renewal_date: null, notes: data.notes || "" }),
        opener);
    }
    if (key === "payment") {
      const [list, products] = await Promise.all([clients(), loadRegistry()]);
      const productOptions = opts(products.filter(p => p.status !== "planned").map(p => [p.key, p.name]));
      return formSheet("Register payment",
        `<div class="ad-row">${input("amount", "Amount received", 'required type="number" inputmode="decimal" min="0.01" step="0.01"')}${select("currency", "Currency", opts(["TRY", "USD", "EUR", "TND"]))}</div>` +
        select("productKey", "Product", productOptions || opts([["other", "Other services"]])) +
        select("clientId", "Customer", clientOptions(list)) +
        `<div class="ad-row">${input("receivedAt", "Date received", `required type="date" value="${today()}"`)}${select("method", "Method", opts([["bank_transfer", "Bank transfer"], ["cash", "Cash"], ["card", "Card"], ["iyzico", "iyzico"], ["paypal", "PayPal"], ["other", "Other"]]))}</div>` +
        input("reference", "Reference", 'maxlength="120" placeholder="Bank reference or receipt no."'),
        "Register payment",
        data => post("/api/admin/v2/finance/payments", { ...data, amount: Number(data.amount), clientId: data.clientId ? Number(data.clientId) : null }),
        opener);
    }
    if (key === "invoice") {
      const list = await clients();
      return formSheet("Create invoice",
        select("client_id", "Customer", clientOptions(list)) +
        `<div class="ad-row">${input("invoice_number", "Invoice number", 'required maxlength="60"')}${input("amount", "Amount (TL)", 'required type="number" inputmode="decimal" min="0" step="0.01"')}</div>` +
        `<div class="ad-row">${select("status", "Status", opts([["sent", "Sent"], ["draft", "Draft"]]))}${input("due_date", "Due date", 'type="date"')}</div>` +
        `<label>Notes<textarea name="notes" maxlength="2000"></textarea></label>`,
        "Create invoice",
        data => post("/api/admin/invoices", { client_id: data.client_id ? Number(data.client_id) : null, invoice_number: data.invoice_number, amount: Number(data.amount), status: data.status, due_date: data.due_date || null, notes: data.notes || "" }),
        opener);
    }
    if (key === "task") {
      const list = await clients();
      return formSheet("Create task",
        input("title", "Task", 'required minlength="3" maxlength="160"') +
        select("clientId", "Customer", clientOptions(list)) +
        `<div class="ad-row">${select("priority", "Priority", opts([["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]]))}${input("dueDate", "Due date", 'type="date"')}</div>`,
        "Create task",
        data => post("/api/admin/ops/tasks", { title: data.title, clientId: data.clientId ? Number(data.clientId) : null, priority: data.priority, dueDate: data.dueDate || null }),
        opener);
    }
    if (key === "expense") {
      return formSheet("Record expense",
        `<div class="ad-row">${input("amount", "Amount (TL)", 'required type="number" inputmode="decimal" min="0.01" step="0.01"')}${input("date", "Date", `required type="date" value="${today()}"`)}</div>` +
        select("category", "Category", opts(EXPENSE_CATEGORIES)) +
        input("description", "Description", 'required maxlength="200"') +
        `<label>Notes<textarea name="notes" maxlength="2000"></textarea></label>`,
        "Record expense",
        data => post("/api/admin/expenses", { category: data.category, description: data.description, amount: Number(data.amount), date: data.date, notes: data.notes || "" }),
        opener);
    }
    return null;
  }

  async function openContacts(opener) {
    const sheet = openSheet("Contact a customer", `<label class="ad-form"><span class="ad-visually-hidden">Search customers</span><input type="search" placeholder="Search name, business, phone…" aria-label="Search customers" data-contact-search></label><div class="ad-menu" data-contact-list style="margin-top:12px"><div class="ad-skeleton"><i></i></div></div>`, opener);
    const list = await clients();
    if (!sheet?.isConnected) return;
    const target = sheet.querySelector("[data-contact-list]");
    const searchBox = sheet.querySelector("[data-contact-search]");
    const render = () => {
      const q = searchBox.value.trim().toLowerCase();
      const rows = list.filter(c => !q || [c.name, c.company, c.phone, c.email].join(" ").toLowerCase().includes(q)).slice(0, 40);
      target.innerHTML = rows.length ? rows.map(c => {
        const digits = String(c.phone || "").replace(/[^\d+]/g, "");
        const wa = digits.replace(/^\+/, "").replace(/^0/, "90");
        const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(c.email || "")) ? c.email : "";
        return `<article class="ad-contact"><div><strong>${esc(c.company || c.name)}</strong><small>${esc(c.company ? c.name : c.service || "")}${c.status ? " · " + esc(c.status) : ""}</small></div><div class="ad-contact-links">${digits ? `<a href="tel:${esc(digits)}">Call</a><a href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : "<span>No phone</span><span>No WhatsApp</span>"}${email ? `<a href="mailto:${esc(email)}">Email</a>` : "<span>No email</span>"}</div></article>`;
      }).join("") : '<p class="ad-empty">No matching customers.</p>';
    };
    searchBox.addEventListener("input", render);
    render();
  }

  /* ---------------- executive command center ---------------- */
  const RANGES = [["today", "Today"], ["week", "This week"], ["month", "This month"], ["year", "This year"]];
  let rangeKey = (() => { try { return sessionStorage.getItem("ad-range") || "month"; } catch { return "month"; } })();

  function rangeDates(data, key) {
    const d = data?.dates;
    if (!d) return null;
    return { today: [d.today, d.today], week: [d.weekStart, d.today], month: [d.monthStart, d.today], year: [d.yearStart, d.today] }[key];
  }

  function kpi(label, value, note, view, flags = "") {
    const empty = value === null || value === undefined || value === "—";
    return `<button type="button" class="ad-kpi ${empty ? "is-empty" : ""} ${flags}" ${view ? `data-go="${esc(view)}"` : ""} ${empty ? `title="${esc(note)}"` : ""}><span>${esc(label)}</span><strong>${esc(empty ? "—" : value)}</strong><small>${esc(note)}</small></button>`;
  }

  function briefing(data) {
    const f = data.finance, s = data.sales, o = data.operations;
    const lines = [];
    if (f?.collected?.today && Object.keys(f.collected.today).length) lines.push(`Collected today: ${fmtCurrencies(f.collected.today)}.`);
    if (f?.target) lines.push(`Monthly target: ${f.target.progress ?? 0}% reached (${fmt(f.target.collected, f.target.currency)} of ${fmt(f.target.amount, f.target.currency)}).`);
    const approvals = (o?.pendingRequests || []).reduce((sum, r) => sum + (r.paidAwaitingApproval || 0), 0);
    if (approvals) lines.push(`${approvals} paid request${approvals === 1 ? "" : "s"} waiting for your approval.`);
    if (f?.overdueInvoices?.count) lines.push(`${f.overdueInvoices.count} overdue invoice${f.overdueInvoices.count === 1 ? "" : "s"} (${fmt(f.overdueInvoices.amount)}).`);
    if (o?.overdueTasks?.length) lines.push(`${o.overdueTasks.length} overdue task${o.overdueTasks.length === 1 ? "" : "s"} in Operations.`);
    const soon = (f?.upcomingRenewals || []).filter(r => r.date <= data.dates.in7).length;
    if (soon) lines.push(`${soon} subscription renewal${soon === 1 ? "" : "s"} due within 7 days.`);
    if (s?.newLeads) lines.push(`${s.newLeads} new lead${s.newLeads === 1 ? "" : "s"} in the selected period.`);
    if (!lines.length) lines.push("Nothing urgent in your records right now.");
    return `<section class="ad-card ad-briefing" aria-label="Daily briefing"><img src="/media/auri/studio-v1/avatar.webp" alt="Auri" width="52" height="52" loading="lazy"><div><h3>Daily briefing <em>${esc(new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" }))}</em></h3><ul>${lines.map(line => `<li>${esc(line)}</li>`).join("")}</ul><p class="ad-briefing-note">Facts from your records only. AI recommendations are a later phase.</p></div></section>`;
  }

  function renderCommandCenter(data, caps) {
    const f = data.finance, s = data.sales, o = data.operations;
    const range = RANGES.find(([key]) => key === rangeKey) || RANGES[2];
    const collected = f ? (rangeKey === "today" ? f.collected.today : rangeKey === "week" ? f.collected.week : rangeKey === "year" ? f.collected.year : f.collected.month) : null;
    const cards = [];
    if (f) {
      cards.push(kpi(`Collected · ${range[1].toLowerCase()}`, fmtCurrencies(collected), "Registered payments, per currency", "finance"));
      cards.push(kpi("Net cash · this month", f.netCashMonth ? fmt(f.netCashMonth.amount) : null, f.netCashMonth ? "TRY collected − TRY expenses" : "Not recorded yet", "expenses", f.netCashMonth && f.netCashMonth.amount < 0 ? "is-alert" : ""));
      cards.push(kpi("Outstanding invoices", f.outstandingInvoices ? fmt(f.outstandingInvoices.amount) : null, f.outstandingInvoices ? `${f.outstandingInvoices.count} open${f.overdueInvoices?.count ? ` · ${f.overdueInvoices.count} overdue` : ""}` : "Invoices not available", "invoices", f.overdueInvoices?.count ? "is-alert" : ""));
      cards.push(kpi("MRR", f.mrr ? fmt(f.mrr.amount) : null, f.mrr ? `ARR ${fmt(f.arr.amount)}` : "No subscription records", "subscriptions"));
      cards.push(kpi("Active subscriptions", f.activeSubscriptions, `${(f.upcomingRenewals || []).length} renewals in 30 days`, "subscriptions"));
      cards.push(kpi("Expenses · this month", f.expenses.month === null ? null : fmt(f.expenses.month), "Recorded expenses (TL)", "expenses"));
    }
    cards.push(kpi(`New leads · ${range[1].toLowerCase()}`, s.newLeads, `${s.openLeads ?? "—"} open leads in CRM`, "clients"));
    cards.push(kpi("Active customers", s.activeCustomers, "CRM status: active", "clients"));
    cards.push(kpi("Win rate", s.winRate ? `${s.winRate.percent}%` : null, s.winRate ? `${s.winRate.won} won · ${s.winRate.lost} lost` : "No closed deals in the pipeline yet", "operations"));
    cards.push(kpi("Overdue tasks", o.overdueTasks ? o.overdueTasks.length : null, `${o.openOrders ?? "—"} open orders`, "operations", o.overdueTasks?.length ? "is-alert" : ""));

    const actions = data.actions.length ? `<ul class="ad-list">${data.actions.map(action => `<li><button type="button" class="sev-${esc(action.severity)}" ${action.view ? `data-go="${esc(action.view)}"` : ""}><i class="ad-dot" aria-hidden="true"></i><span>${esc(action.title)}${action.detail ? ` · ${esc(action.detail)}` : ""}</span><small>${esc(action.severity)}</small></button></li>`).join("")}</ul>` : '<p class="ad-empty">No priority actions. Everything in your records is on track.</p>';
    const pending = o.pendingRequests.filter(r => r.pending).map(r => `<li><button type="button" ${r.view ? `data-go="${esc(r.view)}"` : ""}><i class="ad-dot ${r.paidAwaitingApproval ? "sev-high" : "sev-low"}" aria-hidden="true"></i><span>${esc(r.name)}: ${esc(r.pending)} pending</span><small>${esc(r.paidAwaitingApproval || 0)} paid</small></button></li>`).join("");
    const renewals = f?.upcomingRenewals?.length ? `<ul class="ad-list">${f.upcomingRenewals.slice(0, 6).map(r => `<li><button type="button" data-go="subscriptions"><i class="ad-dot ${r.overdue ? "sev-high" : "sev-medium"}" aria-hidden="true"></i><span>${esc(r.client || r.plan)} · ${esc(fmt(r.amount))}</span><small>${esc(r.date)}</small></button></li>`).join("")}</ul>` : '<p class="ad-empty">No renewals in the next 30 days.</p>';
    const products = f?.revenueByProduct?.length ? `<ul class="ad-list">${f.revenueByProduct.map(p => `<li><button type="button" data-go="finance"><i class="ad-dot sev-low" aria-hidden="true"></i><span>${esc(p.name)}</span><small>${esc(fmt(p.amount, p.currency))}</small></button></li>`).join("")}</ul>` : `<p class="ad-empty">${f ? "No payments registered in this period. Use ＋ → Register payment to start the ledger." : "Finance is not available for your role."}</p>`;
    const target = f ? (f.target
      ? `<div class="ad-target"><div class="ad-target-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.min(100, f.target.progress ?? 0)}" aria-label="Monthly revenue target"><i style="width:${Math.min(100, f.target.progress ?? 0)}%"></i></div><p>${esc(fmt(f.target.collected, f.target.currency))} of ${esc(fmt(f.target.amount, f.target.currency))} · ${esc(f.target.progress ?? 0)}%</p></div>`
      : `<p class="ad-empty">No target set for ${esc(data.dates.period)}.</p>`) + (has(caps, "finance.targets") ? `<button type="button" class="ad-btn ad-btn-light" data-target style="margin-top:10px">${f.target ? "Change target" : "Set monthly target"}</button>` : "") : "";

    return `<div class="ad-cc-head"><h2>Command center<small>${esc(range[1])} · updated ${esc(new Date(data.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}</small></h2><div class="ad-range" role="group" aria-label="Period">${RANGES.map(([key, label]) => `<button type="button" data-range="${key}" aria-pressed="${key === rangeKey}">${label}</button>`).join("")}</div></div>
      ${data.restricted.includes("finance") ? '<p class="ad-notice">Financial figures are hidden for your role.</p>' : ""}
      <div class="ad-kpis" role="list" aria-label="Business metrics">${cards.join("")}</div>
      ${briefing(data)}
      <div class="ad-cc-grid">
        <section class="ad-card"><h3>Today's priorities <em>${esc(data.actions.length)}</em></h3>${actions}</section>
        ${f ? `<section class="ad-card"><h3>Monthly revenue target <em>${esc(data.dates.period)}</em></h3>${target}</section>` : ""}
        <section class="ad-card"><h3>Pending requests</h3>${pending ? `<ul class="ad-list">${pending}</ul>` : '<p class="ad-empty">No pending requests.</p>'}</section>
        ${f ? `<section class="ad-card"><h3>Upcoming renewals <em>30 days</em></h3>${renewals}</section>` : ""}
        <section class="ad-card"><h3>Revenue by product <em>${esc(range[1].toLowerCase())}</em></h3>${products}</section>
      </div>`;
  }

  function commandCenterRequest() {
    return Promise.all([capabilities(), (() => {
      const preset = rangeKey === "month" ? null : rangeDates(lastDates ? { dates: lastDates } : null, rangeKey);
      return call("/api/admin/v2/command-center" + (preset ? `?from=${preset[0]}&to=${preset[1]}` : ""));
    })()]);
  }
  let lastDates = null;

  async function mountCommandCenter(root, prefetched = null) {
    if (!root || root.querySelector(".ad-cc") || currentView() !== "overview") return;
    const block = document.createElement("section");
    block.className = "ad-cc";
    block.setAttribute("aria-label", "Command center");
    block.innerHTML = '<div class="ad-skeleton" aria-busy="true"><i></i></div>';
    const hero = root.querySelector(".cc-welcome--hero");
    if (hero) hero.after(block); else root.prepend(block);
    root.querySelector(".cc-metrics")?.setAttribute("aria-label", "Request metrics");
    const load = async (initial = null) => {
      const preset = rangeDates(block._data, rangeKey);
      const query = preset ? `?from=${preset[0]}&to=${preset[1]}` : "";
      try {
        const [caps, data] = initial ? await initial : await Promise.all([capabilities(), call("/api/admin/v2/command-center" + query)]);
        if (!block.isConnected || currentView() !== "overview") { block.remove(); return; }
        block._data = data;
        lastDates = data.dates || lastDates;
        const wanted = rangeDates(data, rangeKey);
        if (rangeKey !== "month" && wanted && (data.dates.from !== wanted[0] || data.dates.to !== wanted[1])) return load();
        block.innerHTML = renderCommandCenter(data, caps);
      } catch (error) {
        if (!block.isConnected) return;
        block.innerHTML = `<p class="ad-notice">The command center could not load (${esc(error.message)}). The rest of the dashboard still works. <button type="button" class="ad-btn ad-btn-light" data-retry>Retry</button></p>`;
        block.querySelector("[data-retry]")?.addEventListener("click", () => load());
        return;
      }
      bindGo(block);
      block.querySelectorAll("[data-range]").forEach(button => button.addEventListener("click", () => {
        rangeKey = button.dataset.range;
        try { sessionStorage.setItem("ad-range", rangeKey); } catch { /* ignore */ }
        load();
      }));
      block.querySelector("[data-target]")?.addEventListener("click", event => formSheet("Monthly revenue target",
        `<div class="ad-row">${input("amount", "Target amount", `required type="number" inputmode="decimal" min="0" step="1" value="${esc(block._data?.finance?.target?.amount ?? "")}"`)}${select("currency", "Currency", opts(["TRY", "USD", "EUR", "TND"]))}</div>` + input("period", "Month", `required type="month" value="${esc(block._data.dates.period)}"`),
        "Save target",
        data => post("/api/admin/v2/finance/targets", { amount: Number(data.amount), currency: data.currency, period: data.period }, "PUT"),
        event.currentTarget));
    };
    await load(prefetched);
  }

  if (window.AuraControl?.overview) {
    const originalOverview = window.AuraControl.overview;
    window.AuraControl.overview = async context => {
      // Fetch in parallel with the legacy overview, then insert in the same task
      // the legacy content is rendered in, so nothing shifts under the pointer.
      const prefetch = commandCenterRequest();
      prefetch.catch(() => {});
      await originalOverview(context);
      // Not awaited: the overview must resolve at once so later navigation is
      // never re-rendered by panel wrappers waiting on this request. When the
      // prefetch has already settled, the block renders in microtasks before
      // the next paint, so the legacy content does not shift.
      mountCommandCenter(context.root, prefetch).catch(() => {});
    };
  }

  /* ---------------- tables → cards ---------------- */
  function labelTables(scope) {
    scope.querySelectorAll("table.data-table, table.cc-table").forEach(table => {
      const labels = [...table.querySelectorAll("thead th")].map(th => th.textContent.trim());
      table.querySelectorAll("tbody tr").forEach(row => {
        [...row.children].forEach((cell, index) => { if (!cell.hasAttribute("data-label")) cell.setAttribute("data-label", labels[index] || ""); });
      });
      table.classList.add("ad-cards");
    });
  }

  /* ---------------- lifecycle ---------------- */
  function onDashboardVisibility() {
    const view = $("dashboardView");
    if (view && !view.classList.contains("hidden")) buildChrome();
    else removeChrome();
  }

  const content = $("content");
  if (content) {
    let pending = false;
    new MutationObserver(() => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; labelTables(content); syncNav(); });
    }).observe(content, { childList: true, subtree: true });
  }
  const dashboard = $("dashboardView");
  if (dashboard) new MutationObserver(onDashboardVisibility).observe(dashboard, { attributes: true, attributeFilter: ["class"] });
  onDashboardVisibility();
  window.addEventListener("hashchange", () => setTimeout(syncNav, 0));
  MOBILE.addEventListener?.("change", () => { closeSheet(); syncNav(); });

  // Keyboard shortcut for universal search: "/" or Ctrl/⌘+K.
  document.addEventListener("keydown", event => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
    if ((event.key === "/" && !typing) || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k")) {
      const search = $("cc-global-search");
      if (search && search.offsetParent !== null) { event.preventDefault(); search.focus(); }
    }
  });

  // Connection status.
  const setNet = () => { const net = $("ad-net"); if (net) net.hidden = navigator.onLine !== false; };
  window.addEventListener("online", setNet);
  window.addEventListener("offline", setNet);

  // Logout purges any cached shell files.
  document.addEventListener("click", event => {
    if (event.target.closest("#logoutBtn")) navigator.serviceWorker?.controller?.postMessage({ type: "PURGE" });
  }, true);

  // Service worker with a user-approved update.
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", async () => {
      try {
        const registration = await navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" });
        let updateAccepted = false;
        const offer = worker => toast("A new version of Admin is ready.", "Reload", () => { updateAccepted = true; worker.postMessage({ type: "SKIP_WAITING" }); });
        if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) offer(worker); });
        });
        let reloaded = false;
        // Reload only when the user accepted an update. The first install also
        // fires controllerchange (clients.claim) and must never reload the page.
        navigator.serviceWorker.addEventListener("controllerchange", () => { if (updateAccepted && !reloaded) { reloaded = true; location.reload(); } });
      } catch { /* PWA support is optional */ }
    });
  }

  window.AuraMobileShell = { go, openSheet, closeSheet, labelTables, mountCommandCenter };
})();
