import { json } from './http.js';

const setup = new WeakMap();
const maxAttempts = 8;

function ensureAlerts(db) {
  const existing = setup.get(db);
  if (existing) return existing;
  const pending = db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS auramenu_alerts (
      id TEXT PRIMARY KEY, status INTEGER NOT NULL CHECK (status BETWEEN 500 AND 599),
      occurred_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
      next_at INTEGER NOT NULL DEFAULT 0, lease_until INTEGER NOT NULL DEFAULT 0,
      lease_token TEXT, delivered_at INTEGER
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS auramenu_alerts_due ON auramenu_alerts(delivered_at,next_at)'),
  ]).catch(error => {
    setup.delete(db);
    throw error;
  });
  setup.set(db, pending);
  return pending;
}

export async function enqueuePublicationAlert(env, status) {
  await ensureAlerts(env.DB);
  // Aggregate bursts into a single notification per five-minute interval and
  // response status. The event log retains individual failure counts.
  const now = Date.now();
  const id = `auramenu-publication-${Math.floor(now / 300000)}-${status}`;
  await env.DB.prepare('INSERT OR IGNORE INTO auramenu_alerts(id,status,occurred_at) VALUES(?,?,?)')
    .bind(id, status, now).run();
}

function destinationFor(env) {
  try {
    const url = new URL(env.AURAMENU_ALERT_WEBHOOK_URL);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.hash && env.AURAMENU_ALERT_WEBHOOK_TOKEN) return url;
  } catch {}
  return null;
}

export async function deliverPublicationAlerts(env, send = fetch) {
  if (!env.DB) return;
  const db = env.DB, destination = destinationFor(env);
  await ensureAlerts(db);
  const now = Date.now();
  await db.prepare('DELETE FROM auramenu_alerts WHERE occurred_at<?').bind(now - 30 * 86400000).run();
  if (!destination) return;
  const { results } = await db.prepare(`SELECT * FROM auramenu_alerts WHERE delivered_at IS NULL
    AND next_at<=? AND lease_until<=? AND attempts<? ORDER BY occurred_at LIMIT 10`).bind(now, now, maxAttempts).all();
  for (const alert of results) {
    const token = crypto.randomUUID();
    const claimed = await db.prepare(`UPDATE auramenu_alerts SET lease_token=?, lease_until=?, attempts=attempts+1
      WHERE id=? AND delivered_at IS NULL AND next_at<=? AND lease_until<=? AND attempts<?`)
      .bind(token, now + 60000, alert.id, now, now, maxAttempts).run();
    if (!claimed.meta?.changes) continue;
    let delivered = false;
    try {
      const response = await send(destination, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(6000),
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': alert.id,
          Authorization: 'Bearer ' + env.AURAMENU_ALERT_WEBHOOK_TOKEN },
        body: JSON.stringify({ id: alert.id, service: 'auramenu', event: 'publication_failed',
          status: alert.status, time: new Date(alert.occurred_at).toISOString() }),
      });
      delivered = response.ok;
      await response.body?.cancel();
    } catch {}
    if (delivered) {
      await db.prepare('UPDATE auramenu_alerts SET delivered_at=?,lease_until=0,lease_token=NULL WHERE id=? AND lease_token=?')
        .bind(Date.now(), alert.id, token).run();
    } else {
      const delay = Math.min(3600000, 60000 * 2 ** alert.attempts);
      await db.prepare('UPDATE auramenu_alerts SET next_at=?,lease_until=0,lease_token=NULL WHERE id=? AND lease_token=?')
        .bind(Date.now() + delay, alert.id, token).run();
    }
  }
}

export async function menuOperationalHealth(env, details = false) {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    await env.DB.prepare('SELECT id FROM auramenu_requests LIMIT 1').first();
    if (!details) return json({ status: 'ok' }, 200, headers);
    await ensureAlerts(env.DB);
    const { results } = await env.DB.prepare(`SELECT
      SUM(CASE WHEN delivered_at IS NULL AND attempts<? THEN 1 ELSE 0 END) pending,
      SUM(CASE WHEN delivered_at IS NULL AND attempts>=? THEN 1 ELSE 0 END) failed,
      MAX(delivered_at) AS lastDeliveredAt
      FROM auramenu_alerts`).bind(maxAttempts, maxAttempts).all();
    if (env.AURAMENU_MEDIA) await env.AURAMENU_MEDIA.list({ prefix: 'auramenu/v1/', limit: 1 });
    const row = results[0] || {};
    return json({ status: 'ok', storage: env.AURAMENU_MEDIA ? 'r2' : 'd1',
      alerting: Boolean(destinationFor(env)), pendingAlerts: row.pending || 0,
      failedAlerts: row.failed || 0, lastDeliveredAt: row.lastDeliveredAt || null }, 200, headers);
  } catch {
    return json({ status: 'unavailable' }, 503, headers);
  }
}
