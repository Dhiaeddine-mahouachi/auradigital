import { ApiError } from './http.js';

export const MENU_IMAGE_BYTES = 280 * 1024;
export const MENU_IMAGE_DATA_CHARS = Math.ceil((MENU_IMAGE_BYTES * 4) / 3) + 64;
export const MENU_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

function hasBytes(bytes, expected, offset = 0) {
  return expected.every((byte, index) => bytes[offset + index] === byte);
}

export function validImageSignature(bytes, type) {
  if (type === 'image/jpeg') return hasBytes(bytes, [0xff, 0xd8, 0xff]);
  if (type === 'image/png') return hasBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (type === 'image/webp') return hasBytes(bytes, [82, 73, 70, 70]) && hasBytes(bytes, [87, 69, 66, 80], 8);
  if (type !== 'image/avif' || bytes.length < 16 || !hasBytes(bytes, [102, 116, 121, 112], 4)) return false;
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (size < 16 || size > bytes.length) return false;
  for (let offset = 8; offset + 4 <= size; offset += 4) {
    if (offset === 12) continue; // Minor version, not a brand.
    if (hasBytes(bytes, [97, 118, 105, 102], offset) || hasBytes(bytes, [97, 118, 105, 115], offset)) return true;
  }
  return false;
}

export function decodeMenuImage(value) {
  const text = String(value || '').trim();
  if (text.length > MENU_IMAGE_DATA_CHARS) throw new ApiError(413, 'Image is too large.');
  const match = /^data:(image\/(?:jpeg|png|webp|avif));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(text);
  if (!match || match[2].length % 4 !== 0) throw new ApiError(400, 'Choose a valid JPEG, PNG, WebP or AVIF image.');
  let binary;
  try {
    binary = atob(match[2]);
  } catch {
    throw new ApiError(400, 'Invalid image data.');
  }
  if (binary.length > MENU_IMAGE_BYTES) throw new ApiError(413, 'Image is too large.');
  const bytes = Uint8Array.from(binary, byte => byte.charCodeAt(0));
  const contentType = match[1].toLowerCase();
  if (!validImageSignature(bytes, contentType)) throw new ApiError(400, 'Invalid image signature.');
  return { contentType, bytes: bytes.buffer };
}

export function legacyImageBytes(data) {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  if (Array.isArray(data)) return Uint8Array.from(data).buffer;
  return null;
}

function objectKey(menuId, imageId) {
  if (!/^[0-9a-f-]{36}$/i.test(menuId) || !/^[0-9a-f-]{36}$/i.test(imageId)) return null;
  return `auramenu/v1/${menuId}/${imageId}`;
}

async function digest(bytes) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
    .map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function mediaWriteError(error) {
  if (String(error?.message).includes('auramenu_image_quota_exceeded')) {
    throw new ApiError(413, 'This menu has reached its image storage quota.');
  }
  throw error;
}

export async function mirrorMenuImage(env, row) {
  const key = objectKey(row.menu_id, row.id);
  const bytes = legacyImageBytes(row.image_bytes);
  if (!env.AURAMENU_MEDIA || !key || !bytes || !validImageSignature(new Uint8Array(bytes), row.content_type)) return false;
  const sha256 = await digest(bytes);
  await env.AURAMENU_MEDIA.put(key, bytes, {
    sha256, httpMetadata: { contentType: row.content_type }, customMetadata: { sha256 },
  });
  const verified = await env.AURAMENU_MEDIA.get(key);
  if (!verified || verified.size !== bytes.byteLength || verified.httpMetadata?.contentType !== row.content_type ||
      await digest(await verified.arrayBuffer()) !== sha256) return false;
  if (env.DB) await env.DB.prepare(`INSERT INTO auramenu_media_verifications(image_id,sha256) VALUES(?,?)
    ON CONFLICT(image_id) DO UPDATE SET sha256=excluded.sha256,verified_at=datetime('now')`).bind(row.id, sha256).run();
  return true;
}

export async function validateMenuImage(env, image) {
  if (!env.AURAMENU_IMAGES?.info) return image;
  try {
    const info = await env.AURAMENU_IMAGES.info(new Blob([image.bytes]).stream());
    if (info.format !== image.contentType || !Number.isSafeInteger(info.width) || !Number.isSafeInteger(info.height) ||
        info.width < 1 || info.height < 1 || info.width * info.height > 16000000) throw new Error();
  } catch {
    throw new ApiError(400, 'Image cannot be decoded or exceeds the supported dimensions.');
  }
  return image;
}

export async function readMenuImage(env, row, imageId) {
  const key = objectKey(row.menu_id, imageId);
  if (key && env.AURAMENU_MEDIA && (row.sha256 || !env.DB)) {
    try {
      const mirrored = await env.AURAMENU_MEDIA.get(key);
      if (mirrored?.body && mirrored.httpMetadata?.contentType === row.content_type &&
          (!row.sha256 || mirrored.customMetadata?.sha256 === row.sha256)) {
        return { body: mirrored.body, size: mirrored.size };
      }
    } catch {
      // A failed R2 read must not break previously printed or published menus.
    }
  }
  const source = legacyImageBytes(row.image_bytes);
  return source ? { body: source, size: source.byteLength } : null;
}

export async function sizedMenuImage(env, source, width, accept) {
  if (!env.AURAMENU_IMAGES || ![192, 480, 960].includes(width)) return null;
  const avif = accept.includes('image/avif');
  const webp = accept.includes('image/webp');
  if (!avif && !webp) return null;
  const body = source instanceof ArrayBuffer ? new Blob([source]).stream() : source;
  return (await env.AURAMENU_IMAGES.input(body).transform({ width, fit: 'scale-down' })
    .output({ format: avif ? 'image/avif' : 'image/webp', quality: 80 })).response();
}

export function queueImageMirrors(ctx, env, menuId, images) {
  if (!ctx || !env.AURAMENU_MEDIA || !images.length) return;
  ctx.waitUntil(Promise.allSettled(images.map(image => mirrorMenuImage(env, {
    menu_id: menuId, id: image.id, image_bytes: image.bytes, content_type: image.contentType,
  }))).then(results => {
    if (results.some(result => result.status === 'rejected' || !result.value)) {
      console.error('AuraMenu image mirror requires retry');
    }
  }));
}

const reference = `EXISTS (SELECT 1 FROM auramenu_requests r WHERE r.id=i.request_id AND instr(r.categories_json, i.id)>0)
  OR EXISTS (SELECT 1 FROM auramenu_publications p WHERE p.menu_id=i.request_id AND
    (instr(p.content_json, i.id)>0 OR instr(p.presentation_json, i.id)>0))
  OR EXISTS (SELECT 1 FROM auramenu_design_settings d WHERE d.menu_id=i.request_id AND instr(d.presentation_json, i.id)>0)`;

export async function maintainMenuMedia(env, { operation, cursor = null, dryRun = true }, now = Date.now()) {
  const { DB: db, AURAMENU_MEDIA: bucket } = env;
  if (!bucket) throw new ApiError(503, 'AuraMenu media storage is unavailable.');
  if (typeof dryRun !== 'boolean' || (cursor !== null && (typeof cursor !== 'string' || cursor.length > 2048))) {
    throw new ApiError(400, 'Invalid maintenance options.');
  }
  if (operation === 'migrate') {
    const { results } = await db.prepare(`SELECT i.id,i.request_id AS menu_id,i.content_type,i.image_bytes
      FROM auramenu_images i LEFT JOIN auramenu_media_verifications v ON v.image_id=i.id
      WHERE i.id>? AND v.image_id IS NULL AND (${reference}) ORDER BY i.id LIMIT 11`).bind(cursor || '').all();
    const batch = results.slice(0, 10);
    let verified = 0, failed = 0;
    if (!dryRun) for (const row of batch) {
      try {
        if (await mirrorMenuImage(env, row)) verified++;
        else failed++;
      } catch { failed++; }
    }
    return { scanned: batch.length, verified, failed, nextCursor: results.length > 10 ? batch.at(-1).id : null, dryRun };
  }
  if (operation !== 'cleanup') throw new ApiError(400, 'Invalid maintenance operation.');
  const objects = await bucket.list({ prefix: 'auramenu/v1/', limit: 50, ...(cursor ? { cursor } : {}) });
  let candidates = 0, removed = 0;
  for (const object of objects.objects) {
    if (now - object.uploaded.getTime() < 86400000) continue;
    const [, menuId, imageId] = /^auramenu\/v1\/([a-f0-9-]{36})\/([a-f0-9-]{36})$/i.exec(object.key) || [];
    if (!menuId) continue;
    const current = await db.prepare(`SELECT 1 FROM auramenu_images i
      WHERE i.id=? AND i.request_id=? AND (${reference})`).bind(imageId, menuId).first();
    if (current) continue;
    candidates++;
    if (!dryRun) {
      await bucket.delete(object.key);
      await db.prepare('DELETE FROM auramenu_media_verifications WHERE image_id=? AND EXISTS (SELECT 1 FROM auramenu_images WHERE id=? AND request_id=?)')
        .bind(imageId, imageId, menuId).run();
      removed++;
    }
  }
  return { scanned: objects.objects.length, candidates, removed, nextCursor: objects.truncated ? objects.cursor : null, dryRun };
}
