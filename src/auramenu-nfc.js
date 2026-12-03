import { AURAMENU_CURRENCY, AURAMENU_NFC_PRODUCTS } from '../pricing/auramenu.js';
import { menuEntitlement } from './menu-billing.js';
import { ApiError, json, readJson } from './http.js';
import { auraMenuCustomer, stagingMenuOrigin } from './auramenu-connect.js';
import { isEmailVerified } from './customer-identity.js';
import { getMenuPresentation } from './auramenu-designs.js';
import { menuRole } from './auramenu-team.js';
import { sameOrigin } from './security.js';
import { ensureRequestDelivery, outboxStatements, deliverRequestEmails, requestFingerprint } from './request-delivery.js';

const ready = new WeakSet();
export async function ensureAuraMenuNfc(db) {
  if (ready.has(db)) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS auramenu_nfc_orders (
  request_id TEXT PRIMARY KEY REFERENCES nfc_requests(id) ON DELETE CASCADE,
  menu_id TEXT NOT NULL REFERENCES auramenu_requests(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  product_id TEXT NOT NULL,
  table_start INTEGER,
  delivery_address TEXT NOT NULL,
  fulfillment TEXT NOT NULL DEFAULT 'requested'
    CHECK (fulfillment IN ('requested','processing','shipped','delivered','cancelled')),
  UNIQUE (menu_id,request_key)
)`),
    db.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS auramenu_nfc_active_order
  ON auramenu_nfc_orders(menu_id,fingerprint) WHERE fulfillment NOT IN ('delivered','cancelled')`),
  ]);
  ready.add(db);
}

const clean = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit + 1) : '';
const statuses = ['requested', 'processing', 'shipped', 'delivered', 'cancelled'];
export const nfcOrderColumns = 'a.menu_id, a.product_id, a.table_start, a.delivery_address, a.fulfillment';
export const nfcOrderDetails = row => row?.product_id ? {
  menuId: row.menu_id, productId: row.product_id, tableStart: row.table_start,
  deliveryAddress: row.delivery_address, fulfillment: row.fulfillment,
} : null;

export function nfcFulfillmentUpdate(db, current, body, status, payment) {
  if (!current.fulfillment) {
    if (body.fulfillment !== undefined) throw new ApiError(400, 'This order does not use Studio fulfillment.');
    return null;
  }
  const next = body.fulfillment ?? (status === 'rejected' ? 'cancelled' : current.fulfillment);
  const step = statuses.indexOf(next);
  if (step < 0 || (next !== current.fulfillment && next !== 'cancelled' &&
      step !== statuses.indexOf(current.fulfillment) + 1)) {
    throw new ApiError(409, 'Choose the next fulfillment status.');
  }
  if (next !== current.fulfillment && next !== 'cancelled' && (status !== 'approved' || payment !== 'paid')) {
    throw new ApiError(409, 'Approve the paid request before fulfillment.');
  }
  if (current.fulfillment === 'delivered' && next !== 'delivered') {
    throw new ApiError(409, 'A delivered order cannot be cancelled.');
  }
  return db.prepare('UPDATE auramenu_nfc_orders SET fulfillment=? WHERE request_id=? AND changes()=1')
    .bind(next, current.id);
}

export async function handleAuraMenuNfc(request, env, ctx, menuId, cors) {
  const db = env.DB;
  const headers = { ...cors, 'Cache-Control': 'no-store' };
  const account = await auraMenuCustomer(request, env);
  if (!account || !(await isEmailVerified(db, account))) return json({ error: 'Verified account required.' }, 401, headers);
  if (await menuRole(db, menuId, account.id) !== 'owner') return json({ error: 'Menu owner access required.' }, 403, headers);
  await ensureAuraMenuNfc(db);
  if (request.method === 'GET') {
    const { results } = await db.prepare(`SELECT n.id, n.status, n.payment_status, n.quantity, n.notes, a.product_id, a.fulfillment, a.table_start
      FROM auramenu_nfc_orders a JOIN nfc_requests n ON n.id=a.request_id WHERE a.menu_id=? ORDER BY n.created_at DESC,n.rowid DESC LIMIT 50`)
      .bind(menuId).all();
    return json({ orders: results.map(row => ({
      id: row.id, status: row.status, paymentStatus: row.payment_status, fulfillment: row.fulfillment,
      quantity: row.quantity / AURAMENU_NFC_PRODUCTS.find(p => p.id === row.product_id).cards, productId: row.product_id, tableStart: row.table_start,
      total: JSON.parse(row.notes.slice('__NFC_OPTIONS__'.length).split('\n', 1)[0]).total,
    })) }, 200, headers);
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, headers);
  if (!sameOrigin(request) && !(cors['Access-Control-Allow-Origin'] && request.headers.get('Sec-Fetch-Site') === 'same-origin')) {
    return json({ error: 'Invalid request origin.' }, 403, headers);
  }
  const body = await readJson(request, 4096);
  const menu = await db.prepare(`SELECT id,slug,business_name,menu_language,status,payment_status FROM auramenu_requests WHERE id=?`)
    .bind(menuId).first();
  if (!menu) return json({ error: 'Menu unavailable.' }, 404, headers);
  const product = AURAMENU_NFC_PRODUCTS.find(entry => entry.id === body.productId);
  const requestKey = clean(body.requestKey, 50);
  const name = clean(body.contactName, 100), phone = clean(body.phone, 40);
  const city = clean(body.city, 100), address = clean(body.address, 300);
  const quantity = body.quantity, tableStart = body.tableStart, count = product?.cards * quantity;
  const reviewCard = product?.id === 'review-card';
  const invalidTable = !reviewCard && (!Number.isInteger(tableStart) || tableStart < 1 || tableStart + count - 1 > 9999);
  if (!product || !Number.isInteger(quantity) || quantity < 1 || count > 100 || invalidTable ||
      !/^[0-9a-f-]{36}$/i.test(requestKey) || !name || name.length > 100 ||
      !/^\+?[0-9 ()-]{6,40}$/.test(phone) || !city || city.length > 100 || !address || address.length > 300) {
    return json({ error: 'Check the product, quantity, table numbers and delivery information.' }, 400, headers);
  }
  const total = product.amount * quantity;
  if (body.expectedTotal !== total) return json({ error: 'Review the current price before submitting.' }, 409, headers);
  let destination = new URL('/' + encodeURIComponent(menu.slug), env.AURA_ENVIRONMENT === 'staging'
    ? stagingMenuOrigin(env) : 'https://auramenu.space').href;
  if (reviewCard) {
    destination = (await getMenuPresentation(db, menu.id))?.restaurant?.links?.review || '';
    try {
      const link = new URL(destination);
      if (link.protocol !== 'https:' || link.username || link.password ||
          !['www.google.com', 'google.com', 'g.page', 'maps.app.goo.gl'].includes(link.hostname)) throw new Error();
      destination = link.href;
    } catch {
      return json({ error: 'Save a Google review link for this restaurant first.' }, 409, headers);
    }
  } else {
    if (!(await menuEntitlement(db, menu)).live) {
      return json({ error: 'Publish this menu before requesting table cards.' }, 409, headers);
    }
    const cardUrl = new URL(destination);
    cardUrl.searchParams.set('src', 'nfc');
    destination = cardUrl.href;
  }
  const start = reviewCard ? null : tableStart;
  const fingerprint = await requestFingerprint({ product: product.id, quantity, start, name, phone, city, address, destination });
  const findDuplicate = () => db.prepare(`SELECT a.request_id,a.request_key,a.fingerprint FROM auramenu_nfc_orders a
    WHERE a.menu_id=? AND (a.request_key=? OR (a.fingerprint=? AND a.fulfillment NOT IN ('delivered','cancelled'))) LIMIT 1`)
    .bind(menuId, requestKey, fingerprint).first();
  const respondDuplicate = prior => prior.fingerprint !== fingerprint
    ? json({ error: 'This request key already has different details.' }, 409, headers)
    : json({ id: prior.request_id, duplicated: true, total }, 200, headers);
  const prior = await findDuplicate();
  if (prior) return respondDuplicate(prior);
  const limit = await env.TRACK_RATE_LIMITER.limit({ key: `auramenu-nfc:${account.id}` });
  if (!limit.success) return json({ error: 'Please wait before submitting more requests.' }, 429, headers);

  await ensureRequestDelivery(db);
  const id = crypto.randomUUID();
  const notes = '__NFC_OPTIONS__' + JSON.stringify({
    currency: AURAMENU_CURRENCY, deliveryMethod: 'delivery', unitPrice: product.amount, total,
  });
  const notification = {
    requestId: id, requestType: 'AuraMenu NFC', submittedAt: new Date().toISOString(),
    businessName: menu.business_name, contactName: name, customerEmail: account.email, phone,
    dashboardUrl: new URL('/admin/', env.CUSTOMER_AUTH_ORIGIN || 'https://auradigitalworks.com').href,
    details: [['Menu ID', menu.id], ['Product', product.id], ['Number of cards', String(count)],
      ['Table numbers', start ? `${start}–${start + count - 1}` : '—'], ['Total', `${total} TL`]],
  };
  try {
    await db.batch([
      db.prepare(`INSERT INTO nfc_requests(id,card_type,card_language,business_name,destination_url,quantity,contact_name,contact_phone,email,city,notes)
        VALUES(?,?,?,?,?,?,?,?,?,?,?)`).bind(id, reviewCard ? 'reviews' : 'menu', menu.menu_language, menu.business_name,
        destination, count, name, phone, account.email, city, notes),
      db.prepare(`INSERT INTO auramenu_nfc_orders(request_id,menu_id,request_key,fingerprint,product_id,table_start,delivery_address)
        VALUES(?,?,?,?,?,?,?)`).bind(id, menu.id, requestKey, fingerprint, product.id, start, address),
      ...outboxStatements(db, notification),
    ]);
  } catch (error) {
    const concurrent = await findDuplicate();
    if (concurrent) return respondDuplicate(concurrent);
    throw error;
  }
  ctx.waitUntil(deliverRequestEmails(env, id).catch(() => console.error('AuraMenu NFC email processing failed')));
  return json({ id, total, fulfillment: 'requested' }, 201, headers);
}
