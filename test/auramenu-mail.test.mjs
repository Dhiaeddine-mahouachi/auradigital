import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFile } from 'node:fs/promises';
import app from '../src/worker-entry.js';
import { d1 } from './d1.mjs';
import { createSession, hashPassword } from '../src/security.js';
import { renderEmail, templateCatalog } from '../src/auramenu-mail.js';

const ORIGIN = 'https://auradigitalworks.com';

async function setup() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(await readFile(new URL('../migrations/0001_admin_security.sql', import.meta.url), 'utf8'));
  sqlite.exec(`CREATE TABLE auramenu_requests (id TEXT PRIMARY KEY, slug TEXT, business_name TEXT, contact_name TEXT, email TEXT, interface_language TEXT, status TEXT, payment_status TEXT, created_at TEXT);
    INSERT INTO auramenu_requests VALUES
      ('m1','cafe-lale','Café Lale','Ayşe','ayse@lale.test','tr','approved','paid','2026-11-01'),
      ('m2','beirut','Beirut Grill','Omar','omar@beirut.test','ar','approved','paid','2026-11-02'),
      ('m3','noemail','No Email','X','','en','pending','unpaid','2026-11-03'),
      ('m4','dup','Dup','Y','AYSE@lale.test','en','pending','unpaid','2026-11-04');`);
  const DB = d1(sqlite);
  const owner = crypto.randomUUID(), viewer = crypto.randomUUID();
  await DB.prepare('INSERT INTO admin_users(id,username,display_name,password_hash,role) VALUES (?,?,?,?,?)').bind(owner, 'founder', 'Founder', await hashPassword('SecureFounderPass2026!'), 'owner').run();
  await DB.prepare('INSERT INTO admin_users(id,username,display_name,password_hash,role) VALUES (?,?,?,?,?)').bind(viewer, 'viewer', 'Viewer', await hashPassword('SecureViewerPass2026!'), 'viewer').run();
  const ownerCookie = '__Host-aura_admin=' + await createSession(DB, owner);
  const viewerCookie = '__Host-aura_admin=' + await createSession(DB, viewer);
  const limiter = { limit: async () => ({ success: true }) };
  const env = { DB, TRACK_RATE_LIMITER: limiter, LOGIN_RATE_LIMITER: limiter, RESEND_API_KEY: 're_test' };
  const call = (path, method = 'GET', body, cookie = ownerCookie, extra = {}) => app.fetch(new Request(ORIGIN + path, {
    method, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)),
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extra },
  }), env, { waitUntil() {} });
  return { DB, call, viewerCookie };
}

test('renders every template in every language; Arabic is right-to-left', () => {
  for (const t of templateCatalog()) for (const lang of ['tr', 'en', 'ar', 'fr']) {
    const r = renderEmail({ templateId: t.id, lang, client: { contactName: 'Ayşe', businessName: 'Café <Lale>', slug: 'cafe-lale' } });
    assert.ok(r.subject.length > 3, `${t.id}/${lang} subject`);
    assert.match(r.html, new RegExp(`lang="${lang}"`));
    assert.ok(!r.html.includes('Café <Lale>'), 'business name is escaped');
    assert.match(r.html, /chef-buddy-(wave|celebrate|thinking)\.gif/);
  }
  assert.match(renderEmail({ templateId: 'promo', lang: 'ar' }).html, /dir="rtl"/);
  const custom = renderEmail({ templateId: 'custom', lang: 'en', content: { en: { headline: 'Hi {{business}}', body: 'Line 1\n\nLine 2', ctaLabel: 'Go', ctaUrl: 'javascript:alert(1)' } }, client: { businessName: 'Kebap' } });
  assert.match(custom.html, /Hi Kebap/);
  assert.ok(!custom.html.includes('javascript:'), 'non-https links are dropped');
});

test('admin lists clients, changes language, previews and sends each client in their language', async () => {
  const { DB, call, viewerCookie } = await setup();
  const list = await (await call('/api/admin/auramenu-mail/clients')).json();
  assert.equal(list.clients.length, 4);
  assert.equal(list.clients.find(c => c.id === 'm2').lang, 'ar');
  assert.equal(list.clients.find(c => c.id === 'm3').hasEmail, false);

  assert.equal((await call('/api/admin/auramenu-mail/clients/m1', 'PATCH', { lang: 'xx' })).status, 400);
  assert.equal((await call('/api/admin/auramenu-mail/clients/m1', 'PATCH', { lang: 'fr' }, viewerCookie)).status, 403);
  const changed = await (await call('/api/admin/auramenu-mail/clients/m1', 'PATCH', { lang: 'fr' })).json();
  assert.equal(changed.client.lang, 'fr');

  const preview = await (await call('/api/admin/auramenu-mail/preview', 'POST', { template: 'promo', lang: 'ar', menuId: 'm2' })).json();
  assert.match(preview.html, /dir="rtl"/);
  assert.match(preview.html, /Omar/);

  const sentPayloads = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://api.resend.com/emails/batch');
    const payload = JSON.parse(init.body);
    sentPayloads.push(payload);
    return new Response(JSON.stringify({ data: payload.map((_, i) => ({ id: 'em_' + i })) }), { status: 200 });
  };
  try {
    assert.equal((await call('/api/admin/auramenu-mail/send', 'POST', { template: 'promo', menuIds: ['m1'] }, viewerCookie)).status, 403);
    const res = await (await call('/api/admin/auramenu-mail/send', 'POST', { template: 'promo', menuIds: ['m1', 'm2', 'm3', 'm4'], content: { fr: { subject: 'Offre {{business}}' } } })).json();
    assert.equal(res.sent, 2);
    assert.deepEqual(res.byLang, { fr: 1, ar: 1 });
    assert.deepEqual(res.skipped.map(s => s.reason).sort(), ['duplicate_email', 'no_email']);
    const [batch] = sentPayloads;
    assert.equal(batch[0].from, 'AuraMenu <auramenu@auradigitalworks.com>');
    assert.equal(batch[0].subject, 'Offre Café Lale');
    assert.match(batch[1].html, /dir="rtl"/);
    assert.match(batch[0].headers['List-Unsubscribe'], /unsubscribe\?t=/);

    const log = await DB.prepare("SELECT COUNT(*) AS n FROM auramenu_mail_log WHERE status='sent'").first();
    assert.equal(log.n, 2);
    const history = await (await call('/api/admin/auramenu-mail/history')).json();
    assert.equal(history.batches[0].sent, 2);

    // Unsubscribe: GET only asks, POST confirms, later sends skip the client.
    const token = (await DB.prepare("SELECT unsub_token FROM auramenu_mail_prefs WHERE menu_id='m2'").first()).unsub_token;
    const page = await call('/api/auramenu-mail/unsubscribe?t=' + token, 'GET', undefined, '');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<form method="post"/);
    assert.equal((await DB.prepare("SELECT unsubscribed FROM auramenu_mail_prefs WHERE menu_id='m2'").first()).unsubscribed, 0);
    const oneClick = await call('/api/auramenu-mail/unsubscribe?one=1&t=' + token, 'POST', 'List-Unsubscribe=One-Click', '', { 'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://mail.google.com' });
    assert.equal(oneClick.status, 200);
    const again = await (await call('/api/admin/auramenu-mail/send', 'POST', { template: 'news', menuIds: ['m2'] })).json();
    assert.equal(again.sent, 0);
    assert.equal(again.skipped[0].reason, 'unsubscribed');
    assert.equal((await call('/api/auramenu-mail/unsubscribe?t=bad', 'GET', undefined, '')).status, 404);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('requires an admin session and same origin', async () => {
  const { call } = await setup();
  assert.equal((await call('/api/admin/auramenu-mail/clients', 'GET', undefined, '')).status, 401);
  assert.equal((await call('/api/admin/auramenu-mail/send', 'POST', { template: 'promo', menuIds: ['m1'] }, undefined, { Origin: 'https://evil.test' })).status, 403);
});
