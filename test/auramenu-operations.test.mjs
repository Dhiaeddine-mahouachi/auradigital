import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import app from '../src/worker-entry.js';
import { secureResponse } from '../src/security-policy.js';
import { deliverPublicationAlerts, menuOperationalHealth } from '../src/auramenu-monitoring.js';
import { createSession } from '../src/security.js';
import { d1 } from './d1.mjs';
import { menuSession } from './menu-session.mjs';

test('Auri changes require confirmation, current permissions, and atomic audit', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  const DB = d1(sqlite), limiter = { limit: async () => ({ success: true }) };
  const env = { DB, AURAMENU_STANDARD_ENABLED: 'true', TRACK_RATE_LIMITER: limiter, LOGIN_RATE_LIMITER: limiter };
  const origin = 'https://auradigitalworks.com';
  const jobs = [];
  const call = (path, method = 'GET', body, headers = {}) => app.fetch(new Request(origin + path, {
    method, headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, { waitUntil(job) { jobs.push(job); } });
  assert.equal((await call('/api/settings')).status, 200);
  for (const file of ['0028_growth_os.sql', '0041_auramenu_design_settings.sql', '0042_workspace_auramenu_links.sql', '0049_auramenu_auri_actions.sql']) {
    sqlite.exec(await readFile(new URL('../migrations/' + file, import.meta.url), 'utf8'));
  }
  const owner = await menuSession(DB), outsider = await menuSession(DB), editor = await menuSession(DB);
  const create = await call('/api/auramenu/register', 'POST', { planId: 'starter', templateId: 'std-01',
    businessName: 'Auri Fixture', contactPhone: '5555555555', slug: 'auri-fixture',
    categories: [{ name: 'Food', items: [{ name: 'Bread', price: '85', translations: { name: { fr: 'Pain' } } }] }],
  }, owner);
  assert.equal(create.status, 201);
  const { request: { id } } = await create.json();
  const root = `/api/auramenu/account/menus/${id}/auri/`, dash = `/api/auramenu/dashboard/${id}`;
  const current = () => sqlite.prepare('SELECT * FROM auramenu_requests WHERE id=?').get(id);
  const bread = () => JSON.parse(current().categories_json)[0].items[0];
  const draft = { category: 0, item: 0, action: 'price', value: '90', revision: current().revision };
  assert.equal((await call(root + 'preview', 'POST', draft, outsider)).status, 404);
  const selected = await (await call(root + 'preview', 'POST', draft, owner)).json();
  assert.deepEqual(selected.change, { product: 'Bread', previous: '85', next: '90' });
  assert.equal(bread().price, '85');
  assert.equal((await call(root + 'confirm', 'POST', { token: selected.token }, owner)).status, 400);
  assert.equal((await call(root + 'confirm', 'POST', { token: selected.token, confirm: true }, outsider)).status, 404);
  const applied = await call(root + 'confirm', 'POST', { token: selected.token, confirm: true }, owner);
  assert.equal(applied.status, 200);
  assert.equal(bread().price, '90');
  assert.deepEqual(bread().translations.name, { fr: 'Pain' });
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM auramenu_auri_audit WHERE actor_id=?').get(owner.id).n, 1);
  assert.equal((await call(root + 'confirm', 'POST', { token: selected.token, confirm: true }, owner)).status, 409);

  sqlite.prepare("INSERT INTO auramenu_menu_members(menu_id,customer_id,role,added_by) VALUES (?,?,'editor',?)").run(id, editor.id, owner.id);
  const availability = { ...draft, revision: current().revision, action: 'availability', value: false };
  const editorPreview = await (await call(root + 'preview', 'POST', availability, editor)).json();
  assert.ok(editorPreview.token);
  sqlite.prepare('DELETE FROM auramenu_menu_members WHERE menu_id=? AND customer_id=?').run(id, editor.id);
  assert.equal((await call(root + 'confirm', 'POST', { token: editorPreview.token, confirm: true }, editor)).status, 404);
  const ownerPreview = await (await call(root + 'preview', 'POST', availability, owner)).json();
  assert.equal((await call(dash, 'PATCH', { expectedRevision: current().revision,
    categories: [{ name: 'Food', items: [{ name: 'Bread', price: '105' }] }],
  }, owner)).status, 200);
  assert.equal((await call(root + 'confirm', 'POST', { token: ownerPreview.token, confirm: true }, owner)).status, 409);
  assert.equal(bread().price, '105');
  assert.notEqual(bread().available, false);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM auramenu_auri_audit').get().n, 1);

  // Being a menu owner alone does not grant access to a linked foreign workspace.
  const org = crypto.randomUUID();
  sqlite.prepare('INSERT INTO organizations(id,owner_id,name) VALUES(?,?,?)').run(org, outsider.id, 'Fixture Workspace');
  sqlite.prepare('INSERT INTO workspace_auramenu_menus(menu_id,organization_id) VALUES(?,?)').run(id, org);
  assert.equal((await call(root + 'preview', 'POST', { ...availability, revision: current().revision }, owner)).status, 404);
  await Promise.allSettled(jobs);
});

test('publication monitoring queues once, retries, delivers and reports only operational data', async t => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec('CREATE TABLE auramenu_requests(id TEXT);');
  const DB = d1(sqlite), env = { DB,
    AURAMENU_ALERT_WEBHOOK_URL: 'https://example.test/alerts', AURAMENU_ALERT_WEBHOOK_TOKEN: 'fixture',
  };
  const jobs = [], ctx = { waitUntil: job => jobs.push(job) };
  const failed = new Request('https://auramenu.space/api/auramenu/dashboard/test/publish?hidden=contact', { method: 'POST' });
  secureResponse(new Response(null, { status: 503 }), failed, env, ctx);
  secureResponse(new Response(null, { status: 503 }), failed, env, ctx);
  secureResponse(new Response(null, { status: 409 }), failed, env, ctx);
  await Promise.all(jobs);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM auramenu_alerts').get().n, 1);
  assert.equal((await (await menuOperationalHealth(env, true)).json()).pendingAlerts, 1);

  const calls = [];
  await deliverPublicationAlerts(env, async (url, options) => {
    calls.push({ id: options.headers['Idempotency-Key'], body: options.body });
    assert.equal(url.origin, 'https://example.test');
    assert.equal(options.redirect, 'manual');
    return new Response(null, { status: 500 });
  });
  await deliverPublicationAlerts(env, async () => { throw new Error('No immediate retry'); });
  assert.equal(calls.length, 1);
  sqlite.exec('UPDATE auramenu_alerts SET next_at=0');
  await deliverPublicationAlerts(env, async (url, options) => {
    assert.equal(options.headers['Idempotency-Key'], calls[0].id);
    assert.doesNotMatch(options.body, /hidden|contact|\/test\/publish/);
    return new Response(null, { status: 204 });
  });
  const health = await (await menuOperationalHealth(env, true)).json();
  assert.equal(health.pendingAlerts, 0);
  assert.ok(health.lastDeliveredAt > 0);
  assert.deepEqual(await (await menuOperationalHealth(env)).json(), { status: 'ok' });
});
