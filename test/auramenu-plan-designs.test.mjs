import test from 'node:test';
import { menuSession } from './menu-session.mjs';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import app from '../src/worker-entry.js';
import { d1 } from './d1.mjs';
import { AURAMENU_NFC_PRODUCTS, OFFERED_MENU_PLANS } from '../pricing/auramenu.js';
import { catalogue } from '../pricing/catalogue.js';
import { menuDesignAccess } from '../src/auramenu-designs.js';

test('design access follows the plan: Standard/Annual → standard only, Premium → premium only', async (t) => {
  const env0 = { AURAMENU_STANDARD_ENABLED: 'true', AURAMENU_PREMIUM_ENABLED: 'true' };
  assert.deepEqual(menuDesignAccess(env0, { planId: 'starter' }), { standard: true, premium: false });
  assert.deepEqual(menuDesignAccess(env0, { planId: 'annual' }), { standard: true, premium: false });
  assert.deepEqual(menuDesignAccess(env0, { planId: 'pro' }), { standard: false, premium: true });
  assert.deepEqual(menuDesignAccess(env0, { billing: { planId: 'pro', active: true } }), { standard: false, premium: true });

  const sqlite = new DatabaseSync(':memory:'); t.after(() => sqlite.close());
  const DB = d1(sqlite), limiter = { limit: async () => ({ success: true }) };
  const env = { DB, TRACK_RATE_LIMITER: limiter, LOGIN_RATE_LIMITER: limiter, ...env0 };
  const call = (path, method = 'GET', body, headers = {}) => app.fetch(new Request('https://auradigitalworks.com' + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body), headers: { Origin: 'https://auradigitalworks.com', 'Content-Type': 'application/json', ...headers },
  }), env, { waitUntil() {} });
  assert.equal((await call('/api/settings')).status, 200);
  sqlite.exec(await readFile(new URL('../migrations/0041_auramenu_design_settings.sql', import.meta.url), 'utf8'));
  const prices = await (await call('/api/auramenu/pricing')).json();
  assert.deepEqual(prices.plans, OFFERED_MENU_PLANS);
  assert.deepEqual(prices.nfcProducts, AURAMENU_NFC_PRODUCTS);
  assert.deepEqual(prices.plans.map(p => p.amount), [399, 599, 2500]);
  assert.deepEqual(prices.nfcProducts.map(p => p.amount), [600, 200, 1500]);
  assert.deepEqual(catalogue.other.filter(p => p.name.startsWith('AuraMenu ') && !p.from).map(p => p.price),
    prices.plans.map(p => p.amount));
  assert.deepEqual(menuDesignAccess({ ...env0, AURAMENU_ANNUAL_PREMIUM_MENU_IDS: 'authorized' }, {
    id: 'authorized', paid: true, billing: { planId: 'annual', active: true },
  }), { standard: true, premium: true });
  const base = { businessName: 'Cafe', contactName: 'A', contactPhone: '111', categories: [{ name: 'Food', items: [{ name: 'Bread', price: '80' }] }] };
  const quoteSession = await menuSession(DB);
  const wrongQuote = await call('/api/auramenu/requests', 'POST', { ...base, templateId: 'std-01', expectedAmount: 1 },
    { Cookie: quoteSession.Cookie });
  assert.equal(wrongQuote.status, 409);
  let n = 0; const make = async (planId, templateId) => call('/api/auramenu/requests', 'POST', { ...base, slug: 'cafe-' + (++n), contactPhone: '5550' + n, planId, templateId }, { Cookie: (await menuSession(DB)).Cookie });
  assert.equal((await make('starter', 'pre-16')).status, 403);
  assert.equal((await make('annual', 'pre-20')).status, 403);
  assert.equal((await make('pro', 'std-01')).status, 403);
  assert.equal((await make('starter', 'std-01')).status, 201);
  assert.equal((await make('annual', 'std-09')).status, 201);
  const pro = await make('pro', 'pre-16');
  assert.equal(pro.status, 201);
  // A pending Premium menu may switch between premium designs but not to a standard one.
  const { request, token } = await pro.json();
  const owner = { 'X-Aura-Menu-Token': token }, dash = '/api/auramenu/dashboard/' + request.id;
  const save = templateId => call(dash, 'PATCH', { templateId, categories: base.categories }, owner);
  assert.equal((await save('std-02')).status, 403);
  assert.equal((await save('pre-21')).status, 200);
  const access = (await (await call(dash, 'GET', undefined, owner)).json()).menu.designAccess;
  assert.equal(access.standard, false); assert.ok(access.premium.includes('pre-21'));
  for (const planId of ['starter', 'annual']) {
    const created = await make(planId, 'std-01');
    assert.equal(created.status, 201);
    const { request: standard, token: standardToken } = await created.json();
    env.AURAMENU_PREMIUM_MENU_IDS = standard.id;
    const path = '/api/auramenu/dashboard/' + standard.id;
    const headers = { 'X-Aura-Menu-Token': standardToken };
    assert.deepEqual((await (await call(path, 'GET', undefined, headers)).json()).menu.designAccess.premium, []);
    assert.equal((await call(path, 'PATCH', { templateId: 'pre-16', categories: base.categories }, headers)).status, 403);
  }
});
