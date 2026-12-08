import { MENU_IMAGE_DATA_CHARS, decodeMenuImage, mediaWriteError, queueImageMirrors, validateMenuImage } from './auramenu-media.js';
import { assertMenuTemplate, isCollectionDesign, premiumIds, menuDesignAccess, standardDesignsEnabled, normalizeItemMetadata, normalizeCategoryMetadata, menuImageEntries, normalizeMenuPresentation, getMenuPresentation } from "./auramenu-designs.js";
import { menuBilling } from './menu-billing.js';
import { ApiError, json, readJson } from './http.js';
import { getAuthenticatedAdmin, sameOrigin } from './security.js';
import { ensureMenuAccess as ensure, tokenHash as sha256, menuTokenAccess as requireToken, menuOwnerAccess, newMenuToken } from './menu-ownership.js';
import { auraMenuCustomer, linkMenuOwner, stagingMenuOrigin } from './auramenu-connect.js';
import { purgeCachedMenu } from './menu-cache.js';
import { capturePublication, ensurePublications, livePublication, publicationSummary, retainPublications, revisionColumns, revisionPresentation } from './auramenu-publications.js';

const ORIGINS = new Set([
  'https://auramenu.space',
  'https://www.auramenu.space',
  'https://auradigital.ink',
  'https://www.auradigital.ink',
  'https://auradigitalworks.com',
  'https://www.auradigitalworks.com',
  'https://app.auradigital.ink',
]);
const BODY_BYTES = 5 * 1024 * 1024;
const ACCESS_PRICE = 100;
const MAX_ACCESS_DAYS = 30;

function cors(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return {};
  const allowed = env.AURA_ENVIRONMENT === 'staging'
    ? [stagingMenuOrigin(env), env.CUSTOMER_AUTH_ORIGIN].includes(origin)
    : ORIGINS.has(origin);
  if (!allowed) return null;
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'Content-Type, X-Aura-Menu-Token',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function clean(value, max = 500) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function url(value) {
  const text = clean(value, 800);
  if (!text) return '';
  try {
    const parsed = new URL(text);
    return ['http:', 'https:'].includes(parsed.protocol) ? parsed.toString() : '';
  } catch {
    return '';
  }
}

function parse(value, fallback) {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function normalizeDays(value) {
  const days = Number(value);
  return Number.isInteger(days) && days >= 1 && days <= MAX_ACCESS_DAYS ? days : 0;
}

function active(row) {
  return Boolean(row?.access_until && Date.parse(row.access_until) > Date.now());
}

function publicMenu(row, access, billing = null) {
  return {
    id: row.id,
    slug: row.slug,
    templateId: row.template_id,
    interfaceLanguage: row.interface_language,
    menuLanguage: row.menu_language,
    businessName: row.business_name,
    tagline: row.tagline,
    description: row.description,
    address: row.address,
    businessPhone: row.business_phone,
    whatsapp: row.whatsapp,
    openingHours: row.opening_hours,
    currency: row.currency,
    categories: parse(row.categories_json, []),
    status: row.status,
    paymentStatus: row.payment_status,
    revision: row.revision,
    updatedAt: row.updated_at,
    approvedAt: row.approved_at,
    billing,
    editAccess: {
      pricePerDay: ACCESS_PRICE,
      maxDays: MAX_ACCESS_DAYS,
      requestStatus: access?.request_status || 'none',
      requestedAt: access?.requested_at || null,
      requestedDays: Number(access?.requested_days || 0),
      requestedAmount: Number(access?.requested_amount || 0),
      accessUntil: access?.access_until || null,
      paidAmount: Number(access?.paid_amount || 0),
      active: billing ? ((billing.active && row.payment_status === "paid") || (row.status === "pending" && !billing.paidUntil)) : active(access),
    },
  };
}

async function rowFor(db, id) {
  return db.prepare('SELECT * FROM auramenu_requests WHERE id = ? LIMIT 1').bind(id).first();
}

async function accessFor(db, id) {
  return db.prepare('SELECT * FROM auramenu_edit_access WHERE menu_id = ? LIMIT 1').bind(id).first();
}

function normalizeCategories(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) {
    throw new ApiError(400, '1 ile 12 kategori olmalıdır.');
  }
  let count = 0;
  let categoryCount = 0;
  const normalizeSections = (sections, depth) => sections.map((category, index) => {
    if (++categoryCount > 36) throw new ApiError(400,"Too many menu categories.");
    const name = clean(category?.name, 80);
    if (!name) throw new ApiError(400, `Kategori ${index + 1} için isim girin.`);
    const items = Array.isArray(category?.items) ? category.items : [];
    if (items.length > 20) throw new ApiError(400, 'Bir kategoride en fazla 20 ürün olabilir.');
    return {
      name,
      emoji: clean(category?.emoji, 12),
      ...normalizeCategoryMetadata(category, normalizeSections, depth),
      items: items.map((item, itemIndex) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new ApiError(400, 'Invalid menu item.');
        const itemName = clean(item?.name, 100);
        if (!itemName) throw new ApiError(400, `${name} kategorisindeki ${itemIndex + 1}. ürün adını girin.`);
        count += 1;
        return {
          name: itemName,
          description: clean(item.description, 300),
          price: clean(item.price, 40),
          imageUrl: url(item.imageUrl),
          imageData: typeof item.imageData === 'string' ? item.imageData.trim() : '',
          featured: Boolean(item.featured),
          ...normalizeItemMetadata(item),
        };
      }),
    };
  });
  const categories = normalizeSections(value,0);
  if (count < 1 || count > 100) throw new ApiError(400, 'Menüde 1 ile 100 ürün olmalıdır.');
  return categories;
}

async function replaceImages(env, id, revision, categories, origin) {
  const db = env.DB, inserts = [], images = [];
  for (const item of menuImageEntries(categories)) {
    if (!item.imageData) {
      delete item.imageData;
      continue;
    }
    const image = decodeMenuImage(item.imageData);
    delete item.imageData;
    const imageId = crypto.randomUUID();
    item.imageUrl = `${origin}/api/auramenu/images/${imageId}`;
    images.push({ id: imageId, ...image });
    inserts.push(
      db.prepare(`INSERT INTO auramenu_images (id, request_id, content_type, image_bytes)
        SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM auramenu_requests WHERE id=? AND revision=?)`)
        .bind(imageId, id, image.contentType, image.bytes, id, revision)
    );
  }
  if (inserts.length > 12) throw new ApiError(400, "At most 12 images per update.");
  await Promise.all(images.map(image => validateMenuImage(env, image)));
  return { inserts, images };
}

export async function handleAuraMenuDashboard(request, env, ctx) {
  const u = new URL(request.url);
  if (!u.pathname.startsWith('/api/auramenu/dashboard') && !u.pathname.startsWith('/api/admin/auramenu-access')) {
    return null;
  }

  await ensure(env.DB);

  const headers = cors(request, env);
  const presentationFor = row => isCollectionDesign(row.template_id) || standardDesignsEnabled(env) ? getMenuPresentation(env.DB,row.id) : {};
  const designsFor = (row,billing) => menuDesignAccess(env,{
    id:row.id,billing,pending:row.status === 'pending' && !billing?.paidUntil,paid:row.payment_status === 'paid',
  });
  const dashboardMenu = async (row,access,billing) => {
    const designAccess = designsFor(row,billing);
    return {...publicMenu(row,access,billing),...await presentationFor(row),role:access?.role || 'owner',
      canPublish: row.status === 'pending' && row.payment_status === 'paid' && billing?.active === true &&
        billing.planId !== 'onetime' && ['owner', 'manager'].includes(access?.role),
      designAccess:{standard:designAccess.standard,premium:designAccess.premium ? premiumIds : []}};
  };
  if (u.pathname.startsWith('/api/auramenu/dashboard')) {
    if (headers === null) return json({ error: 'Bu kaynaktan talep kabul edilmiyor.' }, 403);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });

    const claim = u.pathname.match(/^\/api\/auramenu\/dashboard\/([a-f0-9-]+)\/claim$/i);
    if (claim && request.method === 'POST') {
      const body = await readJson(request, 8192);
      const token = typeof body.existingToken === 'string' ? body.existingToken : '';
      const tokenRequest = new Request(request.url, { headers: { 'X-Aura-Menu-Token': token } });
      const byToken = await requireToken(tokenRequest, env.DB, claim[1]);
      const access = byToken || await menuOwnerAccess(request, env.DB, claim[1]);
      if (!access) return json({ error: 'Dashboard access denied.' }, 401, headers);
      const row = await rowFor(env.DB, claim[1]);
      if (!row) return json({ error: 'Dashboard access denied.' }, 401, headers);
      // A valid menu token + a signed-in AuraDigital account links an unowned menu to that account.
      const customer = byToken ? await auraMenuCustomer(request, env) : null;
      const owned = customer ? await linkMenuOwner(env.DB, claim[1], customer.id) : false;
      return json({ token: byToken ? token : '', owned, menu: await dashboardMenu(row,access,await menuBilling(env.DB,row.id)) }, 200, headers);
    }

    const match = u.pathname.match(/^\/api\/auramenu\/dashboard\/([a-f0-9-]+)(?:\/(access-request|publish|revisions)(?:\/([1-9][0-9]{0,14}))?)?$/i);
    if (!match) return json({ error: 'Not found.' }, 404, headers);

    const id = match[1];
    const action = match[2];
    if (match[3] && action !== 'revisions') return json({ error: 'Not found.' }, 404, headers);
    const row = await rowFor(env.DB, id);
    if (!row) return json({ error: 'Menü bulunamadı.' }, 404, headers);

    const tokenAccess = await requireToken(request, env.DB, id);
    const billing = await menuBilling(env.DB, id);
    if (!tokenAccess) {
      return json({ error: 'Dashboard access denied.' }, 401, { 'Cache-Control': 'no-store', ...headers });
    }

    if (action === 'revisions') {
      const customer = await auraMenuCustomer(request, env);
      const access = customer && await menuOwnerAccess(request, env.DB, id);
      if (!access) return json({ error: 'Account access required.' }, 403, headers);
      const db = env.DB;
      await ensurePublications(db);
      const version = match[3] && Number(match[3]);
      const privateHeaders = { ...headers, 'Cache-Control': 'no-store' };
      if (!version && request.method === 'GET') {
        const before = Number(u.searchParams.get('before') || Number.MAX_SAFE_INTEGER);
        if (!Number.isSafeInteger(before) || before < 1) throw new ApiError(400, 'Invalid revision cursor.');
        const { results } = await db.prepare(`SELECT p.revision,p.published_at,p.action,p.actor_type,p.actor_id,p.source_revision,
          c.full_name AS actor_name FROM auramenu_publications p LEFT JOIN customer_users c
          ON p.actor_type='customer' AND p.actor_id=c.id
          WHERE p.menu_id=? AND p.revision<? ORDER BY p.revision DESC LIMIT 31`).bind(id, before).all();
        return json({ revisions: results.slice(0, 30).map(publicationSummary),
          nextBefore: results.length === 31 ? results[29].revision : null }, 200, privateHeaders);
      }
      if (!version || !['GET', 'POST'].includes(request.method)) return json({ error: 'Method not allowed.' }, 405, privateHeaders);
      const snapshot = await db.prepare('SELECT * FROM auramenu_publications WHERE menu_id=? AND revision=?').bind(id, version).first();
      if (!snapshot) return json({ error: 'Revision not found.' }, 404, privateHeaders);
      const content = JSON.parse(snapshot.content_json);
      if (request.method === 'GET') {
        return json({ revision: publicationSummary(snapshot),
          menu: { ...publicMenu({ ...row, ...content, revision: version }), ...JSON.parse(snapshot.presentation_json) } }, 200, privateHeaders);
      }
      if (!['owner', 'manager'].includes(access.role)) return json({ error: 'Only an owner or manager can restore a menu.' }, 403, privateHeaders);
      const proxiedSameOrigin = request.headers.get('Sec-Fetch-Site') === 'same-origin' &&
        Boolean(request.headers.get('Origin') && headers['Access-Control-Allow-Origin']);
      if (!sameOrigin(request) && !proxiedSameOrigin) return json({ error: 'Invalid publication origin.' }, 403, privateHeaders);
      const { expectedRevision, publish } = await readJson(request, 512);
      if (publish !== true || !Number.isSafeInteger(expectedRevision)) {
        return json({ error: 'Explicit publication confirmation and the current revision are required.' }, 400, privateHeaders);
      }
      if (expectedRevision !== row.revision || row.status !== 'approved' || row.payment_status !== 'paid' || (billing && !billing.active)) {
        return json({ error: 'The public menu or subscription changed. Reload before restoring.' }, 409, privateHeaders);
      }
      assertMenuTemplate(content.template_id, { ...designsFor(row, billing), currentId: row.template_id });
      const now = new Date().toISOString();
      const [,,mutation] = await db.batch([
        capturePublication(db, id, row.revision),
        // Stage presentation changes inside the same batch. Update the row
        // only when that statement matched the current revision and access.
        db.prepare(`INSERT INTO auramenu_design_settings(menu_id,presentation_json)
          SELECT r.id, p.presentation_json FROM auramenu_requests r
          JOIN auramenu_publications p ON p.menu_id=r.id AND p.revision=?
          WHERE r.id=? AND r.revision=? AND ${livePublication}
          AND (SELECT plan_id FROM auramenu_billing WHERE menu_id=r.id) IS ?
          AND (EXISTS (SELECT 1 FROM auramenu_menu_owners WHERE menu_id=r.id AND customer_id=?)
            OR EXISTS (SELECT 1 FROM auramenu_menu_members WHERE menu_id=r.id AND customer_id=? AND role='manager'))
          ON CONFLICT(menu_id) DO UPDATE SET presentation_json=excluded.presentation_json`)
          .bind(version, id, row.revision, billing?.planId || null, customer.id, customer.id),
        db.prepare(`UPDATE auramenu_requests AS r SET ${revisionColumns.map(column => column + '=?').join(',')},
          updated_at=?, revision=revision+1 WHERE id=? AND revision=? AND changes()=1`)
          .bind(...revisionColumns.map(column => content[column]), now, id, row.revision),
        capturePublication(db, id, row.revision + 1, { action: 'restore', type: 'customer', actor: customer.id, source: version, afterUpdate: true }),
        db.prepare(`INSERT INTO auramenu_restore_audit(menu_id,revision,source_revision,actor_id,restored_at)
          SELECT ?,?,?,?,? WHERE changes()=1`).bind(id, row.revision + 1, version, customer.id, now),
        retainPublications(db, id, env),
      ]);
      if (!mutation.meta?.changes) return json({ error: 'The public menu changed. Reload before restoring.' }, 409, privateHeaders);
      await purgeCachedMenu(row.slug, u.origin);
      return json({ menu: await dashboardMenu(await rowFor(db, id), access, billing) }, 200, privateHeaders);
    }

    if (action === 'publish' && request.method === 'POST') {
      const accountAccess = await menuOwnerAccess(request, env.DB, id);
      if (!['owner', 'manager'].includes(accountAccess?.role)) {
        return json({ error: 'An owner or manager account is required to publish.' }, 403, headers);
      }
      if (row.payment_status !== 'paid' || !billing?.active || billing.planId === 'onetime' ||
          !['pending', 'approved'].includes(row.status)) {
        return json({ error: 'This menu needs an active, confirmed subscription before publishing.' }, 409, headers);
      }
      if (row.status === 'approved') return json({ menu: await dashboardMenu(row, accountAccess, billing) }, 200, headers);
      assertMenuTemplate(row.template_id, designsFor(row, billing));
      const now = new Date().toISOString();
      await ensurePublications(env.DB);
      const customer = await auraMenuCustomer(request, env);
      const update = env.DB.prepare(
        "UPDATE auramenu_requests SET status='approved', approved_at=?, updated_at=?, revision=revision+1 " +
        "WHERE id=? AND status='pending' AND payment_status='paid' AND revision=? AND EXISTS (" +
        "SELECT 1 FROM auramenu_billing WHERE menu_id=? AND plan_id=? AND paid_until>?)"
      ).bind(now, now, id, row.revision, id, billing.planId, now);
      const [result] = await env.DB.batch([update,
        capturePublication(env.DB, id, row.revision + 1, { action: 'publish', type: 'customer', actor: customer?.id, afterUpdate: true }),
        retainPublications(env.DB, id, env),
      ]);
      if (!result.meta?.changes) return json({ error: 'Menu or subscription changed. Reload before publishing.' }, 409, headers);
      await purgeCachedMenu(row.slug, u.origin);
      return json({ menu: await dashboardMenu(await rowFor(env.DB, id), accountAccess, billing) }, 200, { 'Cache-Control': 'no-store', ...headers });
    }

    if (action === 'access-request' && request.method === 'POST') {
      if (tokenAccess.role !== 'owner') return json({ error: 'Only the menu owner can manage the plan.' }, 403, headers);
      if (billing) return json({ error: 'Editing is included in your plan. Renew from the payment page.' },409,headers);
      if (active(tokenAccess)) {
        return json({ error: 'Düzenleme erişimi zaten aktif.' }, 409, { 'Cache-Control': 'no-store', ...headers });
      }
      const body = await readJson(request, 8192);
      const requestedDays = normalizeDays(body.days);
      if (!requestedDays) {
        return json({ error: `Erişim süresi 1 ile ${MAX_ACCESS_DAYS} gün arasında olmalıdır.` }, 400, {
          'Cache-Control': 'no-store',
          ...headers,
        });
      }
      const amount = requestedDays * ACCESS_PRICE;
      await env.DB.prepare(
        "UPDATE auramenu_edit_access SET " +
        "request_status='requested', requested_at=datetime('now'), requested_days=?, requested_amount=?, " +
        "paid_amount=0, access_until=NULL, updated_at=datetime('now') WHERE menu_id=?"
      ).bind(requestedDays, amount, id).run();

      return json(
        { menu: publicMenu(row, await accessFor(env.DB, id), billing), amount },
        200,
        { 'Cache-Control': 'no-store', ...headers }
      );
    }

    if (!action && request.method === 'GET') {
      return json({ menu: await dashboardMenu(row,tokenAccess,billing) }, 200, { 'Cache-Control': 'no-store', ...headers });
    }

    if (!action && request.method === 'PATCH') {
      if (!(billing ? ((billing.active && row.payment_status === "paid") || (row.status === "pending" && !billing.paidUntil)) : active(tokenAccess))) {
        return json(
          { error: `Düzenleme erişimi kilitli. Erişim ücreti günlük ${ACCESS_PRICE} TL'dir.` },
          403,
          { 'Cache-Control': 'no-store', ...headers }
        );
      }
      const submitted = await readJson(request, BODY_BYTES);
      if (submitted.expectedRevision !== undefined && submitted.expectedRevision !== row.revision) {
        return json({ error: 'The menu changed. Reload before saving.' }, 409, headers);
      }
      // Editors may change menu content only; everything else keeps its current value.
      const body = tokenAccess.role === 'editor' ? { categories: submitted.categories } : submitted;
      const contentOnly = tokenAccess.role === 'editor';
      const template = assertMenuTemplate(body.templateId ?? row.template_id,{
        ...designsFor(row,billing),currentId:row.template_id,
      });
      const categories = normalizeCategories(body.categories);
      await ensurePublications(env.DB);
      const { inserts: imageInserts, images } = await replaceImages(env, id, row.revision, categories, new URL(request.url).origin);
      const presentation = isCollectionDesign(template) && !contentOnly ? normalizeMenuPresentation(body) : null;
      const lang = ['tr', 'en', 'ar'].includes(String(body.menuLanguage))
        ? String(body.menuLanguage)
        : row.menu_language;
      const currency = ['TRY', 'EUR', 'USD', 'TND'].includes(String(body.currency))
        ? String(body.currency)
        : row.currency;

      const update = env.DB.prepare(
        "UPDATE auramenu_requests SET template_id=?, menu_language=?, business_name=?, tagline=?, description=?, " +
        "address=?, business_phone=?, whatsapp=?, opening_hours=?, currency=?, categories_json=?, " +
        "updated_at=datetime('now'), revision=revision+1 WHERE id=? AND revision=?"
      ).bind(
        template,
        lang,
        clean(body.businessName, 100) || row.business_name,
        contentOnly ? row.tagline : clean(body.tagline, 140),
        contentOnly ? row.description : clean(body.description, 600),
        contentOnly ? row.address : clean(body.address, 220),
        contentOnly ? row.business_phone : clean(body.businessPhone, 40),
        contentOnly ? row.whatsapp : clean(body.whatsapp, 40),
        contentOnly ? row.opening_hours : clean(body.openingHours, 100),
        currency,
        JSON.stringify(categories),
        id,
        row.revision
      );
      // All validation finishes before writes; D1 batch is transactional.
      const customer = await auraMenuCustomer(request, env);
      const operations = [capturePublication(env.DB, id, row.revision), ...imageInserts];
      if (presentation && Object.keys(presentation).length) {
        operations.push(revisionPresentation(env.DB, id, row.revision, JSON.stringify(presentation)));
      }
      // Images are immutable so snapshots keep their original media references.
      const result = await env.DB.batch([...operations, update,
        capturePublication(env.DB, id, row.revision + 1, {
          action: 'update', type: customer ? 'customer' : 'legacy-token', actor: customer?.id, afterUpdate: true,
        }),
        retainPublications(env.DB, id, env),
      ]).catch(mediaWriteError);
      if (!result[operations.length].meta?.changes) return json({ error: 'The menu changed. Reload before saving.' }, 409, headers);
      queueImageMirrors(ctx, env, id, images);
      const updated = await rowFor(env.DB,id);
      await purgeCachedMenu(updated?.slug || row.slug, new URL(request.url).origin);

      return json(
        { menu: await dashboardMenu(updated, { ...await accessFor(env.DB,id), role: tokenAccess.role }, billing) },
        200,
        { 'Cache-Control': 'no-store', ...headers }
      );
    }

    return json({ error: 'Method not allowed.' }, 405, headers);
  }

  const admin = await getAuthenticatedAdmin(request, env.DB);
  if (!admin) return json({ error: 'Unauthorized.' }, 401, { 'Cache-Control': 'no-store' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && admin.role === 'viewer') return json({ error: 'This account has read-only access.' }, 403);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !sameOrigin(request)) {
    return json({ error: 'Invalid request origin.' }, 403);
  }

  const adminMatch = u.pathname.match(/^\/api\/admin\/auramenu-access(?:\/([a-f0-9-]+))?$/i);
  if (!adminMatch) return json({ error: 'Not found.' }, 404);
  const id = adminMatch[1];

  if (request.method === 'GET' && !id) {
    const rows = await env.DB.prepare(
      "SELECT r.id,r.slug,r.business_name,r.status,r.updated_at," +
      "a.request_status,a.requested_at,a.requested_days,a.requested_amount,a.access_until,a.paid_amount " +
      "FROM auramenu_requests r LEFT JOIN auramenu_edit_access a ON a.menu_id=r.id " +
      "ORDER BY CASE WHEN a.request_status='requested' THEN 0 ELSE 1 END, r.created_at DESC LIMIT 100"
    ).all();

    return json({
      items: (rows.results || []).map(row => ({
        ...row,
        accessActive: Boolean(row.access_until && Date.parse(row.access_until) > Date.now()),
        pricePerDay: ACCESS_PRICE,
      })),
    }, 200, { 'Cache-Control': 'no-store' });
  }

  if (request.method === 'PATCH' && id) {
    const row = await rowFor(env.DB, id);
    if (!row) return json({ error: 'Menü bulunamadı.' }, 404);

    const body = await readJson(request, 8192);
    const currentAccess = await accessFor(env.DB, id);

    if (body.action === 'rotate-token') {
      if (admin.role !== 'owner') return json({ error: 'Owner access is required.' }, 403);
      const token = newMenuToken();
      await env.DB.prepare("INSERT INTO auramenu_edit_access (menu_id, token_hash) VALUES (?, ?) ON CONFLICT(menu_id) DO UPDATE SET token_hash=excluded.token_hash, updated_at=datetime('now')")
        .bind(id, await sha256(token)).run();
      return json({ ok: true, token });
    }

    if (body.action === 'activate') {
      const days = body.days === undefined ? (normalizeDays(currentAccess?.requested_days) || 1) : normalizeDays(body.days);
      if (!days) return json({ error: 'Invalid access duration.' }, 400);
      const amount = ACCESS_PRICE * days;
      await env.DB.prepare(
        "INSERT INTO auramenu_edit_access " +
        "(menu_id, request_status, requested_at, requested_days, requested_amount, access_until, paid_amount) " +
        "VALUES (?, 'approved', datetime('now'), ?, ?, datetime('now', ?), ?) " +
        "ON CONFLICT(menu_id) DO UPDATE SET " +
        "request_status='approved', requested_days=?, requested_amount=?, access_until=datetime('now', ?), " +
        "paid_amount=?, updated_at=datetime('now')"
      ).bind(
        id,
        days,
        amount,
        `+${days} day`,
        amount,
        days,
        amount,
        `+${days} day`,
        amount
      ).run();

      return json({ ok: true, editAccess: publicMenu(row, await accessFor(env.DB, id), await menuBilling(env.DB, id)).editAccess, amount, days }, 200, {
        'Cache-Control': 'no-store',
      });
    }

    if (body.action === 'lock') {
      await env.DB.prepare(
        "INSERT INTO auramenu_edit_access " +
        "(menu_id, request_status, requested_at, requested_days, requested_amount, access_until, paid_amount) " +
        "VALUES (?, 'none', NULL, 0, 0, NULL, 0) " +
        "ON CONFLICT(menu_id) DO UPDATE SET request_status='none', requested_at=NULL, requested_days=0, " +
        "requested_amount=0, access_until=NULL, paid_amount=0, updated_at=datetime('now')"
      ).bind(id).run();
      return json({ ok: true }, 200, { 'Cache-Control': 'no-store' });
    }

    return json({ error: 'Unknown action.' }, 400);
  }

  return json({ error: 'Method not allowed.' }, 405);
}
