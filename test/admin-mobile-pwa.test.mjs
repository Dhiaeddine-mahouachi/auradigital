import assert from "node:assert/strict";
import test from "node:test";
import { readFile, stat } from "node:fs/promises";
import vm from "node:vm";

const read = path => readFile(new URL("../" + path, import.meta.url), "utf8");

test("admin manifest is installable and scoped to /admin/", async () => {
  const manifest = JSON.parse(await read("admin/manifest.webmanifest"));
  assert.equal(manifest.scope, "/admin/");
  assert.ok(manifest.start_url.startsWith("/admin/"));
  assert.equal(manifest.display, "standalone");
  const sizes = manifest.icons.map(icon => icon.sizes);
  assert.ok(sizes.includes("192x192") && sizes.includes("512x512"));
  assert.ok(manifest.icons.some(icon => icon.purpose === "maskable"));
  for (const icon of manifest.icons) assert.ok((await stat(new URL(".." + icon.src, import.meta.url))).size > 1000, icon.src);
});

test("admin page declares PWA metadata, safe-area viewport and loads the mobile shell last", async () => {
  const html = await read("admin/index.html");
  assert.match(html, /viewport-fit=cover/);
  assert.match(html, /rel="manifest" href="\/admin\/manifest.webmanifest"/);
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /name="theme-color"/);
  const scripts = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  assert.ok(scripts.at(-1).startsWith("/admin/app.js"), "app shell must load after admin.js and panels");
  assert.ok(scripts.some(src => src.startsWith("/admin/theme-boot.js")), "theme is applied before first paint");
  assert.doesNotMatch(html, /<script>(?!<)/, "no inline scripts (CSP script-src 'self')");
});

async function loadWorker() {
  const listeners = {};
  const cache = new Map();
  const fetched = [];
  const context = {
    self: { location: { origin: "https://auradigitalworks.com" }, addEventListener: (type, fn) => { listeners[type] = fn; }, clients: { claim: async () => {} }, skipWaiting: () => {} },
    caches: { open: async () => ({ addAll: async () => {}, put: async (req, res) => cache.set(req.url || req, res) }), keys: async () => [], match: async () => undefined, delete: async () => true },
    fetch: async request => { fetched.push(request.url); return { ok: true, type: "basic", headers: new Headers(), clone() { return this; } }; },
    URL, Response, Headers, Promise,
  };
  vm.runInNewContext(await read("admin/sw.js"), context);
  return { listeners, cache, fetched };
}

function fetchEvent(url, { method = "GET", mode = "cors" } = {}) {
  const event = { request: { url, method, mode }, responded: null, respondWith(promise) { this.responded = promise; } };
  return event;
}

test("service worker never intercepts or caches API, cross-origin or non-GET traffic", async () => {
  const { listeners } = await loadWorker();
  for (const [url, options] of [
    ["https://auradigitalworks.com/api/admin/v2/command-center", {}],
    ["https://auradigitalworks.com/api/admin/clients", { mode: "navigate" }],
    ["https://auradigitalworks.com/admin/admin.js", { method: "POST" }],
    ["https://evil.example/admin/admin.js", {}],
    ["https://auradigitalworks.com/hub/app.js", {}],
  ]) {
    const event = fetchEvent(url, options);
    listeners.fetch(event);
    assert.equal(event.responded, null, url);
  }
});

test("service worker caches only static admin shell files", async () => {
  const { listeners, cache } = await loadWorker();
  const event = fetchEvent("https://auradigitalworks.com/admin/app.js?v=1");
  listeners.fetch(event);
  assert.ok(event.responded);
  await event.responded;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(cache.size, 1);
  const sw = await read("admin/sw.js");
  assert.match(sw, /SKIP_WAITING/);
  assert.match(sw, /PURGE/);
  assert.match(sw, /startsWith\("\/api\/"\)\) return false/);
});

test("design system meets touch, safe-area, theme, reduced-motion and RTL requirements", async () => {
  const css = await read("admin/aura-ui.css");
  assert.match(css, /--touch:44px/);
  assert.match(css, /env\(safe-area-inset-bottom/);
  assert.match(css, /prefers-reduced-motion:reduce/);
  assert.match(css, /html\[data-theme="light"\]\{/);
  assert.match(css, /html\[data-theme="dark"\]\{/);
  assert.doesNotMatch(css, /(?<![-\w])(margin|padding)-(left|right)\s*:/, "use logical properties for RTL");
  assert.doesNotMatch(css, /[{;]\s*(left|right)\s*:/, "use inset-inline for RTL");
  const js = await read("admin/app.js");
  for (const tab of ["home", "inbox", "new", "customers", "more"]) assert.match(js, new RegExp(`data-tab="${tab}"`));
  const storageKeys = [...js.matchAll(/pref\.(?:get|set)\("([^"]+)"/g)].map(m => m[1]).concat([...js.matchAll(/const THEME_KEY = "([^"]+)"/g)].map(m => m[1]));
  assert.ok(storageKeys.length >= 3);
  for (const key of storageKeys) assert.match(key, /^aura-admin-(theme|sidebar|nav-closed)$/, "only UI preferences may be stored on the device: " + key);
  assert.equal((js.match(/localStorage\./g) || []).length, 2, "localStorage is only touched by the pref helper");
  assert.match(js, /controllerchange", \(\) => \{ if \(updateAccepted/, "first service-worker install must not reload the page");
  const boot = await read("admin/theme-boot.js");
  assert.match(boot, /aura-admin-theme/);
});
