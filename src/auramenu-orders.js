import { ApiError, json, readJson } from './http.js';
import { menuEntitlement } from './menu-billing.js';
import { getMenuPresentation } from './auramenu-designs.js';

const languages = ['tr', 'en', 'ar', 'fr'];
const currencies = ['TRY', 'EUR', 'USD', 'TND'];
const terms = {
  en: ['New order', 'Dine-in', 'Takeaway', 'Table', 'Total', 'Notes'],
  tr: ['Yeni sipariş', 'Masada', 'Paket', 'Masa', 'Toplam', 'Notlar'],
  ar: ['طلب جديد', 'داخل المطعم', 'سفري', 'الطاولة', 'الإجمالي', 'ملاحظات'],
  fr: ['Nouvelle commande', 'Sur place', 'À emporter', 'Table', 'Total', 'Notes'],
};
export function orderProduct(categories, key) {
  const match = /^c(\d{1,2}(?:\.\d{1,2}){0,2})-(\d{1,2})$/.exec(key);
  if (!match) return null;
  let category = { subcategories: categories };
  for (const index of match[1].split('.')) {
    category = category.subcategories?.[Number(index)];
    if (!category || category.visible === false) return null;
  }
  return category.items?.[Number(match[2])] || null;
}

function price(value) {
  // Accept commercial decimal prices and the established currency suffixes.
  const text = String(value ?? '').trim()
    .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 1632))
    .replace('٫', '.').replace(/^(?:₺|€|\$)\s*|\s*(?:TRY|TL|EUR|USD|TND|₺|€|\$)$/gi, '');
  if (!/^\d{1,7}(?:[.,]\d{1,3})?$/.test(text)) throw new ApiError(409, 'One of the selected prices is unavailable.');
  return Math.round(Number(text.replace(',', '.')) * 1000);
}

const localized = (value, lang) => String(typeof value === 'object' && value !== null
  ? value[lang] || value.en || value.tr || value.ar || value.fr || '' : value || '').replace(/[\r\n]/g, ' ').trim();

export async function publicOrderMenu(db, slug) {
  const row = await db.prepare('SELECT * FROM auramenu_requests WHERE slug=? LIMIT 1').bind(slug).first();
  return row && (await menuEntitlement(db, row)).live ? row : null;
}

export async function quoteAuraMenuOrder(request, env, slug, headers) {
  const { DB: db } = env;
  const limit = await env.TRACK_RATE_LIMITER.limit({ key: `auramenu-order:${request.headers.get('CF-Connecting-IP') || 'unknown'}:${slug}` });
  if (!limit.success) return json({ error: 'Please wait before trying again.' }, 429, headers);
  const row = await publicOrderMenu(db, slug);
  if (!row) return json({ error: 'Menu unavailable.' }, 404, headers);
  const body = await readJson(request, 12000);
  if (row.revision !== body.revision) return json({ error: 'The menu has changed. Reload the menu before ordering.' }, 409, headers);
  const lang = languages.includes(body.language) ? body.language : 'en';
  const mode = body.mode;
  const table = body.table ?? '';
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (!['dine-in', 'takeaway'].includes(mode) || typeof table !== 'string' ||
      (table && !/^[1-9][0-9]{0,3}$/.test(table)) || notes.length > 240 ||
      !Array.isArray(body.lines) || body.lines.length < 1 || body.lines.length > 30) {
    throw new ApiError(400, 'Check the order type, table, notes and quantities.');
  }
  const categories = JSON.parse(row.categories_json);
  const presentation = await getMenuPresentation(db, row.id);
  const rawPhone = (row.whatsapp || presentation.restaurant?.links?.whatsapp || '').trim();
  let destination = rawPhone.replace(/[+() -]/g, '');
  if (/^https:\/\/wa\.me\/[1-9]\d{7,14}$/.test(rawPhone)) destination = new URL(rawPhone).pathname.slice(1);
  if (!/^[1-9]\d{7,14}$/.test(destination)) throw new ApiError(409, 'This restaurant has no valid WhatsApp destination.');

  const currency = currencies.includes(row.currency) ? row.currency : 'TRY';
  const format = code => new Intl.NumberFormat(lang, { style: 'currency', currency: code }).format;
  const lineKeys = new Set(), totals = new Map();
  const lines = body.lines.map(line => {
    if (!line || typeof line.id !== 'string' || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 20 ||
        !Array.isArray(line.extras) || line.extras.length > 10 || new Set(line.extras).size !== line.extras.length) {
      throw new ApiError(400, 'Invalid product quantity or options.');
    }
    const item = orderProduct(categories, line.id);
    if (!item || item.available === false) throw new ApiError(409, 'One of the selected dishes is unavailable.');
    const variant = line.variant === null ? null : item.variants?.[line.variant];
    if (line.variant !== null && (!Number.isInteger(line.variant) || line.variant < 0 || !variant)) {
      throw new ApiError(400, 'Invalid product variant.');
    }
    const extras = line.extras.map(index => {
      if (!Number.isInteger(index) || index < 0 || !item.extras?.[index]) throw new ApiError(400, 'Invalid extra.');
      return item.extras[index];
    });
    const key = [line.id, line.variant, ...line.extras.slice().sort((a, b) => a - b)].join('/');
    if (lineKeys.has(key)) throw new ApiError(400, 'Combine matching order lines.');
    lineKeys.add(key);
    const itemCurrency = [variant?.currency, item.currency].find(code => currencies.includes(code)) || currency;
    if (extras.some(extra => extra.currency && extra.currency !== itemCurrency)) throw new ApiError(409, 'This extra has a different currency.');
    const amount = (price(variant?.price ?? (item.discountPrice || item.price)) +
      extras.reduce((sum, extra) => sum + price(extra.price), 0)) * line.quantity;
    totals.set(itemCurrency, (totals.get(itemCurrency) || 0) + amount);
    const name = localized(item.translations?.name?.[lang] || item.name, lang);
    const options = [variant, ...extras].filter(Boolean).map(option => localized(option.name, lang));
    return `• ${line.quantity} × ${name}${options.length ? ` (${options.join(', ')})` : ''} — ${format(itemCurrency)(amount / 1000)}`;
  });
  const [intro, dineIn, takeaway, tableLabel, totalLabel, notesLabel] = terms[lang];
  const text = [
    `${intro} · ${row.business_name}`, mode === 'dine-in' ? dineIn : takeaway,
    ...(mode === 'dine-in' && table ? [`${tableLabel}: ${table}`] : []),
    ...lines, `${totalLabel}: ${[...totals].map(([code, amount]) => format(code)(amount / 1000)).join(' + ')}`,
    ...(notes ? [`${notesLabel}: ${notes.replace(/[\r\n\t]/g, ' ')}`] : []),
  ].join('\n');
  const url = new URL(`https://wa.me/${destination}`);
  url.searchParams.set('text', text);
  return json({ url: url.href, totals: [...totals].map(([code, amount]) => ({ currency: code, amount: amount / 1000 })) },
    200, { ...headers, 'Cache-Control': 'no-store' });
}
