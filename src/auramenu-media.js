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

// Start conservatively: D1 remains the source of truth. Only rows already
// committed to that menu can be mirrored. A failed copy is safe to retry.
export async function mirrorMenuImage(env, row) {
  const key = objectKey(row.menu_id, row.id);
  const bytes = legacyImageBytes(row.image_bytes);
  if (!env.AURAMENU_MEDIA || !key || !bytes || !MENU_IMAGE_TYPES.has(row.content_type)) return false;
  await env.AURAMENU_MEDIA.put(key, bytes, { httpMetadata: { contentType: row.content_type } });
  const verified = await env.AURAMENU_MEDIA.head(key);
  return verified?.size === bytes.byteLength && verified?.httpMetadata?.contentType === row.content_type;
}

export async function readMenuImage(env, row, imageId) {
  const key = objectKey(row.menu_id, imageId);
  if (key && env.AURAMENU_MEDIA) {
    try {
      const mirrored = await env.AURAMENU_MEDIA.get(key);
      if (mirrored?.body && mirrored.httpMetadata?.contentType === row.content_type) {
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
