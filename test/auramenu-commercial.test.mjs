import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import app from '../src/worker-entry.js';
import { createSession } from '../src/security.js';
import { d1 } from './d1.mjs';
import { menuSession } from './menu-session.mjs';

test('NFC fulfillment, authoritative order quotes and tenant analytics use the restaurant menu', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const db = d1(sqlite), limiter = { limit: async () => ({ success: true }) };
  const env = { DB: db, TRACK_RATE_LIMITER: limiter, LOGIN_RATE_LIMITER: limiter, AURAMENU_STANDARD_ENABLED: 'true' };
  const origin = 'https://auradigitalworks.com';
  const pending = [];
  const call = (path, method = 'GET', body, headers = {}) => app.fetch(new Request(origin + path, {
    method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, { waitUntil(promise) { pending.push(promise); } });
  assert.equal((await call('/api/settings')).status, 200);
  for (const migration of ['0041_auramenu_design_settings.sql', '0044_auramenu_restore_audit.sql', '0045_auramenu_nfc_orders.sql', '0046_auramenu_analytics.sql']) {
    sqlite.exec(await readFile(new URL('../migrations/' + migration, import.meta.url), 'utf8'));
  }
  const owner = await menuSession(db), outsider = await menuSession(db);
  const created = await call('/api/auramenu/register', 'POST', { planId: 'starter', templateId: 'std-01',
    businessName: 'Test Bistro', contactPhone: '5555555555', slug: 'test-bistro', whatsapp: '+90 555 555 5555',
    categories: [{ name: 'Food', items: [
      { name: '=Soup', price: '90', translations: { name: { fr: 'Soupe' }, description: { fr: 'Avec du pain' } }, variants: [{ name: { en: 'Large', ar: 'كبير' }, price: '110' }],
        extras: [{ name: { en: 'Bread', ar: 'خبز' }, price: '12.50' }] },
      { name: 'Fish', price: '120', available: false },
    ], subcategories: [{ id: 'breakfast', name: 'Breakfast', items: [{ id: 'toast', name: 'Toast', price: '80.5' }] }] }],
  }, owner);
  assert.equal(created.status, 201);
  const { request: { id } } = await created.json();
  const ownerBase = `/api/auramenu/account/menus/${id}`;
  const publicBase = '/api/auramenu/sites/test-bistro';
  const quotePath = publicBase + '/order-quote';
  const eventPath = publicBase + '/analytics';
  sqlite.exec("INSERT INTO admin_users(id,username,display_name,password_hash,role) VALUES ('admin','admin','Admin','test','owner')");
  const admin = { Cookie: '__Host-aura_admin=' + await createSession(db, 'admin') };
  const publish = await call('/api/admin/auramenu/' + id, 'PATCH', { status: 'approved', paymentStatus: 'paid' }, admin);
  assert.equal(publish.status, 200);
  const { menu } = await (await call(publicBase)).json();
  assert.equal(menu.categories[0].subcategories[0].items[0].id, 'toast');
  const french = menu.categories[0].items[0].translations;
  assert.deepEqual(french, { name: { fr: 'Soupe' }, description: { fr: 'Avec du pain' } });

  const quote = { revision: menu.revision, language: 'ar', mode: 'dine-in', table: '12',
    notes: 'بلا ملح', lines: [{ id: 'c0-0', variant: 0, extras: [0], quantity: 2, price: 1 }] };
  const nested = await call(quotePath, 'POST', { ...quote, lines: [{ id: 'c0.0-0', variant: null, extras: [], quantity: 2 }] });
  assert.equal(nested.status, 200);
  assert.deepEqual((await nested.json()).totals, [{ currency: 'TRY', amount: 161 }]);
  const checked = await call(quotePath, 'POST', quote);
  assert.equal(checked.status, 200);
  const response = await checked.json();
  assert.deepEqual(response.totals, [{ currency: 'TRY', amount: 245 }]);
  const url = new URL(response.url);
  assert.equal(url.pathname, '/905555555555');
  assert.match(url.searchParams.get('text'), /الطاولة: 12/);
  assert.match(url.searchParams.get('text'), /كبير، خبز|كبير, خبز/);
  assert.match(url.searchParams.get('text'), /بلا ملح/);
  assert.equal((await call(quotePath, 'POST', { ...quote, revision: 0 })).status, 409);
  assert.equal((await call(quotePath, 'POST', { ...quote, lines: [{ ...quote.lines[0], id: 'c0-1' }] })).status, 409);
  assert.equal((await call(quotePath, 'POST', { ...quote, lines: [{ ...quote.lines[0], extras: [0, 0] }] })).status, 400);
  const takeaway = await (await call(quotePath, 'POST', { ...quote, mode: 'takeaway', language: 'en' })).json();
  assert.match(new URL(takeaway.url).searchParams.get('text'), /Takeaway/);
  assert.doesNotMatch(new URL(takeaway.url).searchParams.get('text'), /Table: 12/);

  const draftOrder = { requestKey: crypto.randomUUID(), productId: 'table-pack', quantity: 2, tableStart: 11,
    expectedTotal: 3000, contactName: 'Test Owner', phone: '555 555 5555', city: 'Istanbul', address: 'Test Street 12' };
  assert.equal((await call(ownerBase + '/nfc', 'GET', undefined, outsider)).status, 403);
  assert.equal((await call(ownerBase + '/nfc', 'POST', { ...draftOrder, expectedTotal: 1 }, owner)).status, 409);
  const placed = await call(ownerBase + '/nfc', 'POST', draftOrder, owner);
  assert.equal(placed.status, 201);
  const order = await placed.json();
  assert.equal((await (await call(ownerBase + '/nfc', 'POST', { ...draftOrder, requestKey: crypto.randomUUID() }, owner)).json()).id, order.id);
  assert.equal((await call(ownerBase + '/nfc', 'POST', { ...draftOrder, address: 'Different Address 23' }, owner)).status, 409);
  const adminOrder = '/api/admin/nfc/' + order.id;
  assert.equal((await call(adminOrder, 'PATCH', { fulfillment: 'delivered' }, admin)).status, 409);
  assert.equal((await call(adminOrder, 'PATCH', { status: 'approved', paymentStatus: 'paid' }, admin)).status, 200);
  for (const fulfillment of ['processing', 'shipped', 'delivered']) {
    assert.equal((await call(adminOrder, 'PATCH', { fulfillment }, admin)).status, 200);
  }
  const audit = (await (await call('/api/admin/nfc', 'GET', undefined, admin)).json()).requests.find(row => row.id === order.id);
  assert.deepEqual(audit.studioOrder, { menuId: id, productId: 'table-pack', tableStart: 11,
    deliveryAddress: 'Test Street 12', fulfillment: 'delivered' });
  assert.equal(audit.quantity, 20);
  assert.equal(audit.total, 3000);
  assert.match(audit.destinationUrl, /src=nfc/);
  const list = (await (await call(ownerBase + '/nfc', 'GET', undefined, owner)).json()).orders;
  assert.equal(list[0].quantity, 2);
  assert.equal(list[0].fulfillment, 'delivered');
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM request_email_outbox WHERE request_id=?').get(order.id).n, 2);

  for (const [event, source, item] of [['view','qr'], ['view','nfc'], ['product','qr','c0-0'], ['whatsapp','qr']]) {
    assert.equal((await call(eventPath, 'POST', { event, source, item, device: 'mobile', lang: 'ar', table: '12' })).status, 204);
  }
  const reportPath = ownerBase + '/analytics';
  assert.equal((await call(reportPath, 'GET', undefined, outsider)).status, 403);
  const stats = await (await call(reportPath, 'GET', undefined, owner)).json();
  assert.deepEqual(Object.fromEntries(stats.summary.map(row => [row.label, row.count])), { view: 2, product: 1, whatsapp: 1 });
  assert.equal(stats.table[0].label, '12');
  const csv = await (await call(reportPath + '?format=csv', 'GET', undefined, owner)).text();
  assert.match(csv, /'=Soup/);
  assert.equal((await call(reportPath + '?from=2026-02-30', 'GET', undefined, owner)).status, 400);
  assert.equal((await call(reportPath, 'POST', { retentionDays: 0 }, owner)).status, 200);
  assert.equal((await call(eventPath, 'POST', { event: 'view' })).status, 204);
  assert.equal((await (await call(reportPath, 'GET', undefined, owner)).json()).summary.length, 0);
  await Promise.allSettled(pending);
});
