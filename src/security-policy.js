import { enqueuePublicationAlert } from './auramenu-monitoring.js';
import { turnstileCsp } from './turnstile.js';
import { ApiError, json } from './http.js';

export function securityEvent(request, event, status, env, ctx) {
  // Fixed fields only: no bodies, cookies, tokens, query strings, IPs or exception text.
  const parts = new URL(request.url).pathname.split('/');
  const area = ['admin', 'employee', 'auramenu', 'nfc', 'track'].includes(parts[2]) ? parts[2] : 'other';
  const record = {
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    service: 'auradigital',
    category: 'security',
    event,
    area,
    method: request.method,
    status,
    requestId: String(request.headers.get('CF-Ray') || '').slice(0, 80),
  };
  console.log(JSON.stringify(record));

  if (!env?.DB) return;
  const persist = Promise.resolve().then(() => env.DB.prepare(
    "INSERT INTO security_events (id, service, category, event, area, method, status, request_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(
    record.id,
    record.service,
    record.category,
    String(record.event).slice(0, 80),
    String(record.area).slice(0, 40),
    String(record.method).slice(0, 10),
    Number(record.status) || 0,
    record.requestId,
    record.timestamp.slice(0, 19).replace('T', ' '),
  ).run()).catch(() => {});
  if (ctx?.waitUntil) ctx.waitUntil(persist);
}

export async function requestPolicy(request, env) {
  const url = new URL(request.url);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    if (!['GET', 'HEAD'].includes(request.method)) return json({ error: 'HTTPS required.' }, 400);
    url.protocol = 'https:';
    return Response.redirect(url.toString(), 308);
  }
  let path;
  try { path = decodeURIComponent(url.pathname); } catch { return json({ error: 'Invalid path.' }, 400); }
  if (path.includes('\\') || /[\x00-\x1f]/.test(path) || path.split('/').includes('..')) return json({ error: 'Invalid path.' }, 400);
  if (!url.pathname.startsWith('/api/')) return null;
  if (!['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(request.method)) return json({ error: 'Method not allowed.' }, 405);
  if (!env.DB || !env.TRACK_RATE_LIMITER?.limit || !env.LOGIN_RATE_LIMITER?.limit) {
    return json({ error: 'Service temporarily unavailable.' }, 503);
  }
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const isLogin = /\/api\/(?:(?:admin|employee)\/(?:login|bootstrap)|customer\/(?:login|register))$/.test(url.pathname);
  const limiter = isLogin ? env.LOGIN_RATE_LIMITER : env.TRACK_RATE_LIMITER;
  const result = await limiter.limit({ key: `${isLogin ? 'auth' : 'api'}-ip:${ip}` });
  if (!result.success) return json({ error: 'Too many requests.' }, 429, { 'Retry-After': '60' });
  return null;
}

export function secureResponse(response, request, env, ctx) {
  const headers = new Headers(response.headers);
  headers.set('Strict-Transport-Security', 'max-age=31536000');
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'no-referrer');
  if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy',
    (headers.get('Content-Type') || '').includes('text/html')
      ? "default-src 'self'; script-src 'self' 'sha256-UAGFOclbJeOTJt6ykzUdMkWrB/JUYHloVyIHrRTFOAQ=' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src 'self' data:; connect-src 'self' https://cloudflareinsights.com; font-src 'self' data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests"
      : "default-src 'none'; frame-ancestors 'none'; base-uri 'none'");
  // Cloudflare Web Analytics injects its beacon into every HTML page. Allow it
  // in whichever policy the page carries (_headers, the hub, or the default).
  if ((headers.get('Content-Type') || '').includes('text/html') && headers.has('Content-Security-Policy')) {
    let policy = headers.get('Content-Security-Policy');
    if (/script-src\s/.test(policy) && !policy.includes('static.cloudflareinsights.com')) policy = policy.replace(/script-src\s+([^;]+)/, 'script-src $1 https://static.cloudflareinsights.com');
    if (/connect-src\s/.test(policy) && !/connect-src[^;]*cloudflareinsights\.com/.test(policy)) policy = policy.replace(/connect-src\s+([^;]+)/, 'connect-src $1 https://cloudflareinsights.com');
    headers.set('Content-Security-Policy', policy);
  }
  // Only public invitation HTML can be embedded by our same-origin product page.
  // Maps remain restricted to the invitation's existing Google Maps provider.
  const path = new URL(request.url).pathname;
  if (response.status >= 500 &&
      ((request.method === 'POST' && /^\/api\/auramenu\/dashboard\/[^/]+\/(?:publish|revisions\/\d+)$/.test(path)) ||
       (request.method === 'PATCH' && /^\/api\/admin\/auramenu\/[^/]+$/.test(path)))) {
    securityEvent(request, 'auramenu_publication_failed', response.status, env, ctx);
    if (env?.DB && ctx?.waitUntil) ctx.waitUntil(enqueuePublicationAlert(env, response.status)
      .catch(() => console.error('AuraMenu publication alert could not be queued')));
  }
  if (/^\/weddings\/[a-z0-9-]+\.html$/.test(path) && (headers.get('Content-Type') || '').includes('text/html') && response.ok) {
    headers.set('X-Frame-Options', 'SAMEORIGIN');
    const policy = headers.get('Content-Security-Policy').replace(/frame-ancestors\s+[^;]+/, "frame-ancestors 'self'");
    headers.set('Content-Security-Policy', `${policy}; frame-src 'self' https://www.google.com`);
  }
  if ((headers.get('Content-Type') || '').includes('text/html') && response.ok && ['/aura-weddings','/aura-weddings.html','/weddings/studio.html'].includes(path)) {
    const policy = headers.get('Content-Security-Policy').replace(/;?\s*frame-src\s+[^;]+/, '');
    headers.set('Content-Security-Policy', `${policy}; frame-src 'self'`);
  }
  if ((headers.get('Content-Type') || '').includes('text/html') && response.ok && (path === '/weddings/signature.html' || /^\/weddings\/i\/[a-f0-9-]+$/.test(path))) {
    headers.set('Content-Security-Policy', headers.get('Content-Security-Policy').replace(/media-src\s+[^;]+/, "media-src 'self' https:"));
    headers.set('Referrer-Policy','no-referrer');
    headers.set('X-Robots-Tag','noindex, nofollow');
  }
  if ((headers.get('Content-Type') || '').includes('text/html') && (path === '/hub' || path.startsWith('/hub/') || path.startsWith('/account'))) {
    headers.set('Content-Security-Policy', turnstileCsp(headers.get('Content-Security-Policy')));
  }
  // Staging HTML, redirects and API responses must never enter search indexes.
  // Apply last so a route-specific robots policy cannot weaken staging isolation.
  if (env?.AURA_ENVIRONMENT === 'staging') headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  if (new URL(request.url).pathname.startsWith('/api/admin/')) headers.set('Cache-Control', 'no-store');
  for (const name of ['Server', 'X-Powered-By']) headers.delete(name);
  if ([401, 403, 429].includes(response.status)) securityEvent(request, 'request_denied', response.status, env, ctx);
  if (response.ok && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) securityEvent(request, 'mutation_succeeded', response.status, env, ctx);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export function errorResponse(error, request, env, ctx) {
  const status = error instanceof ApiError ? error.status : 500;
  securityEvent(request, 'request_error', status, env, ctx);
  return json({ error: error instanceof ApiError && status < 500 ? error.message : 'Server error.' }, status);
}
