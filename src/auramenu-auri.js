import { ApiError, json, readJson } from './http.js';
import { auraMenuCustomer } from './auramenu-connect.js';
import { isEmailVerified, randomToken } from './customer-identity.js';
import { tokenHash } from './menu-ownership.js';
import { menuRole } from './auramenu-team.js';
import { accessGuard, authorize } from './business-hub.js';
import { sameOrigin } from './security.js';
import { ensurePublications, capturePublication, retainPublications } from './auramenu-publications.js';
import { purgeCachedMenu } from './menu-cache.js';

const editable = `EXISTS (
  SELECT 1 FROM auramenu_billing b WHERE b.menu_id=r.id AND
  ((r.status='pending' AND b.paid_until IS NULL) OR (r.payment_status='paid' AND julianday(b.paid_until)>julianday('now')))
) OR (NOT EXISTS (SELECT 1 FROM auramenu_billing b WHERE b.menu_id=r.id) AND EXISTS (
  SELECT 1 FROM auramenu_edit_access a WHERE a.menu_id=r.id AND julianday(a.access_until)>julianday('now')
))`;
const menuAccess = `(
  EXISTS (SELECT 1 FROM auramenu_menu_owners o WHERE o.menu_id=r.id AND o.customer_id=?)
  OR EXISTS (SELECT 1 FROM auramenu_menu_members m WHERE m.menu_id=r.id AND m.customer_id=?)
) AND EXISTS (SELECT 1 FROM customer_users u JOIN customer_verified_emails v ON u.id=v.customer_id
  WHERE u.id=? AND u.active=1 AND v.email=u.email COLLATE NOCASE)`;

async function permittedMenu(db, user, menuId) {
  if (!await menuRole(db, menuId, user.id)) throw new ApiError(404, 'Menu not found.');
  const row = await db.prepare(`SELECT r.id,r.slug,r.revision,r.categories_json,w.organization_id,(${editable}) AS editable
    FROM auramenu_requests r LEFT JOIN workspace_auramenu_menus w ON w.menu_id=r.id WHERE r.id=?`).bind(menuId).first();
  if (!row) throw new ApiError(404, 'Menu not found.');
  if (row.organization_id) await authorize(db, row.organization_id, user, 'workspace:read');
  if (!row.editable) throw new ApiError(403, 'This menu cannot be edited.');
  return row;
}

function changeFor(categories, body) {
  if (!Number.isSafeInteger(body.category) || body.category < 0 ||
      !Number.isSafeInteger(body.item) || body.item < 0) throw new ApiError(400, 'Choose a dish.');
  const item = categories[body.category]?.items?.[body.item];
  if (!item) throw new ApiError(400, 'Choose a dish.');
  const key = body.action === 'price' ? 'price' : body.action === 'availability' ? 'available' : null;
  const next = body.value;
  if (!key || (key === 'price' && (typeof next !== 'string' || !/^\d{1,7}(?:[.,]\d{1,3})?$/.test(next))) ||
      (key === 'available' && ![true,false,'limited'].includes(next))) throw new ApiError(400, 'Invalid dish change.');
  if (key === 'price' && item.discountPrice) throw new ApiError(409, 'Edit discounted prices in the menu editor.');
  const previous = item[key] ?? (key === 'available' ? true : '');
  if (String(previous) === String(next)) throw new ApiError(409, 'The dish already has this value.');
  item[key] = next;
  return { action: body.action, key, previous, next, product: item.name, category: body.category, item: body.item };
}

export async function handleAuraMenuAuri(request, env, menuId, action, cors) {
  const headers = { ...cors, 'Cache-Control': 'no-store' };
  const user = await auraMenuCustomer(request, env);
  if (!user || !await isEmailVerified(env.DB, user)) return json({ error: 'Verified account required.' }, 401, headers);
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405, headers);
  if (!sameOrigin(request) && !(cors['Access-Control-Allow-Origin'] && request.headers.get('Sec-Fetch-Site') === 'same-origin')) {
    return json({ error: 'Invalid request origin.' }, 403, headers);
  }
  const db = env.DB, row = await permittedMenu(db, user, menuId);
  const body = await readJson(request, 1600);
  const now = Date.now();
  if (action === 'preview') {
    if (body.revision !== row.revision) throw new ApiError(409, 'Reload the menu before preparing a change.');
    const change = changeFor(JSON.parse(row.categories_json), body);
    const id = crypto.randomUUID(), token = randomToken();
    await db.batch([
      db.prepare('DELETE FROM auramenu_auri_proposals WHERE actor_id=? AND menu_id=?').bind(user.id, menuId),
      db.prepare(`INSERT INTO auramenu_auri_proposals(id,token_hash,menu_id,actor_id,revision,patch_json,expires_at)
        VALUES(?,?,?,?,?,?,?)`).bind(id, await tokenHash(token), menuId, user.id, row.revision,
        JSON.stringify(change), now + 300000),
    ]);
    return json({ token, change: { product: change.product, previous: change.previous, next: change.next } }, 200, headers);
  }
  if (body.confirm !== true || typeof body.token !== 'string' || !/^[A-Za-z0-9_-]{30,128}$/.test(body.token)) {
    throw new ApiError(400, 'Explicit confirmation is required.');
  }
  const proposal = await db.prepare(`SELECT id,revision,patch_json FROM auramenu_auri_proposals
    WHERE token_hash=? AND menu_id=? AND actor_id=? AND expires_at>?`)
    .bind(await tokenHash(body.token), menuId, user.id, now).first();
  if (!proposal || proposal.revision !== row.revision) throw new ApiError(409, 'Prepare a new change before confirming.');
  const patch = JSON.parse(proposal.patch_json);
  const categories = JSON.parse(row.categories_json);
  changeFor(categories, { ...patch, value: patch.next });
  const workspaceAccess = row.organization_id ? accessGuard(db, row.organization_id, user) : { sql: '1=1', args: [] };
  await ensurePublications(db);
  const [, update] = await db.batch([
    capturePublication(db, menuId, row.revision),
    db.prepare(`UPDATE auramenu_requests AS r SET categories_json=?,revision=revision+1,updated_at=datetime('now')
      WHERE r.id=? AND r.revision=? AND (${editable}) AND ${menuAccess}
        AND (SELECT organization_id FROM workspace_auramenu_menus WHERE menu_id=r.id) IS ?
        AND ${workspaceAccess.sql}
        AND EXISTS (SELECT 1 FROM auramenu_auri_proposals WHERE id=? AND actor_id=? AND expires_at>?)`)
      .bind(JSON.stringify(categories), menuId, row.revision, user.id, user.id, user.id,
        row.organization_id, ...workspaceAccess.args, proposal.id, user.id, Date.now()),
    db.prepare(`INSERT INTO auramenu_auri_audit(proposal_id,menu_id,actor_id,revision,action,product,old_value,new_value)
      SELECT ?,?,?,?,?,?,?,? WHERE changes()=1`)
      .bind(proposal.id, menuId, user.id, row.revision + 1, patch.action, patch.product,
        String(patch.previous), String(patch.next)),
    capturePublication(db, menuId, row.revision + 1, { action: 'update', type: 'customer', actor: user.id, afterUpdate: true }),
    db.prepare('DELETE FROM auramenu_auri_proposals WHERE id=? AND EXISTS (SELECT 1 FROM auramenu_auri_audit WHERE proposal_id=?)')
      .bind(proposal.id, proposal.id),
    retainPublications(db, menuId, env),
  ]);
  if (!update.meta?.changes) throw new ApiError(409, 'The menu or your access changed. Prepare a new proposal.');
  await purgeCachedMenu(row.slug, new URL(request.url).origin);
  return json({ revision: row.revision + 1 }, 200, headers);
}
