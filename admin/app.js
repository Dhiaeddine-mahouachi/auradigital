/* AuraDigital Admin 3 — application shell and native screens.
 *
 * Loaded after admin.js and the legacy panels. It owns the layout (sidebar,
 * topbar, mobile navigation, theme, command palette) and renders three native
 * screens: Home, Inbox and Activity. Every other screen is a legacy panel that
 * keeps working unchanged inside the new shell (restyled by aura-ui.css).
 *
 * Data rules: everything shown comes from the existing /api/admin endpoints.
 * Nothing is estimated; when a figure is not recorded the UI says so.
 */
(() => {
  "use strict";
  if (window.AuraAdmin) return;

  /* ------------------------------------------------------------------ utils */
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const call = (path, options) => (typeof api === "function" ? api(path, options) : Promise.reject(new Error("Not ready")));
  const post = (path, body, method = "POST") => call(path, { method, body: JSON.stringify(body) });
  const user = () => (typeof state === "object" && state?.user) || null;
  const role = () => user()?.role || "viewer";
  const writable = () => typeof canWrite === "function" ? canWrite() : role() !== "viewer";
  const allowed = view => typeof visibleNav === "function" && visibleNav().some(([id]) => id === view);
  const currentView = () => (typeof state === "object" && state?.view) || "overview";
  const MOBILE = window.matchMedia("(max-width: 820px)");
  const todayISO = () => new Date().toISOString().slice(0, 10);
  const pref = {
    get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } },
  };

  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
    activity: '<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    kanban: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 7v7"/><path d="M12 7v4"/><path d="M16 7v9"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    nfc: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M7 15c2-2 2-4 0-6"/><path d="M10.5 16.5c3-3 3-6 0-9"/>',
    menu: '<path d="M4 4h16v16H4z"/><path d="M8 8h8"/><path d="M8 12h8"/><path d="M8 16h5"/>',
    key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3"/><path d="m16 7 3 3"/><path d="m18 5 2 2"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z"/>',
    sparkle: '<path d="M12 3l1.9 5.6L19.5 10.5l-5.6 1.9L12 18l-1.9-5.6L4.5 10.5l5.6-1.9z"/><path d="M19 17v4"/><path d="M17 19h4"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>',
    bag: '<path d="M6 7h12l1 14H5z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
    wallet: '<path d="M20 7H5a2 2 0 0 1 0-4h13v4"/><path d="M3 5v14a2 2 0 0 0 2 2h15V7"/><circle cx="16.5" cy="14" r="1.2"/>',
    receipt: '<path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z"/><path d="M9 8h6"/><path d="M9 12h6"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    minus: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
    bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4"/><circle cx="9" cy="14" r="1.2"/><circle cx="15" cy="14" r="1.2"/>',
    tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    usercog: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a5 5 0 0 1 5-5h4"/><circle cx="18" cy="17" r="2.5"/><path d="M18 13v1.5M18 19.5V21M14 17h1.5M20.5 17H22"/>',
    note: '<path d="M4 4h12l4 4v12H4z"/><path d="M16 4v4h4"/><path d="M8 12h8"/><path d="M8 16h6"/>',
    log: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 7h8"/><path d="M8 11h8"/><path d="M8 15h5"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    chevron: '<path d="m6 9 6 6 6-6"/>',
    sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    chat: '<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.5 8.5 0 1 1 21 11.5z"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    trend: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
    more: '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  };
  const icon = name => `<span class="ax-ico" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONS[name] || ICONS.grid}</svg></span>`;
  const hydrateIcons = (scope = document) => scope.querySelectorAll("[data-icon]").forEach(el => { if (!el.firstChild) el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[el.dataset.icon] || ""}</svg>`; });

  const CURRENCY_LOCALE = { TRY: "tr-TR", USD: "en-US", EUR: "de-DE", TND: "fr-TN" };
  function fmt(amount, currency = "TRY") {
    if (amount === null || amount === undefined || !Number.isFinite(Number(amount))) return "—";
    try { return new Intl.NumberFormat(CURRENCY_LOCALE[currency] || "en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(Number(amount)); }
    catch { return `${Math.round(Number(amount))} ${currency}`; }
  }
  function fmtCurrencies(map) {
    if (map === null || map === undefined) return null;
    const entries = Object.entries(map);
    return entries.length ? entries.map(([currency, amount]) => fmt(amount, currency)).join(" · ") : fmt(0, "TRY");
  }
  const initials = text => String(text || "?").trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join("").toUpperCase() || "?";
  function toDate(value) {
    if (!value) return null;
    const text = String(value);
    const date = new Date(/T|Z|[+-]\d\d:?\d\d$/.test(text) ? text : text.replace(" ", "T") + "Z");
    return Number.isFinite(date.getTime()) ? date : null;
  }
  function ago(value) {
    const date = toDate(value);
    if (!date) return "—";
    const seconds = (Date.now() - date.getTime()) / 1000;
    if (seconds < 60) return "just now";
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
    if (seconds < 172800) return "yesterday";
    if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
    return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
  }
  const fullDate = value => { const d = toDate(value); return d ? d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "—"; };
  const dayKey = value => { const d = toDate(value); return d ? d.toDateString() : ""; };
  function dayLabel(value) {
    const d = toDate(value); if (!d) return "Earlier";
    const today = new Date(); const y = new Date(); y.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return "Today";
    if (d.toDateString() === y.toDateString()) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  }
  const humanize = key => String(key).replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^\w/, c => c.toUpperCase());

  // The CRM panel (loaded later) exposes a server-side "search everything" and
  // opens a customer profile through a private function. Capture both so the
  // command palette can use them; the old top-bar search box is hidden by CSS.
  let openClientProfile = null;
  {
    let crmApi = window.AuraCRM;
    try {
      Object.defineProperty(window, "AuraCRM", {
        configurable: true,
        get: () => crmApi,
        set(value) {
          if (value && typeof value.mountSearch === "function") {
            const mount = value.mountSearch;
            value.mountSearch = fn => { openClientProfile = fn; return mount(fn); };
          }
          crmApi = value;
        },
      });
    } catch { /* non-configurable: palette falls back to the customer list */ }
  }

  /* ------------------------------------------------------------------ theme */
  const THEME_KEY = "aura-admin-theme";
  const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
  function applyTheme() {
    const saved = pref.get(THEME_KEY, "system");
    const dark = saved === "dark" || (saved === "system" && systemDark.matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    document.documentElement.dataset.themePref = saved;
    const button = $("ax-theme");
    if (button) {
      button.innerHTML = icon(dark ? "sun" : "moon");
      button.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
      button.title = dark ? "Light theme" : "Dark theme";
    }
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#080f0c" : "#f4f6f1");
  }
  function toggleTheme() {
    const dark = document.documentElement.dataset.theme === "dark";
    pref.set(THEME_KEY, dark ? "light" : "dark");
    applyTheme();
  }
  systemDark.addEventListener?.("change", () => { if (pref.get(THEME_KEY, "system") === "system") applyTheme(); });

  /* ------------------------------------------------------------- navigation */
  const GROUPS = [
    { id: "workspace", label: "Workspace", items: [["overview", "Home", "home"], ["inbox", "Inbox", "inbox"], ["activity", "Activity", "activity"]] },
    { id: "sales", label: "Sales", items: [["clients", "Customers", "users"], ["operations", "Operations", "kanban"]] },
    { id: "products", label: "Products", items: [["requests", "All products", "grid"], ["nfc", "NFC cards", "nfc"], ["auramenu", "AuraMenu", "menu"], ["menumail", "AuraMenu emails", "mail"], ["menuaccess", "Menu access", "key"], ["quicksite", "Websites", "globe"], ["aurapops", "AuraPops", "sparkle"], ["orders", "Orders", "box"], ["shop", "Shop", "bag"]] },
    { id: "finance", label: "Finance", items: [["finance", "Overview", "wallet"], ["invoices", "Invoices", "receipt"], ["subscriptions", "Subscriptions", "repeat"], ["expenses", "Expenses", "minus"], ["analytics", "Analytics", "chart"]] },
    { id: "company", label: "Company", items: [["ai", "Auri AI", "bot"], ["catalog", "Services & pricing", "tag"], ["global-pricing", "Global pricing", "tag"], ["team", "Team & access", "shield"], ["staff", "Employees", "usercog"], ["workspace", "Notes", "note"], ["audit", "Security log", "log"], ["settingsgroup", "Settings", "settings"]] },
  ];
  const ITEM_INDEX = new Map(GROUPS.flatMap(group => group.items.map(([id, label, ico]) => [id, { id, label, icon: ico, group }])));
  const HIDDEN_IN_SIDEBAR = new Set(["global-pricing"]);
  const NATIVE_TITLES = {
    overview: ["Home", "Your business today"],
    inbox: ["Inbox", "Every customer request across your products"],
    activity: ["Activity", "Everything happening across AuraDigital"],
  };

  if (Array.isArray(window.NAV ?? (typeof NAV !== "undefined" ? NAV : null))) {
    const list = typeof NAV !== "undefined" ? NAV : window.NAV;
    for (const [id, label] of [["inbox", "Inbox"], ["activity", "Activity"]]) if (!list.some(([key]) => key === id)) list.push([id, label]);
  }

  const closedGroups = new Set(String(pref.get("aura-admin-nav-closed", "")).split(",").filter(Boolean));
  let inboxCount = 0;

  function navItem([id, label, ico]) {
    const active = currentView() === id || (id === "requests" && currentView() === "requests");
    const count = id === "inbox" && inboxCount ? `<span class="ax-count is-hot">${inboxCount > 99 ? "99+" : inboxCount}</span>` : "";
    return `<button type="button" class="nav-item${active ? " active" : ""}" data-view="${id}" title="${esc(label)}" ${active ? 'aria-current="page"' : ""}>${icon(ico)}<span class="ax-nav-text">${esc(label)}</span>${count}</button>`;
  }

  function renderSidebar() {
    const nav = $("sideNav");
    if (!nav) return;
    nav.innerHTML = GROUPS.map(group => {
      const items = group.items.filter(([id]) => allowed(id) && !HIDDEN_IN_SIDEBAR.has(id));
      if (!items.length) return "";
      const hasActive = items.some(([id]) => id === currentView());
      const closed = closedGroups.has(group.id) && !hasActive;
      return `<div class="ax-nav-group${closed ? " is-closed" : ""}" data-group="${group.id}"><button type="button" class="ax-nav-label" aria-expanded="${!closed}">${esc(group.label)}${icon("chevron")}</button><div class="ax-nav-items">${items.map(navItem).join("")}</div></div>`;
    }).join("");
    nav.querySelectorAll(".nav-item[data-view]").forEach(button => button.addEventListener("click", () => go(button.dataset.view)));
    nav.querySelectorAll(".ax-nav-label").forEach(button => button.addEventListener("click", () => {
      const group = button.closest(".ax-nav-group");
      group.classList.toggle("is-closed");
      const id = group.dataset.group;
      if (group.classList.contains("is-closed")) closedGroups.add(id); else closedGroups.delete(id);
      button.setAttribute("aria-expanded", String(!group.classList.contains("is-closed")));
      pref.set("aura-admin-nav-closed", [...closedGroups].join(","));
    }));
  }

  function renderCrumbs() {
    const crumbs = $("ax-crumbs");
    if (!crumbs) return;
    const entry = ITEM_INDEX.get(currentView());
    crumbs.innerHTML = entry ? `<span>${esc(entry.group.label)}</span><span aria-hidden="true">/</span><span>${esc(entry.label)}</span>` : "";
    if (entry && !NATIVE_TITLES[currentView()] && ["clients", "requests"].includes(currentView())) $("pageTitle").textContent = entry.label;
  }

  function renderUserChip() {
    const chip = $("currentUser");
    const u = user();
    if (!chip || !u) return;
    const name = u.displayName || u.username || "";
    chip.innerHTML = `<span class="ax-avatar sm">${esc(initials(name))}</span><div><strong>${esc(name)}</strong><span>${esc(u.role || "")}</span></div>`;
  }

  function syncChrome() {
    document.querySelectorAll("#ad-bottom-nav button[data-tab]").forEach(button => {
      const tab = button.dataset.tab;
      const view = currentView();
      const match = tab === "home" ? view === "overview" : tab === "inbox" ? view === "inbox" : tab === "customers" ? (view === "clients" || view === "crm") : false;
      if (match) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
    });
    $("dashboardView")?.classList.toggle("ax-native", Boolean(NATIVE_TITLES[currentView()]));
    updateBadges();
  }

  // Replace the legacy sidebar renderer. admin.js calls buildNav() by name on every navigation.
  window.buildNav = function buildNavV3() {
    renderSidebar();
    renderCrumbs();
    renderUserChip();
    const select = $("mobileNav");
    if (select && typeof visibleNav === "function") select.innerHTML = visibleNav().map(([id, label]) => `<option value="${esc(id)}">${esc(label)}</option>`).join("");
    syncChrome();
  };

  const positions = {};
  async function go(view) {
    positions[currentView()] = window.scrollY;
    closeAll();
    if (typeof openView === "function") await openView(view);
    requestAnimationFrame(() => window.scrollTo(0, positions[view] || 0));
    syncChrome();
  }

  /* ------------------------------------------------------- native routing */
  const NATIVE = {};
  const previousOpenView = typeof openView === "function" ? openView : null;
  // eslint-disable-next-line no-global-assign
  openView = async function openViewV3(view) {
    if (NATIVE[view] && allowed(view)) {
      state.view = view;
      const hash = view === "overview" ? "" : view;
      if (location.hash.slice(1) !== hash) history.replaceState(null, "", hash ? `#${hash}` : location.pathname + location.search);
      window.buildNav();
      $("pageTitle").textContent = NATIVE_TITLES[view][0];
      $("pageSubtitle").textContent = NATIVE_TITLES[view][1];
      const root = $("content");
      root.innerHTML = "";
      try { await NATIVE[view](root); }
      catch (error) {
        if (error?.status === 401 && typeof checkSession === "function") return checkSession();
        root.innerHTML = `<div class="ax-error" role="alert"><span>${esc(error?.message || "Something went wrong.")}</span><button type="button" class="ax-btn ax-btn-sm" data-retry>Retry</button></div>`;
        root.querySelector("[data-retry]").addEventListener("click", () => openView(view));
      }
      return;
    }
    const result = previousOpenView ? await previousOpenView(view) : undefined;
    renderCrumbs();
    syncChrome();
    return result;
  };
  // Legacy overview renderer is replaced by the native Home screen.
  window.renderOverview = async () => NATIVE.overview($("content"));

  /* ------------------------------------------------------------- data layer */
  const cache = new Map();
  function cached(key, loader, ttl = 30_000) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.promise;
    const promise = loader().catch(error => { cache.delete(key); throw error; });
    cache.set(key, { at: Date.now(), promise });
    return promise;
  }
  const invalidate = (...keys) => keys.forEach(key => cache.delete(key));

  const PRODUCT = {
    nfc: { label: "NFC cards", short: "NFC", view: "nfc", icon: "nfc", endpoint: "/api/admin/nfc", field: "requests", patch: id => `/api/admin/nfc/${encodeURIComponent(id)}`, notes: true },
    menu: { label: "AuraMenu", short: "AuraMenu", view: "auramenu", icon: "menu", endpoint: "/api/admin/auramenu", field: "requests", patch: id => `/api/admin/auramenu/${encodeURIComponent(id)}`, notes: true },
    website: { label: "Website", short: "Website", view: "quicksite", icon: "globe", endpoint: "/api/admin/quicksite", field: "projects", patch: id => `/api/admin/quicksite/${encodeURIComponent(id)}` },
    pop: { label: "AuraPops", short: "AuraPops", view: "aurapops", icon: "sparkle", endpoint: "/api/admin/aurapops/pops", field: "items", patch: id => `/api/admin/aurapops/pops/${encodeURIComponent(id)}` },
    order: { label: "Order", short: "Order", view: "orders", icon: "box", endpoint: "/api/admin/orders", field: "items", patch: null },
  };

  function normalize(item, type) {
    const createdAt = item.createdAt || item.created_at || item.submittedAt || item.updatedAt || item.updated_at || "";
    const business = item.businessName || item.company || item.shipping?.business || item.title || item.contactName || item.name || `Order #${item.id ?? ""}`;
    const detail = type === "nfc" ? [item.cardType === "reviews" ? "Review card" : item.cardType === "menu" ? "Menu card" : item.cardType ? `${humanize(item.cardType)} card` : "NFC card", item.quantity ? `${item.quantity} pcs` : ""].filter(Boolean).join(" · ")
      : type === "menu" ? [item.templateId, item.slug ? `/${item.slug}` : ""].filter(Boolean).join(" · ")
      : type === "website" ? [item.templateId, item.slug ? `/${item.slug}` : ""].filter(Boolean).join(" · ")
      : type === "pop" ? (item.subtitle || item.slug || "Digital profile")
      : [item.type, item.quantity ? `Qty ${item.quantity}` : "", item.amount ? fmt(item.amount) : ""].filter(Boolean).join(" · ");
    const status = String(item.status || "new").toLowerCase();
    const payment = String(item.paymentStatus || item.payment_status || "").toLowerCase();
    return {
      key: `${type}:${item.id}`, id: String(item.id ?? ""), type, business: String(business), detail: String(detail || PRODUCT[type].label),
      status, payment, createdAt, time: toDate(createdAt)?.getTime() || 0,
      contact: String(item.contactName || item.name || ""), phone: String(item.contactPhone || item.phone || item.shipping?.phone || ""),
      email: String(item.email || item.contactEmail || item.shipping?.email || ""), raw: item,
    };
  }
  const isOpen = row => row.type === "order" ? !["completed", "cancelled", "delivered"].includes(row.status) : row.status === "pending";
  const needsAction = row => row.type === "order" ? ["new", "pending"].includes(row.status) : row.status === "pending";
  const paidWaiting = row => needsAction(row) && row.type !== "order" && row.payment === "paid";

  function loadRequests(force = false) {
    if (force) invalidate("requests");
    return cached("requests", async () => {
      const types = Object.keys(PRODUCT);
      const results = await Promise.allSettled(types.map(type => call(PRODUCT[type].endpoint)));
      const rows = []; const failed = [];
      results.forEach((result, index) => {
        const type = types[index];
        const list = result.status === "fulfilled" ? result.value?.[PRODUCT[type].field] : null;
        if (!Array.isArray(list)) { failed.push(PRODUCT[type].label); return; }
        list.forEach(item => rows.push(normalize(item, type)));
      });
      rows.sort((a, b) => b.time - a.time);
      inboxCount = rows.filter(needsAction).length;
      return { rows, failed };
    });
  }
  const loadCapabilities = () => cached("me", () => call("/api/admin/v2/me").then(data => data.capabilities || []).catch(() => []), 300_000);
  const has = (caps, cap) => Array.isArray(caps) && caps.includes(cap);
  const loadCommand = () => cached("command", () => call("/api/admin/v2/command-center"));
  const loadClients = () => cached("clients", () => call("/api/admin/clients").then(data => data.items || []), 60_000);
  const loadPayments = () => cached("payments", () => call("/api/admin/v2/finance/payments?limit=100").then(data => data.items || []), 60_000);
  const loadAudit = () => cached("audit", () => call("/api/admin/audit-logs").then(data => data.items || []), 60_000);
  const loadOps = () => cached("ops", () => call("/api/admin/ops/snapshot"), 60_000);
  const loadRegistry = () => cached("registry", () => call("/api/admin/v2/registry").then(data => data.products || []), 600_000);

  /* --------------------------------------------------------- activity feed */
  async function loadActivity() {
    const caps = await loadCapabilities();
    const [requests, clients, payments, audit, ops] = await Promise.all([
      loadRequests().catch(() => ({ rows: [] })),
      loadClients().catch(() => []),
      has(caps, "finance.view") ? loadPayments().catch(() => []) : Promise.resolve([]),
      role() === "owner" ? loadAudit().catch(() => []) : Promise.resolve([]),
      allowed("operations") ? loadOps().catch(() => null) : Promise.resolve(null),
    ]);
    const items = [];
    for (const row of requests.rows) items.push({ kind: "request", at: row.createdAt, icon: PRODUCT[row.type].icon, html: `New <b>${esc(PRODUCT[row.type].label)}</b> request from <b>${esc(row.business)}</b>${row.detail ? ` · ${esc(row.detail)}` : ""}`, open: () => openRequest(row) });
    for (const c of clients) if (c.created_at) items.push({ kind: "customer", at: c.created_at, icon: "users", html: `${c.status === "lead" ? "New lead" : "New customer"} <b>${esc(c.company || c.name)}</b>${c.service ? ` · ${esc(c.service)}` : ""}`, view: "clients" });
    for (const p of payments) items.push({ kind: "payment", at: p.createdAt || p.receivedAt, icon: "wallet", html: `${p.voidedAt ? "Voided payment" : "Payment received"} <b>${esc(fmt(p.amount, p.currency))}</b>${p.client ? ` from <b>${esc(p.client)}</b>` : ""}${p.reference ? ` · ${esc(p.reference)}` : ""}`, view: "finance" });
    for (const a of audit) items.push({ kind: "security", at: a.createdAt, icon: "shield", html: `<b>@${esc(a.username)}</b> ${esc(String(a.action).replace(/_/g, " "))} ${esc(String(a.resource || "").replace(/_/g, " "))}${a.targetId && a.targetId !== "collection" ? ` <span>#${esc(String(a.targetId).slice(0, 8))}</span>` : ""}`, view: "audit" });
    for (const e of ops?.activity || []) items.push({ kind: "ops", at: e.created_at, icon: "kanban", html: `<b>${esc(e.actor || "Team")}</b> ${esc(String(e.action || "").replace(/_/g, " "))} ${esc(String(e.resource || "").replace(/_/g, " "))}`, view: "operations" });
    return items.filter(item => toDate(item.at)).sort((a, b) => toDate(b.at) - toDate(a.at));
  }
  const FEED_KIND = { request: "Requests", customer: "Customers", payment: "Payments", security: "Team & security", ops: "Operations" };

  function feedHtml(items, { grouped = false } = {}) {
    if (!items.length) return `<div class="ax-empty">${icon("activity")}<strong>No activity yet</strong><span>New requests, customers, payments and team actions will appear here.</span></div>`;
    let lastDay = "";
    return `<div class="ax-feed">${items.map((item, index) => {
      const day = dayKey(item.at);
      const header = grouped && day !== lastDay ? `<div class="ax-feed-day">${esc(dayLabel(item.at))}</div>` : "";
      lastDay = day;
      return `${header}<div class="ax-feed-item"><span class="ax-feed-dot ${item.kind}">${icon(item.icon)}</span><button type="button" class="ax-feed-text ax-link" style="text-align:start;color:inherit;font-weight:400;white-space:normal" data-feed="${index}">${item.html}</button><span class="ax-time" title="${esc(fullDate(item.at))}">${esc(ago(item.at))}</span></div>`;
    }).join("")}</div>`;
  }
  function bindFeed(root, items) {
    root.querySelectorAll("[data-feed]").forEach(button => button.addEventListener("click", () => {
      const item = items[Number(button.dataset.feed)];
      if (item?.open) item.open(); else if (item?.view && allowed(item.view)) go(item.view);
    }));
  }

  /* -------------------------------------------------------- request rows */
  function statusBadge(row) {
    if (row.type === "order") {
      const tone = ["completed", "delivered"].includes(row.status) ? "ok" : row.status === "cancelled" ? "danger" : ["in-progress", "processing"].includes(row.status) ? "info" : "warn";
      return `<span class="ax-badge ${tone}">${esc(humanize(row.status))}</span>`;
    }
    if (row.status === "approved") return `<span class="ax-badge ok">${row.type === "pop" && row.payment === "paid" ? "Live" : "Approved"}</span>`;
    if (row.status === "rejected") return '<span class="ax-badge danger">Rejected</span>';
    return `<span class="ax-badge warn">${esc(humanize(row.status))}</span>`;
  }
  function paymentBadge(row) {
    if (row.type === "order" || !row.payment) return "";
    return row.payment === "paid" ? '<span class="ax-badge ok nodot">Paid</span>' : '<span class="ax-badge nodot">Unpaid</span>';
  }
  function inlineActions(row) {
    if (!writable() || !PRODUCT[row.type].patch || !needsAction(row)) return "";
    if (row.type === "pop") return `<button type="button" class="ax-btn ax-btn-sm ax-btn-accent" data-act="activate">${icon("check")}Activate</button>`;
    const pay = row.payment !== "paid" ? `<button type="button" class="ax-btn ax-btn-sm" data-act="paid">Mark paid</button>` : "";
    return `${pay}<button type="button" class="ax-btn ax-btn-sm ax-btn-accent" data-act="approve">${icon("check")}Approve</button>`;
  }
  function requestRow(row, { compact = false } = {}) {
    return `<div class="ax-row ax-inbox-row is-clickable" role="button" tabindex="0" data-key="${esc(row.key)}" aria-label="${esc(`${PRODUCT[row.type].label} request from ${row.business}`)}">
      <span class="ax-prod ${row.type}">${icon(PRODUCT[row.type].icon)}</span>
      <div class="ax-row-main">
        <div class="ax-row-title"><span>${esc(row.business)}</span></div>
        <div class="ax-row-meta"><span>${esc(PRODUCT[row.type].short)}</span><span>${esc(row.detail)}</span>${compact ? "" : `<span class="ax-time">${esc(ago(row.createdAt))}</span>`}</div>
      </div>
      <div class="ax-row-side">${paymentBadge(row)}${statusBadge(row)}<div class="ax-row-actions">${inlineActions(row)}</div></div>
    </div>`;
  }
  function bindRows(root, rows, after) {
    const byKey = new Map(rows.map(row => [row.key, row]));
    root.querySelectorAll(".ax-inbox-row[data-key]").forEach(el => {
      const row = byKey.get(el.dataset.key);
      if (!row) return;
      el.addEventListener("click", event => {
        const action = event.target.closest("[data-act]");
        if (action) { event.stopPropagation(); runRequestAction(row, action.dataset.act, action).then(after); return; }
        openRequest(row, after);
      });
      el.addEventListener("keydown", event => { if ((event.key === "Enter" || event.key === " ") && event.target === el) { event.preventDefault(); openRequest(row, after); } });
    });
  }

  async function runRequestAction(row, action, button) {
    const product = PRODUCT[row.type];
    if (!product.patch) return;
    let patch;
    if (action === "paid") patch = { paymentStatus: "paid" };
    else if (action === "unpaid") patch = { paymentStatus: "unpaid", ...(row.type === "pop" && row.status === "approved" ? { status: "pending" } : {}) };
    else if (action === "approve") patch = { status: "approved" };
    else if (action === "activate") patch = { status: "approved", paymentStatus: "paid" };
    else if (action === "reject") {
      const ok = await confirmDialog(`Reject ${row.business}'s ${product.label} request?`, "The customer request is kept but marked rejected. You can review it again from the product screen.", "Reject request", true);
      if (!ok) return;
      patch = { status: "rejected" };
    } else return;
    if (button) button.disabled = true;
    try {
      await post(product.patch(row.id), patch, "PATCH");
      toast(action === "paid" ? "Marked as paid." : action === "unpaid" ? "Marked as unpaid." : action === "reject" ? "Request rejected." : "Request approved.");
      invalidate("requests", "command");
      updateBadges(true);
    } catch (error) {
      toast(error.message || "Could not update the request.", { error: true });
      if (button) button.disabled = false;
      throw error;
    }
  }

  /* ---------------------------------------------------------- request drawer */
  const HIDE_FIELD = /token|secret|password|hash|session|access_?key/i;
  function fieldValue(value) {
    if (value === null || value === undefined || value === "") return null;
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (Array.isArray(value)) return value.length ? `${value.length} item${value.length === 1 ? "" : "s"}` : null;
    if (typeof value === "object") return Object.entries(value).filter(([k, v]) => !HIDE_FIELD.test(k) && (typeof v !== "object" || v === null)).map(([k, v]) => `${humanize(k)}: ${v ?? "—"}`).join("\n") || null;
    return String(value);
  }

  let drawerCleanup = null;
  function openRequest(row, after) {
    closeAll();
    const product = PRODUCT[row.type];
    const raw = row.raw || {};
    const summary = [
      ["Customer", row.contact || row.business], ["Phone", row.phone], ["Email", row.email],
      ["Product", product.label], ["Details", row.detail], ["Submitted", fullDate(row.createdAt)],
      ["Payment", row.type === "order" ? null : (row.payment === "paid" ? "Paid" : "Unpaid")], ["Payment reference", raw.paymentReference || raw.payment_reference],
      ["Address", raw.address || raw.shipping?.address], ["Request ID", row.id],
    ].filter(([, v]) => v);
    const skip = new Set(["id", "businessName", "contactName", "contactPhone", "email", "status", "paymentStatus", "createdAt", "updatedAt", "paymentReference", "address", "ownerNote", "created_at", "updated_at"]);
    const extra = Object.entries(raw).filter(([k, v]) => !skip.has(k) && !HIDE_FIELD.test(k) && fieldValue(v) !== null).slice(0, 40);
    const digits = row.phone.replace(/[^\d+]/g, "");
    const wa = digits.replace(/^\+/, "").replace(/^0/, "90");
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email) ? row.email : "";
    const canAct = writable() && product.patch;
    const actions = [];
    if (canAct && row.type !== "pop" && row.status !== "rejected") actions.push(row.payment === "paid" ? ["unpaid", "Mark unpaid", ""] : ["paid", "Mark paid", ""]);
    if (canAct && row.type === "pop" && !(row.status === "approved" && row.payment === "paid")) actions.push(["activate", "Activate", "ax-btn-accent"]);
    if (canAct && row.type === "pop" && row.status === "approved" && row.payment === "paid") actions.push(["unpaid", "Deactivate", ""]);
    if (canAct && row.type !== "pop" && row.status === "pending") actions.push(["approve", "Approve", "ax-btn-accent"]);
    if (canAct && row.type !== "pop" && row.status === "pending") actions.push(["reject", "Reject", "ax-btn-danger"]);

    const overlay = document.createElement("div");
    overlay.className = "ax-overlay";
    const drawer = document.createElement("aside");
    drawer.className = "ax-drawer";
    drawer.setAttribute("role", "dialog");
    drawer.setAttribute("aria-modal", "true");
    drawer.setAttribute("aria-labelledby", "ax-drawer-title");
    drawer.innerHTML = `<div class="ax-drawer-head"><span class="ax-prod ${row.type}">${icon(product.icon)}</span><div style="flex:1;min-width:0"><h2 id="ax-drawer-title">${esc(row.business)}</h2><p>${esc(product.label)} · ${esc(ago(row.createdAt))}</p><div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">${statusBadge(row)}${paymentBadge(row)}</div></div><button type="button" class="ax-icon-btn" data-close aria-label="Close">${icon("x")}</button></div>
      <div class="ax-drawer-body">
        ${digits || email ? `<div class="ax-contact-links">${digits ? `<a class="ax-btn ax-btn-sm" href="tel:${esc(digits)}">${icon("phone")}Call</a><a class="ax-btn ax-btn-sm" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener noreferrer">${icon("chat")}WhatsApp</a>` : ""}${email ? `<a class="ax-btn ax-btn-sm" href="mailto:${esc(email)}">${icon("mail")}Email</a>` : ""}</div>` : ""}
        <section><h3 class="ax-section-title">Summary</h3><dl class="ax-dl">${summary.map(([k, v]) => `<div${String(v).length > 34 ? ' class="wide"' : ""}><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl></section>
        ${extra.length ? `<section><h3 class="ax-section-title">Request details</h3><dl class="ax-dl">${extra.map(([k, v]) => { const text = fieldValue(v); return `<div${text.length > 34 ? ' class="wide"' : ""}><dt>${esc(humanize(k))}</dt><dd>${esc(text)}</dd></div>`; }).join("")}</dl></section>` : ""}
        ${product.notes && canAct ? `<section class="ax-form"><label>Owner note<textarea data-note maxlength="500" rows="3">${esc(raw.ownerNote || "")}</textarea></label><div><button type="button" class="ax-btn ax-btn-sm" data-save-note>Save note</button></div></section>` : ""}
      </div>
      <div class="ax-drawer-foot">${actions.map(([act, label, cls]) => `<button type="button" class="ax-btn ${cls}" data-act="${act}">${esc(label)}</button>`).join("")}${allowed(product.view) ? `<button type="button" class="ax-btn ax-btn-ghost" data-open-full>${icon("external")}Open in ${esc(product.short)}</button>` : ""}</div>`;
    document.body.append(overlay, drawer);
    document.body.style.overflow = "hidden";
    const opener = document.activeElement;
    const close = () => { overlay.remove(); drawer.remove(); document.body.style.overflow = ""; document.removeEventListener("keydown", onKey); drawerCleanup = null; if (opener && document.body.contains(opener)) opener.focus({ preventScroll: true }); };
    const onKey = event => { if (event.key === "Escape") close(); else if (event.key === "Tab") trapFocus(event, drawer); };
    drawerCleanup = close;
    document.addEventListener("keydown", onKey);
    overlay.addEventListener("click", close);
    drawer.querySelector("[data-close]").addEventListener("click", close);
    drawer.querySelector("[data-open-full]")?.addEventListener("click", () => { close(); go(product.view); });
    drawer.querySelector("[data-save-note]")?.addEventListener("click", async event => {
      const button = event.currentTarget; button.disabled = true;
      try { await post(product.patch(row.id), { ownerNote: drawer.querySelector("[data-note]").value }, "PATCH"); toast("Note saved."); invalidate("requests"); }
      catch (error) { toast(error.message, { error: true }); }
      finally { button.disabled = false; }
    });
    drawer.querySelectorAll(".ax-drawer-foot [data-act]").forEach(button => button.addEventListener("click", async () => {
      try { await runRequestAction(row, button.dataset.act, button); close(); after?.(); } catch { /* toast shown */ }
    }));
    drawer.querySelector("[data-close]").focus();
  }

  function trapFocus(event, container) {
    const focusable = [...container.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }

  /* ------------------------------------------------------------- HOME */
  function kpi({ label, value, sub, view, ico, cls = "", progress = null, title = "" }) {
    const empty = value === null || value === undefined;
    return `<button type="button" class="ax-kpi ${cls}" ${view ? `data-go="${esc(view)}"` : ""} ${title ? `title="${esc(title)}"` : ""}><span class="ax-kpi-label">${esc(label)}${icon(ico)}</span><span class="ax-kpi-value${empty ? " is-empty" : ""}">${esc(empty ? "—" : value)}</span>${progress !== null ? `<span class="ax-progress" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}"><i style="width:${progress}%"></i></span>` : ""}<span class="ax-kpi-sub">${esc(sub || "")}</span></button>`;
  }
  const skeletonCard = (lines = 4) => `<div class="ax-card"><div class="ax-card-head"><span class="ax-skel" style="width:120px;height:14px"></span></div><div class="ax-card-body" style="display:grid;gap:12px">${Array.from({ length: lines }, () => '<span class="ax-skel" style="height:34px"></span>').join("")}</div></div>`;

  function monthlyBars(payments) {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1); return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: d.toLocaleDateString(undefined, { month: "short" }), total: 0 }; });
    const byKey = new Map(months.map(m => [m.key, m]));
    let otherCurrency = false;
    for (const p of payments) {
      if (p.voidedAt) continue;
      if (p.currency !== "TRY") { otherCurrency = true; continue; }
      const m = byKey.get(String(p.receivedAt || "").slice(0, 7));
      if (m) m.total += Number(p.amount) || 0;
    }
    const max = Math.max(...months.map(m => m.total), 0);
    return { months, max, otherCurrency };
  }

  NATIVE.overview = async root => {
    const u = user();
    const hour = new Date().getHours();
    const greet = hour < 5 ? "Good night" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const first = String(u?.displayName || u?.username || "").split(/\s+/)[0];
    root.innerHTML = `<div class="ax-page">
      <div class="ax-hello"><div><h2>${esc(greet)}${first ? `, ${esc(first)}` : ""}</h2><p>${esc(new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }))}</p></div>
        <div class="ax-hello-actions">${writable() ? `<button type="button" class="ax-btn" data-quick="customer">${icon("users")}New customer</button>` : ""}<button type="button" class="ax-btn ax-btn-primary" data-go="inbox">${icon("inbox")}Open inbox</button></div></div>
      <div class="ax-kpis" data-kpis>${Array.from({ length: 5 }, () => '<div class="ax-kpi"><span class="ax-skel" style="height:12px;width:60%"></span><span class="ax-skel" style="height:26px;width:80%"></span><span class="ax-skel" style="height:10px;width:50%"></span></div>').join("")}</div>
      <div class="ax-grid-home">
        <div class="ax-stack"><div data-slot="inbox">${skeletonCard(5)}</div><div data-slot="feed">${skeletonCard(5)}</div></div>
        <div class="ax-stack"><div data-slot="money">${skeletonCard(4)}</div><div data-slot="priorities">${skeletonCard(3)}</div><div data-slot="products">${skeletonCard(3)}</div></div>
      </div></div>`;
    bindGo(root);
    root.querySelectorAll("[data-quick]").forEach(button => button.addEventListener("click", () => runQuickAction(button.dataset.quick, button)));

    const caps = await loadCapabilities();
    const financeOk = has(caps, "finance.view");
    const [reqResult, ccResult, paymentsResult] = await Promise.allSettled([
      loadRequests(), loadCommand(), financeOk ? loadPayments() : Promise.resolve([]),
    ]);
    if (!root.isConnected || currentView() !== "overview") return;
    const requests = reqResult.status === "fulfilled" ? reqResult.value : { rows: [], failed: Object.values(PRODUCT).map(p => p.label) };
    const cc = ccResult.status === "fulfilled" ? ccResult.value : null;
    const payments = paymentsResult.status === "fulfilled" ? paymentsResult.value : [];
    const f = cc?.finance || null;
    const pending = requests.rows.filter(needsAction);
    const waiting = pending.filter(paidWaiting);
    updateBadges();

    // KPIs
    const cards = [];
    if (f) {
      const target = f.target;
      cards.push(kpi({ label: "Collected this month", value: fmtCurrencies(f.collected.month), ico: "trend", view: "finance", cls: "is-hero", progress: target ? Math.min(100, target.progress ?? 0) : null, sub: target ? `${target.progress ?? 0}% of ${fmt(target.amount, target.currency)} target` : `Today ${fmtCurrencies(f.collected.today) || fmt(0)}` }));
    }
    cards.push(kpi({ label: "Needs action", value: String(pending.length), ico: "inbox", view: "inbox", cls: waiting.length ? "is-alert" : "", sub: waiting.length ? `${waiting.length} paid & waiting for approval` : "Requests waiting for review" }));
    if (f) {
      cards.push(kpi({ label: "Outstanding invoices", value: f.outstandingInvoices ? fmt(f.outstandingInvoices.amount) : null, ico: "receipt", view: "invoices", cls: f.overdueInvoices?.count ? "is-alert" : "", sub: f.outstandingInvoices ? `${f.outstandingInvoices.count} open${f.overdueInvoices?.count ? ` · ${f.overdueInvoices.count} overdue` : ""}` : "No invoice records" }));
      cards.push(kpi({ label: "Monthly recurring", value: f.mrr ? fmt(f.mrr.amount) : null, ico: "repeat", view: "subscriptions", sub: f.mrr ? `${f.activeSubscriptions} active · ARR ${fmt(f.arr.amount)}` : "No subscription records" }));
    }
    cards.push(kpi({ label: "New leads this month", value: cc?.sales?.newLeads ?? null, ico: "users", view: "clients", sub: cc?.sales ? `${cc.sales.openLeads ?? "—"} open · ${cc.sales.activeCustomers ?? "—"} active customers` : "CRM not available" }));
    if (!f) cards.push(kpi({ label: "Active customers", value: cc?.sales?.activeCustomers ?? null, ico: "users", view: "clients", sub: "CRM status: active" }));
    root.querySelector("[data-kpis]").innerHTML = cards.join("");
    bindGo(root.querySelector("[data-kpis]"));

    // Inbox preview
    const renderInboxCard = mode => {
      const list = (mode === "action" ? pending : requests.rows).slice(0, 7);
      const slot = root.querySelector('[data-slot="inbox"]');
      slot.innerHTML = `<section class="ax-card"><div class="ax-card-head"><h2>${icon("inbox")}Requests</h2><div class="ax-tabs" role="tablist"><button type="button" role="tab" data-mode="action" aria-selected="${mode === "action"}">Needs action <span class="ax-count${pending.length ? " is-hot" : ""}">${pending.length}</span></button><button type="button" role="tab" data-mode="latest" aria-selected="${mode === "latest"}">Latest</button></div></div>
        ${requests.failed.length ? `<div style="padding:10px 16px 0"><div class="ax-note">Could not load: ${esc(requests.failed.join(", "))}. Your data is unchanged.</div></div>` : ""}
        ${list.length ? `<div class="ax-rows">${list.map(row => requestRow(row)).join("")}</div>` : `<div class="ax-empty">${icon("check")}<strong>${mode === "action" ? "Inbox zero" : "No requests yet"}</strong><span>${mode === "action" ? "Nothing is waiting for you." : "Customer requests from every product will appear here."}</span></div>`}
        <div class="ax-card-foot"><button type="button" class="ax-link" data-go="inbox">View all ${requests.rows.length} requests →</button></div></section>`;
      bindGo(slot);
      slot.querySelectorAll("[data-mode]").forEach(button => button.addEventListener("click", () => renderInboxCard(button.dataset.mode)));
      bindRows(slot, list, () => { if (currentView() === "overview") openView("overview"); });
    };
    renderInboxCard(pending.length ? "action" : "latest");

    // Money
    const moneySlot = root.querySelector('[data-slot="money"]');
    if (f) {
      const { months, max, otherCurrency } = monthlyBars(payments);
      const anyPayments = months.some(m => m.total > 0);
      moneySlot.innerHTML = `<section class="ax-card"><div class="ax-card-head"><h2>${icon("wallet")}Money</h2><span class="ax-sub">Collected · TRY · 6 months</span></div><div class="ax-card-body">
        ${anyPayments ? `<div class="ax-chart" role="img" aria-label="Collected payments per month"><div class="ax-bars">${months.map((m, i) => `<div class="ax-bar${i === months.length - 1 ? " is-current" : ""}"><div class="ax-bar-col" title="${esc(`${m.label}: ${fmt(m.total)}`)}"><i style="height:${max ? Math.max(2, Math.round((m.total / max) * 100)) : 0}%"></i></div><div><b>${m.total ? esc(fmt(m.total).replace(/\s/g, "")) : "–"}</b><small>${esc(m.label)}</small></div></div>`).join("")}</div></div>${otherCurrency ? '<p class="ax-kpi-sub">Payments in USD, EUR or TND are listed in Finance and not mixed into this chart.</p>' : ""}`
          : `<div class="ax-empty" style="padding:18px 8px">${icon("chart")}<strong>No payments registered yet</strong><span>Register payments as they arrive to see monthly revenue here.</span>${has(caps, "finance.write") ? '<button type="button" class="ax-btn ax-btn-sm ax-btn-primary" data-quick="payment">Register payment</button>' : ""}</div>`}
        <div class="ax-money-lines">
          <div class="ax-money-line"><span>This year</span><strong>${esc(fmtCurrencies(f.collected.year) || "—")}</strong></div>
          <div class="ax-money-line"><span>Expenses this month</span><strong>${esc(f.expenses.month === null ? "—" : fmt(f.expenses.month))}</strong></div>
          <div class="ax-money-line"><span>Net cash this month</span><strong style="color:${f.netCashMonth && f.netCashMonth.amount < 0 ? "var(--danger)" : "inherit"}">${esc(f.netCashMonth ? fmt(f.netCashMonth.amount) : "—")}</strong></div>
          <div class="ax-money-line"><span>Overdue invoices</span><strong style="color:${f.overdueInvoices?.count ? "var(--danger)" : "inherit"}">${esc(f.overdueInvoices ? `${f.overdueInvoices.count} · ${fmt(f.overdueInvoices.amount)}` : "—")}</strong></div>
        </div>
        ${has(caps, "finance.targets") ? `<div style="margin-top:12px"><button type="button" class="ax-btn ax-btn-sm" data-target>${icon("target")}${f.target ? "Change monthly target" : "Set monthly target"}</button></div>` : ""}
      </div></section>`;
      moneySlot.querySelector("[data-target]")?.addEventListener("click", event => openTargetForm(f, cc, event.currentTarget));
      moneySlot.querySelectorAll("[data-quick]").forEach(button => button.addEventListener("click", () => runQuickAction(button.dataset.quick, button)));
    } else {
      moneySlot.innerHTML = `<section class="ax-card"><div class="ax-card-head"><h2>${icon("wallet")}Money</h2></div><div class="ax-empty">${icon("shield")}<strong>Hidden for your role</strong><span>Financial figures are available to owners and managers.</span></div></section>`;
    }

    // Priorities
    const prioritySlot = root.querySelector('[data-slot="priorities"]');
    const actions = (cc?.actions || []).filter(a => a.kind !== "approval" || waiting.length);
    prioritySlot.innerHTML = `<section class="ax-card"><div class="ax-card-head"><h2>${icon("alert")}Priorities</h2><span class="ax-sub">${actions.length}</span></div>${actions.length ? `<div class="ax-rows">${actions.slice(0, 6).map(a => `<button type="button" class="ax-row" ${a.view && allowed(a.view) ? `data-go="${esc(a.view)}"` : ""}><span class="ax-badge ${a.severity === "high" ? "danger" : a.severity === "medium" ? "warn" : "ok"} nodot">${esc(a.severity)}</span><div class="ax-row-main"><div class="ax-row-title"><span>${esc(a.title)}</span></div>${a.detail ? `<div class="ax-row-meta"><span>${esc(a.detail)}</span></div>` : ""}</div><span></span></button>`).join("")}</div>` : `<div class="ax-empty">${icon("check")}<strong>All clear</strong><span>No overdue invoices, tasks or renewals.</span></div>`}</section>`;
    bindGo(prioritySlot);

    // Products
    const productSlot = root.querySelector('[data-slot="products"]');
    const byType = Object.keys(PRODUCT).map(type => ({ type, all: requests.rows.filter(r => r.type === type), open: requests.rows.filter(r => r.type === type && needsAction(r)) }));
    productSlot.innerHTML = `<section class="ax-card"><div class="ax-card-head"><h2>${icon("grid")}Products</h2>${allowed("requests") ? '<button type="button" class="ax-link" data-go="requests">All products →</button>' : ""}</div><div class="ax-products" style="padding:6px 0">${byType.map(p => `<button type="button" class="ax-product-line" ${allowed(PRODUCT[p.type].view) ? `data-go="${PRODUCT[p.type].view}"` : ""}><span class="ax-prod ${p.type}">${icon(PRODUCT[p.type].icon)}</span><span><strong>${esc(PRODUCT[p.type].label)}</strong><small>${p.all.length} total</small></span>${p.open.length ? `<span class="ax-badge warn">${p.open.length} open</span>` : '<span class="ax-badge ok nodot">Clear</span>'}</button>`).join("")}</div></section>`;
    bindGo(productSlot);

    // Activity
    const feedSlot = root.querySelector('[data-slot="feed"]');
    const items = (await loadActivity().catch(() => [])).slice(0, 10);
    if (!root.isConnected || currentView() !== "overview") return;
    feedSlot.innerHTML = `<section class="ax-card"><div class="ax-card-head"><h2>${icon("activity")}Latest activity</h2><button type="button" class="ax-link" data-go="activity">See all →</button></div>${feedHtml(items)}</section>`;
    bindGo(feedSlot);
    bindFeed(feedSlot, items);
  };

  function openTargetForm(f, cc, opener) {
    formSheet("Monthly revenue target",
      `<div class="ad-row">${input("amount", "Target amount", `required type="number" inputmode="decimal" min="0" step="1" value="${esc(f.target?.amount ?? "")}"`)}${select("currency", "Currency", opts(["TRY", "USD", "EUR", "TND"]))}</div>${input("period", "Month", `required type="month" value="${esc(cc?.dates?.period || todayISO().slice(0, 7))}"`)}`,
      "Save target",
      data => post("/api/admin/v2/finance/targets", { amount: Number(data.amount), currency: data.currency, period: data.period }, "PUT"),
      opener, ["command"]);
  }

  /* ------------------------------------------------------------- INBOX */
  const INBOX_TABS = [
    ["action", "Needs action", needsAction],
    ["paid", "Paid & waiting", paidWaiting],
    ["week", "Last 7 days", row => row.time > Date.now() - 7 * 86400000],
    ["approved", "Approved", row => row.status === "approved" || ["completed", "delivered"].includes(row.status)],
    ["rejected", "Rejected", row => row.status === "rejected" || row.status === "cancelled"],
    ["all", "All", () => true],
  ];
  const inboxState = { tab: "action", product: "all", q: "" };

  NATIVE.inbox = async root => {
    root.innerHTML = `<div class="ax-page">${skeletonCard(8)}</div>`;
    const { rows, failed } = await loadRequests();
    if (!root.isConnected || currentView() !== "inbox") return;
    updateBadges();
    const render = () => {
      const tabFilter = INBOX_TABS.find(([key]) => key === inboxState.tab)?.[2] || (() => true);
      const q = inboxState.q.trim().toLowerCase();
      const inTab = rows.filter(tabFilter);
      const list = inTab.filter(row => (inboxState.product === "all" || row.type === inboxState.product) && (!q || [row.business, row.contact, row.detail, row.id, row.phone, row.email, row.status].join(" ").toLowerCase().includes(q)));
      root.innerHTML = `<div class="ax-page">
        <div class="ax-tabs" role="tablist" aria-label="Request status">${INBOX_TABS.map(([key, label, fn]) => { const n = rows.filter(fn).length; return `<button type="button" role="tab" data-tab-key="${key}" aria-selected="${key === inboxState.tab}">${esc(label)} <span class="ax-count${key === "action" && n ? " is-hot" : ""}">${n}</span></button>`; }).join("")}</div>
        <div class="ax-toolbar"><div class="ax-chips" role="group" aria-label="Product"><button type="button" class="ax-chip" data-product="all" aria-pressed="${inboxState.product === "all"}">All products <span class="ax-count">${inTab.length}</span></button>${Object.keys(PRODUCT).map(type => { const n = inTab.filter(r => r.type === type).length; return `<button type="button" class="ax-chip" data-product="${type}" aria-pressed="${inboxState.product === type}">${esc(PRODUCT[type].label)} <span class="ax-count">${n}</span></button>`; }).join("")}</div>
          <label class="ax-searchbox"><span class="ax-vh">Search requests</span>${icon("search")}<input class="ax-input" type="search" data-q placeholder="Search business, phone, ID…" value="${esc(inboxState.q)}"></label></div>
        ${failed.length ? `<div class="ax-note">Could not load: ${esc(failed.join(", "))}. Your data is unchanged.</div>` : ""}
        <section class="ax-card">${list.length ? `<div class="ax-rows">${list.map(row => requestRow(row)).join("")}</div>` : `<div class="ax-empty">${icon(inboxState.tab === "action" ? "check" : "inbox")}<strong>${inboxState.tab === "action" && !q ? "Inbox zero" : "No matching requests"}</strong><span>${inboxState.tab === "action" && !q ? "Every request has been handled." : "Try another tab, product or search."}</span></div>`}</section>
      </div>`;
      root.querySelectorAll("[data-tab-key]").forEach(button => button.addEventListener("click", () => { inboxState.tab = button.dataset.tabKey; render(); }));
      root.querySelectorAll("[data-product]").forEach(button => button.addEventListener("click", () => { inboxState.product = button.dataset.product; render(); }));
      const search = root.querySelector("[data-q]");
      search.addEventListener("input", () => { inboxState.q = search.value; const pos = search.selectionStart; render(); const again = root.querySelector("[data-q]"); again.focus(); again.setSelectionRange(pos, pos); });
      bindRows(root, list, () => { if (currentView() === "inbox") openView("inbox"); });
    };
    render();
  };

  /* ---------------------------------------------------------- ACTIVITY */
  const activityState = { kind: "all" };
  NATIVE.activity = async root => {
    root.innerHTML = `<div class="ax-page">${skeletonCard(8)}</div>`;
    const items = await loadActivity();
    if (!root.isConnected || currentView() !== "activity") return;
    const render = () => {
      const list = items.filter(item => activityState.kind === "all" || item.kind === activityState.kind).slice(0, 200);
      const kinds = Object.keys(FEED_KIND).filter(kind => items.some(item => item.kind === kind));
      root.innerHTML = `<div class="ax-page"><div class="ax-chips" role="group" aria-label="Filter activity"><button type="button" class="ax-chip" data-kind="all" aria-pressed="${activityState.kind === "all"}">Everything <span class="ax-count">${items.length}</span></button>${kinds.map(kind => `<button type="button" class="ax-chip" data-kind="${kind}" aria-pressed="${activityState.kind === kind}">${esc(FEED_KIND[kind])} <span class="ax-count">${items.filter(i => i.kind === kind).length}</span></button>`).join("")}</div>
        <section class="ax-card">${feedHtml(list, { grouped: true })}</section>
        ${role() !== "owner" ? '<p class="ax-note">The team security log is visible to the owner only.</p>' : ""}</div>`;
      root.querySelectorAll("[data-kind]").forEach(button => button.addEventListener("click", () => { activityState.kind = button.dataset.kind; render(); }));
      bindFeed(root, list);
    };
    render();
  };

  async function openCustomer(id) {
    closeAll();
    if (openClientProfile && allowed("clients")) {
      try { await openClientProfile(id); state.view = "clients"; window.buildNav(); return; } catch { /* fall back */ }
    }
    go("clients");
  }

  function bindGo(scope) {
    scope?.querySelectorAll("[data-go]").forEach(el => el.addEventListener("click", event => { event.preventDefault(); go(el.dataset.go); }));
  }

  /* --------------------------------------------------- overlays: sheets */
  let sheetKey = null; let sheetOpener = null;
  function openSheet(title, html, opener) {
    closeAll();
    let root = $("ad-sheet-root");
    if (!root) { root = document.createElement("div"); root.id = "ad-sheet-root"; root.className = "ad-sheet-root"; document.body.append(root); }
    sheetOpener = opener || document.activeElement;
    root.innerHTML = `<button type="button" class="ad-sheet-backdrop" aria-label="Close" tabindex="-1"></button><section class="ad-sheet" role="dialog" aria-modal="true" aria-labelledby="ad-sheet-title"><button type="button" class="ad-sheet-grip" aria-label="Close"></button><div class="ad-sheet-head"><h2 id="ad-sheet-title">${esc(title)}</h2><button type="button" class="ad-sheet-close" aria-label="Close">×</button></div><div class="ad-sheet-body">${html}</div></section>`;
    root.hidden = false;
    document.body.style.overflow = "hidden";
    const sheet = root.querySelector(".ad-sheet");
    root.querySelector(".ad-sheet-backdrop").addEventListener("click", closeSheet);
    root.querySelector(".ad-sheet-close").addEventListener("click", closeSheet);
    const grip = root.querySelector(".ad-sheet-grip");
    let startY = null;
    grip.addEventListener("click", closeSheet);
    grip.addEventListener("pointerdown", e => { startY = e.clientY; grip.setPointerCapture(e.pointerId); });
    grip.addEventListener("pointermove", e => { if (startY !== null) sheet.style.transform = `translateY(${Math.max(0, e.clientY - startY)}px)`; });
    const end = e => { if (startY === null) return; const d = e.clientY - startY; startY = null; sheet.style.transform = ""; if (d > 80) closeSheet(); };
    grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
    sheetKey = event => { if (event.key === "Escape") { event.preventDefault(); closeSheet(); } else if (event.key === "Tab") trapFocus(event, sheet); };
    document.addEventListener("keydown", sheetKey);
    sheet.querySelectorAll("input,select,textarea").forEach(field => field.addEventListener("focus", () => { if (MOBILE.matches) setTimeout(() => field.scrollIntoView({ block: "center", behavior: "smooth" }), 250); }));
    (sheet.querySelector(".ad-sheet-body input,.ad-sheet-body select,.ad-sheet-body button,.ad-sheet-body a") || sheet.querySelector(".ad-sheet-close")).focus({ preventScroll: true });
    return sheet;
  }
  function closeSheet() {
    const root = $("ad-sheet-root");
    if (!root || root.hidden) return;
    root.hidden = true; root.innerHTML = "";
    document.body.style.overflow = "";
    if (sheetKey) document.removeEventListener("keydown", sheetKey);
    sheetKey = null;
    if (sheetOpener && document.body.contains(sheetOpener)) sheetOpener.focus({ preventScroll: true });
  }
  function closeAll() { closeSheet(); closePopover(); closePalette(); drawerCleanup?.(); }

  function confirmDialog(title, text, label, danger = false) {
    return new Promise(resolve => {
      const sheet = openSheet(title, `<p style="margin:0 0 16px;color:var(--text-2)">${esc(text)}</p><div class="ad-form-actions"><button type="button" class="ax-btn" data-no>Cancel</button><button type="button" class="ax-btn ${danger ? "ax-btn-danger" : "ax-btn-accent"}" data-yes>${esc(label)}</button></div>`);
      let done = false;
      const finish = value => { if (done) return; done = true; closeSheet(); resolve(value); };
      sheet.querySelector("[data-yes]").addEventListener("click", () => finish(true));
      sheet.querySelector("[data-no]").addEventListener("click", () => finish(false));
      const observer = new MutationObserver(() => { if (!sheet.isConnected) { observer.disconnect(); finish(false); } });
      observer.observe(document.body, { childList: true, subtree: true });
    });
  }

  /* toasts */
  function toast(message, { error = false, action = null, onAction = null, sticky = false } = {}) {
    let wrap = document.querySelector(".ax-toasts");
    if (!wrap) { wrap = document.createElement("div"); wrap.className = "ax-toasts"; wrap.setAttribute("role", "status"); wrap.setAttribute("aria-live", "polite"); document.body.append(wrap); }
    const el = document.createElement("div");
    el.className = `ax-toast${error ? " error" : ""}`;
    el.innerHTML = `<span>${esc(message)}</span>${action ? `<button type="button">${esc(action)}</button>` : ""}`;
    wrap.append(el);
    if (action) el.querySelector("button").addEventListener("click", () => { el.remove(); onAction?.(); });
    if (!sticky) setTimeout(() => el.remove(), error ? 6000 : 3200);
  }

  /* popovers (desktop New / bell) */
  let popover = null;
  function closePopover() { popover?.remove(); popover = null; document.removeEventListener("click", outsidePopover, true); document.removeEventListener("keydown", popoverKey); }
  const outsidePopover = event => { if (popover && !popover.contains(event.target) && !event.target.closest("#ax-new,#ax-bell")) closePopover(); };
  const popoverKey = event => { if (event.key === "Escape") { const anchor = popover?._anchor; closePopover(); anchor?.focus(); } };
  function openPopover(anchor, html) {
    const same = popover && popover._anchor === anchor;
    closePopover();
    if (same) return null;
    popover = document.createElement("div");
    popover.className = "ax-menu-pop";
    popover.setAttribute("role", "menu");
    popover._anchor = anchor;
    popover.innerHTML = html;
    document.body.append(popover);
    const rect = anchor.getBoundingClientRect();
    const width = popover.offsetWidth;
    const rtl = document.documentElement.dir === "rtl";
    popover.style.top = `${rect.bottom + 8}px`;
    popover.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, rtl ? rect.left : rect.right - width))}px`;
    setTimeout(() => document.addEventListener("click", outsidePopover, true), 0);
    document.addEventListener("keydown", popoverKey);
    popover.querySelector("button")?.focus();
    return popover;
  }

  /* ------------------------------------------------------- quick actions */
  const SERVICES = ["Website", "AuraMenu", "NFC / QR", "AuraPops", "AuraWeddings", "AuraControl", "Other"];
  const EXPENSE_CATEGORIES = ["Tools", "Hosting", "Advertising", "Production", "Freelancer", "Office", "Tax / Accounting", "Other"];
  const input = (name, label, attrs = "") => `<label>${esc(label)}<input name="${name}" ${attrs}></label>`;
  const select = (name, label, options, attrs = "") => `<label>${esc(label)}<select name="${name}" ${attrs}>${options}</select></label>`;
  const opts = list => list.map(item => Array.isArray(item) ? `<option value="${esc(item[0])}">${esc(item[1])}</option>` : `<option>${esc(item)}</option>`).join("");
  const clientOptions = list => `<option value="">No customer</option>${list.map(c => `<option value="${esc(c.id)}">${esc(c.company || c.name)}</option>`).join("")}`;

  async function quickActions() {
    const caps = await loadCapabilities();
    const write = writable();
    return [
      ["customer", "users", "Add customer", "Create a CRM record", write],
      ["lead", "plus", "Add lead", "Someone interested", write],
      ["payment", "wallet", "Register payment", "Money received", has(caps, "finance.write")],
      ["invoice", "receipt", "Create invoice", "Bill a customer", write && allowed("invoices")],
      ["task", "kanban", "Create task", "Add to Operations", write && allowed("operations")],
      ["expense", "minus", "Record expense", "Money spent", write && allowed("expenses")],
      ["approve", "inbox", "Review requests", "Open the inbox", allowed("inbox")],
      ["contact", "phone", "Contact customer", "Call, WhatsApp, email", allowed("clients")],
      ["employee", "usercog", "Employee dashboard", "Create a team login", role() === "owner" && allowed("staff")],
      ["auri", "bot", "Ask Auri", "AI assistant", allowed("ai")],
    ].filter(([, , , , ok]) => ok);
  }

  async function openQuickSheet(opener) {
    const actions = await quickActions();
    const sheet = openSheet("Quick actions", actions.length ? `<div class="ad-actions-grid">${actions.map(([key, ico, label]) => `<button type="button" class="ad-action" data-action="${key}">${icon(ico)}${esc(label)}</button>`).join("")}</div>` : '<p class="ax-empty">Your account is read-only.</p>', opener);
    sheet?.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", () => runQuickAction(button.dataset.action, opener)));
  }
  async function openNewMenu(anchor) {
    if (MOBILE.matches) return openQuickSheet(anchor);
    const actions = await quickActions();
    const pop = openPopover(anchor, `<h4>Create</h4>${actions.map(([key, ico, label, hint]) => `<button type="button" role="menuitem" data-action="${key}">${icon(ico)}<span>${esc(label)}<small>${esc(hint)}</small></span></button>`).join("")}`);
    pop?.querySelectorAll("[data-action]").forEach(button => button.addEventListener("click", () => { closePopover(); runQuickAction(button.dataset.action, anchor); }));
  }

  function formSheet(title, fieldsHtml, submitLabel, onSubmit, opener, invalidateKeys = []) {
    const sheet = openSheet(title, `<form class="ad-form" novalidate>${fieldsHtml}<p class="ad-form-notice" role="status"></p><div class="ad-form-actions"><button type="button" class="ax-btn" data-cancel>Cancel</button><button type="submit" class="ax-btn ax-btn-primary">${esc(submitLabel)}</button></div></form>`, opener);
    if (!sheet) return;
    const form = sheet.querySelector("form");
    const notice = form.querySelector(".ad-form-notice");
    form.querySelector("[data-cancel]").addEventListener("click", closeSheet);
    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (!form.reportValidity()) return;
      if (navigator.onLine === false) { notice.className = "ad-form-notice error"; notice.textContent = "You are offline. Nothing was saved."; return; }
      const submit = form.querySelector("button[type=submit]");
      submit.disabled = true; notice.className = "ad-form-notice"; notice.textContent = "Saving…";
      try {
        await onSubmit(Object.fromEntries(new FormData(form)));
        closeSheet();
        invalidate("clients", "command", "payments", ...invalidateKeys);
        toast("Saved.");
        if (typeof openView === "function") await openView(currentView());
      } catch (error) {
        notice.className = "ad-form-notice error"; notice.textContent = error.message || "Could not save."; submit.disabled = false;
      }
    });
    return sheet;
  }

  async function runQuickAction(key, opener) {
    if (key === "approve") return go("inbox");
    if (key === "auri") return go("ai");
    if (key === "contact") return openContacts(opener);
    if (key === "employee") { await go("staff"); document.getElementById("staff-add")?.click(); return; }
    if (key === "customer" || key === "lead") {
      return formSheet(key === "lead" ? "Add lead" : "Add customer",
        input("name", "Contact name", 'required minlength="2" maxlength="120" autocomplete="name"') + input("company", "Business", 'maxlength="160" autocomplete="organization"') +
        `<div class="ad-row">${input("phone", "Phone / WhatsApp", 'type="tel" inputmode="tel" maxlength="40" autocomplete="tel"')}${input("email", "Email", 'type="email" inputmode="email" maxlength="160" autocomplete="email"')}</div>` +
        select("service", "Interested in", opts(SERVICES)) + '<label>Notes<textarea name="notes" maxlength="2000"></textarea></label>',
        key === "lead" ? "Add lead" : "Add customer",
        data => post("/api/admin/clients", { name: data.name, company: data.company || "", email: data.email || "", phone: data.phone || "", service: data.service || "", status: key === "lead" ? "lead" : "active", renewal_date: null, notes: data.notes || "" }),
        opener);
    }
    if (key === "payment") {
      const [list, products] = await Promise.all([loadClients().catch(() => []), loadRegistry().catch(() => [])]);
      const productOptions = opts(products.filter(p => p.status !== "planned").map(p => [p.key, p.name]));
      return formSheet("Register payment",
        `<div class="ad-row">${input("amount", "Amount received", 'required type="number" inputmode="decimal" min="0.01" step="0.01"')}${select("currency", "Currency", opts(["TRY", "USD", "EUR", "TND"]))}</div>` +
        select("productKey", "Product", productOptions || opts([["other", "Other services"]])) + select("clientId", "Customer", clientOptions(list)) +
        `<div class="ad-row">${input("receivedAt", "Date received", `required type="date" value="${todayISO()}"`)}${select("method", "Method", opts([["bank_transfer", "Bank transfer"], ["cash", "Cash"], ["card", "Card"], ["iyzico", "iyzico"], ["paypal", "PayPal"], ["other", "Other"]]))}</div>` +
        input("reference", "Reference", 'maxlength="120" placeholder="Bank reference or receipt no."'),
        "Register payment",
        data => post("/api/admin/v2/finance/payments", { ...data, amount: Number(data.amount), clientId: data.clientId ? Number(data.clientId) : null }),
        opener);
    }
    if (key === "invoice") {
      const list = await loadClients().catch(() => []);
      return formSheet("Create invoice",
        select("client_id", "Customer", clientOptions(list)) +
        `<div class="ad-row">${input("invoice_number", "Invoice number", 'required maxlength="60"')}${input("amount", "Amount (TL)", 'required type="number" inputmode="decimal" min="0" step="0.01"')}</div>` +
        `<div class="ad-row">${select("status", "Status", opts([["sent", "Sent"], ["draft", "Draft"]]))}${input("due_date", "Due date", 'type="date"')}</div>` + '<label>Notes<textarea name="notes" maxlength="2000"></textarea></label>',
        "Create invoice",
        data => post("/api/admin/invoices", { client_id: data.client_id ? Number(data.client_id) : null, invoice_number: data.invoice_number, amount: Number(data.amount), status: data.status, due_date: data.due_date || null, notes: data.notes || "" }),
        opener);
    }
    if (key === "task") {
      const list = await loadClients().catch(() => []);
      return formSheet("Create task",
        input("title", "Task", 'required minlength="3" maxlength="160"') + select("clientId", "Customer", clientOptions(list)) +
        `<div class="ad-row">${select("priority", "Priority", opts([["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]]))}${input("dueDate", "Due date", 'type="date"')}</div>`,
        "Create task",
        data => post("/api/admin/ops/tasks", { title: data.title, clientId: data.clientId ? Number(data.clientId) : null, priority: data.priority, dueDate: data.dueDate || null }),
        opener, ["ops"]);
    }
    if (key === "expense") {
      return formSheet("Record expense",
        `<div class="ad-row">${input("amount", "Amount (TL)", 'required type="number" inputmode="decimal" min="0.01" step="0.01"')}${input("date", "Date", `required type="date" value="${todayISO()}"`)}</div>` +
        select("category", "Category", opts(EXPENSE_CATEGORIES)) + input("description", "Description", 'required maxlength="200"') + '<label>Notes<textarea name="notes" maxlength="2000"></textarea></label>',
        "Record expense",
        data => post("/api/admin/expenses", { category: data.category, description: data.description, amount: Number(data.amount), date: data.date, notes: data.notes || "" }),
        opener);
    }
    return null;
  }

  async function openContacts(opener) {
    const sheet = openSheet("Contact a customer", `<label class="ax-searchbox"><span class="ax-vh">Search customers</span>${icon("search")}<input class="ax-input" type="search" placeholder="Search name, business, phone…" data-contact-search></label><div class="ax-menu-list" data-contact-list style="margin-top:12px"><span class="ax-skel" style="height:80px"></span></div>`, opener);
    const list = await loadClients().catch(() => []);
    if (!sheet?.isConnected) return;
    const target = sheet.querySelector("[data-contact-list]");
    const box = sheet.querySelector("[data-contact-search]");
    const render = () => {
      const q = box.value.trim().toLowerCase();
      const rows = list.filter(c => !q || [c.name, c.company, c.phone, c.email].join(" ").toLowerCase().includes(q)).slice(0, 40);
      target.innerHTML = rows.length ? rows.map(c => {
        const digits = String(c.phone || "").replace(/[^\d+]/g, "");
        const wa = digits.replace(/^\+/, "").replace(/^0/, "90");
        const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(c.email || "")) ? c.email : "";
        return `<article class="ad-contact"><div><strong>${esc(c.company || c.name)}</strong><br><small>${esc(c.company ? c.name : c.service || "")}${c.status ? ` · ${esc(c.status)}` : ""}</small></div><div class="ad-contact-links">${digits ? `<a href="tel:${esc(digits)}">Call</a><a href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener noreferrer">WhatsApp</a>` : "<span>No phone</span><span>No WhatsApp</span>"}${email ? `<a href="mailto:${esc(email)}">Email</a>` : "<span>No email</span>"}</div></article>`;
      }).join("") : '<p class="ax-empty">No matching customers.</p>';
    };
    box.addEventListener("input", render);
    render();
  }

  /* ---------------------------------------------------- command palette */
  let palette = null;
  function closePalette() { if (!palette) return; palette.overlay.remove(); palette.box.remove(); document.removeEventListener("keydown", palette.onKey); const opener = palette.opener; palette = null; if (opener && document.body.contains(opener)) opener.focus({ preventScroll: true }); }
  async function openPalette(opener) {
    if (palette) return closePalette();
    closeSheet(); closePopover(); drawerCleanup?.();
    const overlay = document.createElement("div"); overlay.className = "ax-overlay";
    const box = document.createElement("div"); box.className = "ax-palette"; box.setAttribute("role", "dialog"); box.setAttribute("aria-modal", "true"); box.setAttribute("aria-label", "Search");
    box.innerHTML = `<div class="ax-palette-input">${icon("search")}<input type="text" role="combobox" aria-expanded="true" aria-controls="ax-palette-list" aria-autocomplete="list" placeholder="Search customers, requests, pages…" autocomplete="off" spellcheck="false"><kbd class="ax-kbd">Esc</kbd></div><div class="ax-palette-list" id="ax-palette-list" role="listbox"></div><div class="ax-palette-foot"><span>↑↓ to move</span><span>↵ to open</span><span>Esc to close</span></div>`;
    document.body.append(overlay, box);
    const field = box.querySelector("input"); const listEl = box.querySelector(".ax-palette-list");
    let results = []; let index = 0;
    const pages = GROUPS.flatMap(g => g.items.filter(([id]) => allowed(id)).map(([id, label, ico]) => ({ group: "Pages", label, hint: g.label, icon: ico, run: () => go(id) })));
    const commands = [
      ...(await quickActions()).map(([key, ico, label]) => ({ group: "Actions", label, icon: ico, run: () => runQuickAction(key, opener) })),
      { group: "Actions", label: `Switch to ${document.documentElement.dataset.theme === "dark" ? "light" : "dark"} theme`, icon: "moon", run: toggleTheme },
      { group: "Actions", label: "Log out", icon: "logout", run: () => $("logoutBtn")?.click() },
    ];
    let customers = []; let requests = []; let serverHits = []; let searchTimer = null; let searchSeq = 0;
    const searchServer = () => {
      clearTimeout(searchTimer);
      const q = field.value.trim();
      if (q.length < 2 || !allowed("clients")) { serverHits = []; return; }
      const seq = ++searchSeq;
      searchTimer = setTimeout(() => call("/api/admin/crm/search?q=" + encodeURIComponent(q)).then(data => { if (palette && seq === searchSeq) { serverHits = data.items || []; render(); } }).catch(() => {}), 220);
    };
    const render = () => {
      const q = field.value.trim().toLowerCase();
      const tokens = q.split(/\s+/).filter(Boolean);
      const match = text => tokens.every(t => text.toLowerCase().includes(t));
      const found = [
        ...pages.filter(p => !q || match(`${p.label} ${p.hint}`)).slice(0, q ? 6 : 8),
        ...commands.filter(c => !q || match(c.label)).slice(0, q ? 5 : 4),
        ...(q ? customers.filter(c => match([c.name, c.company, c.phone, c.email, c.service].join(" "))).slice(0, 6).map(c => ({ group: "Customers", label: c.company || c.name, hint: [c.company ? c.name : "", c.phone].filter(Boolean).join(" · "), icon: "users", run: () => openCustomer(c.id) })) : []),
        ...(q ? serverHits.filter(h => h.type !== "client").slice(0, 8).map(h => ({ group: "Everywhere", label: h.title || "—", hint: h.subtitle || "", icon: "search", run: () => (h.view && allowed(h.view) ? go(h.view) : go("clients")) })) : []),
        ...(q ? requests.filter(r => match([r.business, r.contact, r.detail, r.id, r.phone].join(" "))).slice(0, 6).map(r => ({ group: "Requests", label: r.business, hint: `${PRODUCT[r.type].label} · ${r.status}`, icon: PRODUCT[r.type].icon, run: () => openRequest(r) })) : []),
      ];
      results = found; index = Math.min(index, Math.max(0, found.length - 1));
      let last = "";
      listEl.innerHTML = found.length ? found.map((item, i) => { const head = item.group !== last ? `<div class="ax-palette-group">${esc(item.group)}</div>` : ""; last = item.group; return `${head}<button type="button" class="ax-palette-item" role="option" id="ax-opt-${i}" data-i="${i}" aria-selected="${i === index}">${icon(item.icon)}<span>${esc(item.label)}</span>${item.hint ? `<small>${esc(item.hint)}</small>` : ""}</button>`; }).join("") : `<div class="ax-empty">No results for “${esc(field.value)}”.</div>`;
      field.setAttribute("aria-activedescendant", found.length ? `ax-opt-${index}` : "");
      listEl.querySelectorAll("[data-i]").forEach(button => {
        button.addEventListener("click", () => choose(Number(button.dataset.i)));
        button.addEventListener("mousemove", () => { if (index !== Number(button.dataset.i)) { index = Number(button.dataset.i); listEl.querySelectorAll("[data-i]").forEach(b => b.setAttribute("aria-selected", String(Number(b.dataset.i) === index))); } });
      });
    };
    const choose = i => { const item = results[i]; if (!item) return; closePalette(); item.run(); };
    const onKey = event => {
      if (event.key === "Escape") { event.preventDefault(); closePalette(); }
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); index = (index + (event.key === "ArrowDown" ? 1 : -1) + results.length) % Math.max(1, results.length); render(); listEl.querySelector(`[data-i="${index}"]`)?.scrollIntoView({ block: "nearest" }); }
      else if (event.key === "Enter" && document.activeElement === field) { event.preventDefault(); choose(index); }
      else if (event.key === "Tab") trapFocus(event, box);
    };
    palette = { overlay, box, onKey, opener: opener || document.activeElement };
    document.addEventListener("keydown", onKey);
    overlay.addEventListener("click", closePalette);
    field.addEventListener("input", () => { index = 0; render(); searchServer(); });
    render();
    field.focus();
    Promise.all([allowed("clients") ? loadClients().catch(() => []) : [], loadRequests().then(r => r.rows).catch(() => [])]).then(([c, r]) => { customers = c; requests = r; if (palette && field.value) render(); });
  }

  /* -------------------------------------------------------- bell & badges */
  async function updateBadges(refresh = false) {
    if (!user()) return;
    if (refresh) invalidate("requests");
    try { await loadRequests(); } catch { return; }
    const n = inboxCount;
    const label = n > 99 ? "99+" : String(n);
    document.querySelectorAll("#ax-bell .ax-dotcount, #ad-bottom-nav [data-tab=inbox] .ax-dotcount").forEach(el => { el.hidden = !n; el.textContent = label; });
    document.querySelectorAll('#sideNav .nav-item[data-view="inbox"]').forEach(button => {
      let badge = button.querySelector(".ax-count");
      if (!n) { badge?.remove(); return; }
      if (!badge) { badge = document.createElement("span"); badge.className = "ax-count is-hot"; button.append(badge); }
      badge.textContent = label;
    });
    $("ax-bell")?.setAttribute("aria-label", n ? `${n} requests need action` : "No requests need action");
  }
  async function openBell(anchor) {
    const { rows } = await loadRequests().catch(() => ({ rows: [] }));
    const pending = rows.filter(needsAction).slice(0, 6);
    const html = `<h4>Needs action</h4>${pending.length ? pending.map(row => `<button type="button" data-key="${esc(row.key)}">${icon(PRODUCT[row.type].icon)}<span>${esc(row.business)}<small>${esc(PRODUCT[row.type].label)} · ${esc(ago(row.createdAt))}${row.payment === "paid" ? " · paid" : ""}</small></span></button>`).join("") : `<div class="ax-empty" style="padding:16px">${icon("check")}<span>Nothing needs your attention.</span></div>`}<button type="button" data-all>${icon("inbox")}<span>Open inbox</span></button>`;
    if (MOBILE.matches) {
      const sheet = openSheet("Needs action", html.replace("<h4>Needs action</h4>", ""), anchor);
      sheet?.querySelector("[data-all]")?.addEventListener("click", () => go("inbox"));
      sheet?.querySelectorAll("[data-key]").forEach(button => button.addEventListener("click", () => { closeSheet(); const row = rows.find(r => r.key === button.dataset.key); if (row) openRequest(row); }));
      sheet?.querySelectorAll("button[data-key],button[data-all]").forEach(button => button.classList.add("ax-menu-entry"));
      return;
    }
    const pop = openPopover(anchor, html);
    pop?.querySelector("[data-all]")?.addEventListener("click", () => { closePopover(); go("inbox"); });
    pop?.querySelectorAll("[data-key]").forEach(button => button.addEventListener("click", () => { closePopover(); const row = rows.find(r => r.key === button.dataset.key); if (row) openRequest(row); }));
  }

  /* ----------------------------------------------------- mobile navigation */
  function buildMobileNav() {
    if ($("ad-bottom-nav")) return;
    const nav = document.createElement("nav");
    nav.id = "ad-bottom-nav"; nav.className = "ad-bottom-nav"; nav.setAttribute("aria-label", "Primary");
    nav.innerHTML = `<button type="button" data-tab="home">${icon("home")}Home</button><button type="button" data-tab="inbox">${icon("inbox")}Inbox<span class="ax-dotcount" hidden></span></button><button type="button" id="ad-fab" data-tab="new" aria-label="Quick actions">${icon("plus")}</button><button type="button" data-tab="customers">${icon("users")}Customers</button><button type="button" data-tab="more">${icon("more")}More</button>`;
    nav.addEventListener("click", event => {
      const button = event.target.closest("button[data-tab]");
      if (!button) return;
      const tab = button.dataset.tab;
      if (tab === "home") go("overview");
      else if (tab === "inbox") go("inbox");
      else if (tab === "customers") go("clients");
      else if (tab === "new") openQuickSheet(button);
      else openMore(button);
    });
    document.body.append(nav);
    syncChrome();
  }
  function openMore(opener) {
    const html = `<div class="ax-menu-list">${GROUPS.map(group => {
      const items = group.items.filter(([id]) => allowed(id));
      if (!items.length) return "";
      return `<div class="ax-menu-title">${esc(group.label)}</div>${items.map(([id, label, ico]) => `<button type="button" class="ax-menu-entry" data-go="${id}" ${currentView() === id ? 'aria-current="page"' : ""}>${icon(ico)}<span>${esc(label)}</span>${id === "inbox" && inboxCount ? `<span class="ax-count is-hot">${inboxCount}</span>` : ""}</button>`).join("")}`;
    }).join("")}<div class="ax-menu-title">Account</div><button type="button" class="ax-menu-entry" data-theme-toggle>${icon(document.documentElement.dataset.theme === "dark" ? "sun" : "moon")}<span>${document.documentElement.dataset.theme === "dark" ? "Light theme" : "Dark theme"}</span></button><button type="button" class="ax-menu-entry" data-logout>${icon("logout")}<span>Log out</span></button></div>`;
    const sheet = openSheet("Menu", html, opener);
    bindGo(sheet);
    sheet?.querySelector("[data-theme-toggle]")?.addEventListener("click", () => { toggleTheme(); closeSheet(); });
    sheet?.querySelector("[data-logout]")?.addEventListener("click", () => { closeSheet(); $("logoutBtn")?.click(); });
  }

  /* ------------------------------------------------- legacy tables → cards */
  function labelTables(scope) {
    scope.querySelectorAll("table.data-table, table.cc-table").forEach(table => {
      const labels = [...table.querySelectorAll("thead th")].map(th => th.textContent.trim());
      table.querySelectorAll("tbody tr").forEach(row => [...row.children].forEach((cell, i) => { if (!cell.hasAttribute("data-label")) cell.setAttribute("data-label", labels[i] || ""); }));
      table.classList.add("ad-cards");
    });
  }

  /* ------------------------------------------------------------- lifecycle */
  let pollTimer = null;
  function onAuthChange() {
    const visible = !$("dashboardView")?.classList.contains("hidden");
    if (visible) {
      buildMobileNav();
      renderUserChip();
      updateBadges();
      if (!pollTimer) pollTimer = setInterval(() => { if (document.visibilityState === "visible") updateBadges(true); }, 90_000);
    } else {
      $("ad-bottom-nav")?.remove();
      clearInterval(pollTimer); pollTimer = null;
      cache.clear(); closeAll();
    }
  }

  function init() {
    applyTheme();
    hydrateIcons();
    $("ax-theme")?.addEventListener("click", toggleTheme);
    $("ax-new")?.addEventListener("click", event => openNewMenu(event.currentTarget));
    $("ax-bell")?.addEventListener("click", event => openBell(event.currentTarget));
    document.querySelectorAll("[data-palette]").forEach(button => button.addEventListener("click", event => openPalette(event.currentTarget)));
    const shell = $("dashboardView");
    const collapse = $("ax-collapse");
    if (collapse) {
      collapse.innerHTML = icon("sidebar");
      const setCollapsed = on => { shell.classList.toggle("ax-collapsed", on); collapse.setAttribute("aria-pressed", String(on)); collapse.setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar"); pref.set("aura-admin-sidebar", on ? "collapsed" : "open"); };
      setCollapsed(pref.get("aura-admin-sidebar", "open") === "collapsed");
      collapse.addEventListener("click", () => setCollapsed(!shell.classList.contains("ax-collapsed")));
    }
    document.addEventListener("keydown", event => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
      if (((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") || (event.key === "/" && !typing)) {
        if (shell?.classList.contains("hidden")) return;
        event.preventDefault(); openPalette();
      }
    });
    const content = $("content");
    if (content) {
      let pending = false;
      new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; labelTables(content); }); }).observe(content, { childList: true, subtree: true });
    }
    if (shell) new MutationObserver(onAuthChange).observe(shell, { attributes: true, attributeFilter: ["class"] });
    onAuthChange();
    // Connection status
    const net = document.createElement("div");
    net.className = "ad-net"; net.id = "ad-net"; net.setAttribute("role", "status");
    net.textContent = "You are offline. Data cannot load or be saved until the connection returns.";
    net.hidden = navigator.onLine !== false;
    document.body.append(net);
    window.addEventListener("online", () => { net.hidden = true; });
    window.addEventListener("offline", () => { net.hidden = false; });
    // Logout purges cached shell files
    document.addEventListener("click", event => { if (event.target.closest("#logoutBtn")) navigator.serviceWorker?.controller?.postMessage({ type: "PURGE" }); }, true);
    MOBILE.addEventListener?.("change", () => { closeAll(); syncChrome(); });
    // If the dashboard was shown before this script ran, re-render with the new shell.
    if (shell && !shell.classList.contains("hidden") && user()) { window.buildNav(); if (currentView() === "overview") openView("overview"); }
  }

  // Service worker: reload only after the user accepts an update. The first
  // install also fires controllerchange (clients.claim) and must never reload.
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", async () => {
      try {
        const registration = await navigator.serviceWorker.register("/admin/sw.js", { scope: "/admin/" });
        let updateAccepted = false;
        const offer = worker => toast("A new version of Admin is ready.", { action: "Reload", sticky: true, onAction: () => { updateAccepted = true; worker.postMessage({ type: "SKIP_WAITING" }); } });
        if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => { if (worker.state === "installed" && navigator.serviceWorker.controller) offer(worker); });
        });
        let reloaded = false;
        navigator.serviceWorker.addEventListener("controllerchange", () => { if (updateAccepted && !reloaded) { reloaded = true; location.reload(); } });
      } catch { /* PWA support is optional */ }
    });
  }

  init();
  window.AuraAdmin = { go, openSheet, closeSheet, openRequest, openPalette, toast, labelTables, toggleTheme, loadRequests };
})();
