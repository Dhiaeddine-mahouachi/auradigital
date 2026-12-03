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
    async put(key, body, { httpMetadata, customMetadata }) {
      records.set(key, { body, httpMetadata, customMetadata, size: body.byteLength, async arrayBuffer() { return body; } });
    },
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

test('verified migration and reference-aware cleanup preserve menu images and enforce atomic quotas', async (t) => {
  const { DatabaseSync } = await import('node:sqlite');
  const { readFile } = await import('node:fs/promises');
  const { d1 } = await import('./d1.mjs');
  const { maintainMenuMedia, mediaWriteError } = await import('../src/auramenu-media.js');
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(`
    CREATE TABLE auramenu_requests(id TEXT PRIMARY KEY,categories_json TEXT);
    CREATE TABLE auramenu_billing(menu_id TEXT PRIMARY KEY,plan_id TEXT);
    CREATE TABLE auramenu_design_settings(menu_id TEXT PRIMARY KEY,presentation_json TEXT);
    CREATE TABLE auramenu_publications(menu_id TEXT,content_json TEXT,presentation_json TEXT);
    CREATE TABLE auramenu_images(id TEXT PRIMARY KEY,request_id TEXT,content_type TEXT,image_bytes BLOB,
      created_at TEXT DEFAULT (datetime('now')));
  `);
  sqlite.exec(await readFile(new URL('../migrations/0047_auramenu_media_lifecycle.sql', import.meta.url), 'utf8'));
  const insertMenu = sqlite.prepare('INSERT INTO auramenu_requests VALUES(?,?)');
  insertMenu.run(ownerA, JSON.stringify([{items:[{imageUrl:'/api/auramenu/images/' + imageId}]}]));
  insertMenu.run(ownerB, '[]');
  const { bytes, contentType } = decodeMenuImage(fixture);
  const imageInsert = sqlite.prepare('INSERT INTO auramenu_images(id,request_id,content_type,image_bytes) VALUES(?,?,?,?)');
  imageInsert.run(imageId, ownerA, contentType, new Uint8Array(bytes));
  const orphanId = '36be4741-cb08-497f-9d3d-fba018cb4216';
  imageInsert.run(orphanId, ownerB, contentType, new Uint8Array(bytes));
  const records = new Map();
  const env = { DB: d1(sqlite), AURAMENU_MEDIA: {
    async put(key, contents, { httpMetadata, customMetadata }) {
      records.set(key, { key, uploaded: new Date(0), body: contents, size: contents.byteLength, httpMetadata, customMetadata,
        async arrayBuffer() { return contents; } });
    },
    async get(key) { return records.get(key); },
    async list() { return { objects: [...records.values()], truncated: false }; },
    async delete(key) { records.delete(key); },
  } };
  assert.equal((await maintainMenuMedia(env, { operation: 'migrate' })).scanned, 1);
  assert.equal(records.size, 0);
  assert.equal((await maintainMenuMedia(env, { operation: 'migrate', dryRun: false })).verified, 1);
  const verification = sqlite.prepare('SELECT sha256 FROM auramenu_media_verifications WHERE image_id=?').get(imageId);
  assert.match(verification.sha256, /^[a-f0-9]{64}$/);
  const kept = 'auramenu/v1/' + ownerA + '/' + imageId;
  const orphan = 'auramenu/v1/' + ownerB + '/' + orphanId;
  const legacy = { id: orphanId, menu_id: ownerB, content_type: contentType, image_bytes: bytes };
  assert.equal(await mirrorMenuImage(env, legacy), true);
  assert.ok(records.has(orphan));
  assert.equal((await maintainMenuMedia(env, { operation: 'cleanup' })).candidates, 1);
  assert.equal((await maintainMenuMedia(env, { operation: 'cleanup', dryRun: false })).removed, 1);
  assert.ok(records.has(kept));
  assert.deepEqual((await readMenuImage(env, legacy, orphanId)).body, bytes);
  sqlite.prepare('INSERT INTO auramenu_billing VALUES(?,?)').run(ownerA, 'starter');
  imageInsert.run(crypto.randomUUID(), ownerA, contentType, new Uint8Array(10 * 1024 * 1024 - 200));
  assert.throws(() => {
    try { imageInsert.run(crypto.randomUUID(), ownerA, contentType, new Uint8Array(300)); }
    catch (error) { mediaWriteError(error); }
  }, error => error.status === 413);
  assert.doesNotThrow(() => imageInsert.run(crypto.randomUUID(), ownerB, contentType, new Uint8Array(300)));
});
