import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeMenuImage, mirrorMenuImage, readMenuImage, sizedMenuImage } from '../src/auramenu-media.js';

const imageId = '08c9b04c-12a3-488a-8a0a-74ffc9dc16d3';
const ownerA = '108c54db-f5cd-4602-986d-1b1c5a5ee10a';
const ownerB = 'b1828bae-cdcc-4a21-9422-7e42bab867de';
const fixture = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X1gAAAABJRU5ErkJggg==';

test('validates image signatures and reads legacy arrays or same-menu R2 mirrors', async () => {
  const { contentType, bytes } = decodeMenuImage(fixture);
  assert.throws(() => decodeMenuImage(fixture.replace('image/png', 'image/jpeg')), /signature/);
  assert.throws(() => decodeMenuImage(fixture.replace('image/png', 'image/svg+xml')), /valid/);
  assert.throws(() => decodeMenuImage('data:image/png;base64,' + 'a'.repeat(500000)), /large/);
  const avif = Buffer.from([0, 0, 0, 20, 102, 116, 121, 112, 109, 105, 102, 49, 0, 0, 0, 0, 97, 118, 105, 102]);
  assert.equal(decodeMenuImage('data:image/avif;base64,' + avif.toString('base64')).contentType, 'image/avif');
  const records = new Map();
  const env = { AURAMENU_MEDIA: {
    async put(key, body, { httpMetadata }) { records.set(key, { body, httpMetadata, size: body.byteLength }); },
    async head(key) { return records.get(key); },
    async get(key) { return records.get(key); },
  } };
  const row = { id: imageId, menu_id: ownerA, content_type: contentType, image_bytes: Array.from(new Uint8Array(bytes)) };
  assert.equal(await mirrorMenuImage(env, row), true);
  assert.equal(records.size, 1);
  assert.equal((await readMenuImage(env, row, imageId)).size, bytes.byteLength);
  assert.equal(await readMenuImage(env, { ...row, menu_id: ownerB, image_bytes: null }, imageId), null);
  env.AURAMENU_MEDIA.get = async () => { throw new Error('Unavailable'); };
  assert.deepEqual((await readMenuImage(env, row, imageId)).body, bytes);
  assert.equal(await sizedMenuImage(env, bytes, 480, 'image/avif'), null);
});
