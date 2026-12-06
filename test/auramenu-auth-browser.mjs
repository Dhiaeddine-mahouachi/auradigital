import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium, devices } from 'playwright';
import { hubFixture } from './hub-fixture.mjs';
import digital from '../src/worker-entry.js';

const menuRoot = resolve(process.env.AURAMENU_REPO || new URL('../../auramenu', import.meta.url).pathname);
const { default: edge } = await import(new URL('edge/worker.mjs', `file://${menuRoot}/`));
const fixture = await hubFixture();
const menuHost = 'auramenu.space', hubHost = 'aura.test';
const messages = [];
const password = 'fixture-branded-account-53!';
const updated = 'fixture-new-password-56!';
const email = 'new-chef@example.test';
const mime = { '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };

async function serveAsset(request) {
  const path = new URL(request.url).pathname;
  const file = resolve(menuRoot, '.' + (path === '/' ? '/index.html' : path));
  if (!file.startsWith(menuRoot + sep)) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(file), { headers: { 'Content-Type': mime[extname(file)] || 'application/octet-stream' } });
  } catch {
    return new Response(null, { status: 404 });
  }
}

const externalFetch = globalThis.fetch;
globalThis.fetch = async (target, init) => {
  if (String(target) === 'https://api.resend.com/emails') {
    messages.push(JSON.parse(init.body));
    return new Response('{}');
  }
  return externalFetch(target, init);
};
Object.assign(fixture.env, { RESEND_API_KEY: 'fixture-only', CUSTOMER_EMAIL_ENABLED: 'true' });
const execution = { waitUntil() {} };
await digital.fetch(new Request(`https://${hubHost}/api/settings`), fixture.env, execution);
const edgeEnv = { ACCOUNTS_ORIGIN: `https://${hubHost}`, ASSETS: { fetch: serveAsset }, CANONICAL_ORIGIN: `https://${menuHost}`,
  AURADIGITAL: { fetch: request => digital.fetch(request, fixture.env, execution) } };

const visited = [];
let forceUnavailable = false;
const menu = `https://${menuHost}`, hub = `https://${hubHost}`;
async function browserContext(options = {}) {
  const context = await browser.newContext({ ...options, serviceWorkers: 'block' });
  await context.route('**/*', async router => {
    const request = router.request();
    const actual = new URL(request.url());
    if (![menuHost, hubHost].includes(actual.hostname)) return router.abort();
    const headers = new Headers(await request.allHeaders());
    const forward = new Request(actual.href, { method: request.method(), headers, body: request.postDataBuffer() || undefined });
    const response = forceUnavailable && actual.pathname === '/api/auramenu/auth/capabilities'
      ? Response.json({}, { status: 503 })
      : await (actual.hostname === menuHost ? edge.fetch(forward, edgeEnv) : digital.fetch(forward, fixture.env, execution));
    visited.push({ host: actual.hostname, path: actual.pathname, resumed: actual.searchParams.has('resume'), status: response.status });
    const outputHeaders = Object.fromEntries(response.headers);
    if (response.headers.getSetCookie().length) outputHeaders['set-cookie'] = response.headers.getSetCookie().join('\n');
    if (request.isNavigationRequest() && response.status >= 300 && response.status < 400 && outputHeaders.location) {
      // Chromium forwards HTTP redirects outside Playwright's synthetic origin route.
      const target = new URL(outputHeaders.location, actual).href;
      await router.fulfill({ contentType: 'text/html', body: '<script>location.replace(' +
        JSON.stringify(target).replaceAll('<', '\\u003c') + ')</script>' });
      return;
    }
    await router.fulfill({ status: response.status, headers: outputHeaders, body: Buffer.from(await response.arrayBuffer()) });
  });
  return context;
}
const openStudio = page => page.waitForURL(url => url.hostname === menuHost && url.pathname === '/studio.html');
const signIn = async (page, identity, secret) => {
  await page.locator('#loginEmail').fill(identity);
  await page.locator('#loginPassword').fill(secret);
  await page.locator('#loginSubmit').click();
};
function emailLink(index) {
  const url = new URL(messages[index].text.match(/https:\/\/[^\s]+/)[0]);
  url.searchParams.set("lang", "en");
  return url.href;
}

let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  });
  const desktop = await browserContext();
  const page = await desktop.newPage();
  const uncaught = [];
  page.on('pageerror', error => uncaught.push(error.message));
  await page.goto(menu + '/signin.html?lang=en');
  await page.locator('#changeMode').click();
  await page.locator('#fullName').fill('Test Chef');
  await page.locator('#loginEmail').fill(email);
  await page.locator('#loginPassword').fill(password);
  await page.locator('#confirmPassword').fill(password);
  await page.locator('#acceptTerms').check();
  await page.locator('#loginSubmit').click();
  await page.waitForFunction(() => document.querySelector('#msg')?.textContent === 'Verification link sent.');
  assert.deepEqual(messages[0].to, [email]);
  await page.goto(emailLink(0));
  assert.equal(new URL(page.url()).hash, '');
  await page.locator('#verifyEmail').click();
  await openStudio(page);
  await page.locator('.st-empty').waitFor();
  assert.equal((await desktop.cookies(menu)).find(cookie => cookie.name === '__Host-auramenu_customer')?.httpOnly, true);

  // The same AuraMenu account signs into the central application.
  await page.goto(hub + '/hub/login');
  const hubSignIn = await page.evaluate(async credentials => {
    const response = await fetch('/api/customer/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
    });
    return response.status;
  }, { email, password });
  assert.equal(hubSignIn, 200);
  assert.equal((await desktop.cookies(hub)).find(cookie => cookie.name === '__Host-aura_customer')?.sameSite, 'Strict');

  // Open from AuraHub with another identity's local AuraMenu session on this browser.
  const other = await fixture.user('other@example.test', true);
  await desktop.addCookies([{ name: '__Host-auramenu_customer', value: other.token, url: menu,
    secure: true, httpOnly: true, sameSite: 'Lax' }]);
  await page.evaluate(target => { location.href = target; }, menu + '/signin.html?lang=en&from=hub');
  await openStudio(page);
  await page.locator('.st-empty').waitFor();
  assert.ok(visited.some(request => request.host === hubHost && request.path === '/api/auramenu/connect' && request.resumed));
  const session = await page.evaluate(async () => (await fetch('/api/auramenu/account/session')).json());
  assert.equal(session.user.email, email);
  await page.goto(menu + '/signin.html?lang=en');
  await openStudio(page);
  await page.locator('#logout').click();
  await page.waitForURL(url => url.pathname === '/signin.html');

  // Recover and sign in again, then expire the sessions server-side.
  await page.locator('#forgotPassword').click();
  await page.locator('#loginEmail').fill(email);
  await page.locator('#loginSubmit').click();
  await page.waitForFunction(() => document.querySelector('#msg')?.textContent.includes('reset link'));
  assert.deepEqual(messages[1].to, [email]);
  await page.goto(emailLink(1));
  await page.locator('#loginPassword').fill(updated);
  await page.locator('#confirmPassword').fill(updated);
  await page.locator('#loginSubmit').click();
  await page.waitForURL(url => !url.searchParams.has('mode'));
  await signIn(page, email, password);
  await page.waitForFunction(() => document.querySelector('#msg')?.textContent.includes('Wrong email'));
  await signIn(page, email, updated);
  await openStudio(page);
  assert.equal((await desktop.cookies(menu)).find(cookie => cookie.name === '__Host-auramenu_customer')?.expires, -1);
  await fixture.DB.prepare("UPDATE customer_sessions SET expires_at='2000-01-01 00:00:00'").run();
  await page.reload();
  await page.waitForURL(url => url.pathname === '/signin.html');
  assert.deepEqual(uncaught, []);
  await desktop.close();

  for (const [profile, locale] of [['iPhone 13', 'ar'], ['Pixel 7', 'fr'], ['Desktop Chrome', 'tr']]) {
    const context = await browserContext(devices[profile]);
    const mobile = await context.newPage();
    await mobile.goto(menu + '/signin.html?lang=' + locale);
    assert.equal(await mobile.locator('html').getAttribute('lang'), locale);
    assert.equal(await mobile.locator('html').getAttribute('dir'), locale === 'ar' ? 'rtl' : 'ltr');
    assert.equal(await mobile.locator('#loginEmail').isVisible(), true);
    assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await mobile.locator('#showPass').click();
    assert.equal(await mobile.locator('#loginPassword').getAttribute('type'), 'text');
    if (locale !== 'tr') {
      await signIn(mobile, email, updated);
      await openStudio(mobile);
    }
    await context.close();
  }

  const failure = await browserContext();
  const down = await failure.newPage();
  forceUnavailable = true;
  await down.goto(menu + '/signin.html?lang=en');
  await down.locator('#retryAuth').waitFor();
  assert.equal(await down.locator('#loginEmail').isVisible(), true);
  forceUnavailable = false;
  await down.locator('#retryAuth').click();
  await down.waitForFunction(() => !document.querySelector('#loginSubmit').disabled);
  console.log('Passed Chromium integration: registration, email verification, shared Hub credentials, cross-origin account switch, Studio, reset, invalid credentials, expiry, locale and viewport matrix, and API failure recovery.');
} finally {
  await browser?.close();
  fixture.sqlite.close();
  globalThis.fetch = externalFetch;
}
