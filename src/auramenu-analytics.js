import { ApiError, json, readJson } from './http.js';
import { auraMenuCustomer } from './auramenu-connect.js';
import { menuRole } from './auramenu-team.js';
import { sameOrigin } from './security.js';
import { orderProduct, publicOrderMenu } from './auramenu-orders.js';

const ready = new WeakSet(), DAY = 86400000, timezone = 'Europe/Istanbul';
const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23',
});
const clockAt = () => {
  const [day, time] = clock.format(new Date()).split(' ');
  return { day, hour: Number(time) };
};
const dayOffset = (date, offset) => new Date(Date.parse(date + 'T00:00:00Z') + offset * DAY).toISOString().slice(0, 10);
const isDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

async function ensure(db) {
  if (ready.has(db)) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS auramenu_analytics_settings (
      menu_id TEXT PRIMARY KEY REFERENCES auramenu_requests(id) ON DELETE CASCADE,
      retention_days INTEGER NOT NULL CHECK (retention_days IN (0,7,30,90))
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS auramenu_analytics (
      menu_id TEXT NOT NULL REFERENCES auramenu_requests(id) ON DELETE CASCADE,
      day TEXT NOT NULL, hour INTEGER NOT NULL,
      metric TEXT NOT NULL CHECK (metric IN ('view','product','whatsapp')),
      source TEXT NOT NULL, lang TEXT NOT NULL, device TEXT NOT NULL,
      table_number TEXT NOT NULL, item TEXT NOT NULL, count INTEGER NOT NULL,
      PRIMARY KEY (menu_id,day,hour,metric,source,lang,device,table_number,item)
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS auramenu_analytics_expiry ON auramenu_analytics(day)'),
  ]);
  ready.add(db);
}

export async function pruneMenuAnalytics(env) {
  const db = env.DB;
  await ensure(db);
  const { day } = clockAt();
  await db.prepare(`DELETE FROM auramenu_analytics AS a WHERE day < ?
    OR EXISTS (SELECT 1 FROM auramenu_analytics_settings s WHERE s.menu_id=a.menu_id
      AND (s.retention_days=0 OR a.day < date(?, printf('-%d days', s.retention_days-1))))`)
    .bind(dayOffset(day, -89), day).run();
}

export async function recordMenuAnalytics(request, env, slug, headers) {
  const body = await readJson(request, 800);
  if (!['view','product','whatsapp'].includes(body.event)) throw new ApiError(400, 'Invalid analytics event.');
  const device = ['mobile','tablet','desktop'].includes(body.device) ? body.device : 'unknown';
  const source = ['qr', 'nfc'].includes(body.source) ? body.source : 'direct';
  const lang = ['tr','en','ar','fr'].includes(body.lang) ? body.lang : 'unknown';
  const table = typeof body.table === 'string' && /^[1-9][0-9]{0,3}$/.test(body.table) ? body.table : '';
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const limit = await env.TRACK_RATE_LIMITER.limit({ key: `auramenu-analytics:${ip}:${slug}` });
  if (!limit.success) return json({ error: 'Too many events.' }, 429, headers);
  const db = env.DB;
  const menu = await publicOrderMenu(db, slug);
  if (!menu) return json({ error: 'Menu unavailable.' }, 404, headers);
  let item = '';
  if (body.event === 'product') {
    const product = orderProduct(JSON.parse(menu.categories_json), body.item);
    if (!product) throw new ApiError(400, 'Invalid product.');
    item = String(product.name || '').slice(0, 100);
  }
  const { day, hour } = clockAt();
  await ensure(db);
  await db.prepare(`INSERT INTO auramenu_analytics(menu_id,day,hour,metric,source,lang,device,table_number,item,count)
    SELECT ?,?,?,?,?,?,?,?,?,1 WHERE COALESCE((SELECT retention_days FROM auramenu_analytics_settings WHERE menu_id=?),90)>0
    ON CONFLICT(menu_id,day,hour,metric,source,lang,device,table_number,item) DO UPDATE SET count=count+1`)
    .bind(menu.id, day, hour, body.event, source, lang, device, table, item, menu.id).run();
  return new Response(null, { status: 204, headers: { ...headers, 'Cache-Control': 'no-store' } });
}

function csvCell(value) {
  let cell = String(value ?? '');
  if (/^[\s\u0000-\u001f]*[=+@-]/.test(cell)) cell = "'" + cell;
  return '"' + cell.replaceAll('"', '""') + '"';
}

export async function reportMenuAnalytics(request, env, menuId, cors) {
  const db = env.DB, headers = { ...cors, 'Cache-Control': 'no-store' };
  const account = await auraMenuCustomer(request, env);
  const role = account && await menuRole(db, menuId, account.id);
  if (!['owner', 'manager'].includes(role)) return json({ error: 'Menu owner or manager access required.' }, 403, headers);
  await ensure(db);
  const { day: today } = clockAt();
  if (request.method === 'POST') {
    if (role !== 'owner' || (!sameOrigin(request) && !(cors['Access-Control-Allow-Origin'] &&
        request.headers.get('Sec-Fetch-Site') === 'same-origin'))) return json({ error: 'Owner access required.' }, 403, headers);
    const { retentionDays } = await readJson(request, 500);
    if (![0,7,30,90].includes(retentionDays)) throw new ApiError(400, 'Invalid analytics retention.');
    await db.batch([
      db.prepare(`INSERT INTO auramenu_analytics_settings(menu_id,retention_days) VALUES(?,?)
        ON CONFLICT(menu_id) DO UPDATE SET retention_days=excluded.retention_days`).bind(menuId, retentionDays),
      db.prepare('DELETE FROM auramenu_analytics WHERE menu_id=? AND (?=0 OR day<?)')
        .bind(menuId, retentionDays, dayOffset(today, 1 - retentionDays)),
    ]);
    return json({ retentionDays }, 200, headers);
  }
  if (request.method !== 'GET') return json({ error: 'Method not allowed.' }, 405, headers);
  const params = new URL(request.url).searchParams;
  const from = params.get('from') || dayOffset(today, -6), to = params.get('to') || today;
  if (!isDay(from) || !isDay(to) || from > to || to > today || from < dayOffset(to, -89)) {
    throw new ApiError(400, 'Select a date range of at most 90 days ending today or earlier.');
  }
  const retention = await db.prepare('SELECT retention_days FROM auramenu_analytics_settings WHERE menu_id=?').bind(menuId).first();
  const retentionDays = retention?.retention_days ?? 90;
  const start = [from, dayOffset(today, 1 - retentionDays)].sort().at(-1);
  const groupBy = [
    ['series', from === to ? 'hour' : 'day', "metric='view'"],
    ['source', 'source', "metric='view'"], ['language', 'lang', "metric='view'"],
    ['device', 'device', "metric='view'"], ['table', 'table_number', "metric='view' AND table_number<>''"],
    ['items', 'item', "metric='product'"], ['summary', 'metric', '1=1'],
  ];
  const data = await db.batch(groupBy.map(([kind, col, where]) => db.prepare(`SELECT ${col} AS label,SUM(count) AS count
      FROM auramenu_analytics WHERE menu_id=? AND day BETWEEN ? AND ? AND ${where}
      GROUP BY ${col} ORDER BY ${kind === 'series' ? col : 'count DESC,label'} LIMIT ${kind === 'table' ? 100 : 90}`)
    .bind(menuId, start, to)));
  const report = Object.fromEntries(data.map((value, index) => [groupBy[index][0], value.results || []]));
  if (params.get('format') === 'csv') {
    const rows = [['dimension', 'label', 'count'], ...Object.entries(report)
      .flatMap(([kind, values]) => values.map(({ label, count }) => [kind, label, count]))];
    return new Response('\ufeff' + rows.map(row => row.map(csvCell).join(',')).join('\r\n'), {
      headers: { ...headers, 'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="auramenu-analytics-${from}-${to}.csv"` },
    });
  }
  return json({ ...report, from, to, today, timezone, retentionDays, canSetRetention: role === 'owner' }, 200, headers);
}
