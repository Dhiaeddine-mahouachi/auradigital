// AuraMenu client emails: admin list of AuraMenu clients with their email language,
// branded (Chef Buddy) templates in TR/EN/AR/FR, preview, test send and bulk send via Resend.
import { getAuthenticatedAdmin, sameOrigin } from "./security.js";
import { ensureMenuBilling } from "./menu-billing.js";

const RESEND_BATCH = "https://api.resend.com/emails/batch";
const FROM = "AuraMenu <auramenu@auradigitalworks.com>";
const SITE = "https://auradigitalworks.com";
const ASSETS = `${SITE}/email/auramenu`;
const MENU_SITE = "https://auramenu.space";
export const MAIL_LANGS = Object.freeze(["tr", "en", "ar", "fr"]);
const MAX_RECIPIENTS = 100; // Resend batch limit (and the free plan's daily quota).
const FIELDS = ["subject", "preheader", "headline", "body", "coupon", "expiry", "ctaLabel", "ctaUrl", "imageUrl"];
const MASCOTS = new Set(["wave", "celebrate", "thinking"]);
let schemaReady = false;

const NO_STORE = { "Cache-Control": "no-store" };
function json(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...NO_STORE } });
}
function clean(value, max = 500) {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim().slice(0, max) : "";
}
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}
function validEmail(value) {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value) && value.length <= 254;
}
function httpsUrl(value) {
  try { const url = new URL(value); return url.protocol === "https:" ? url.toString() : ""; } catch { return ""; }
}
export function normalizeLang(value) {
  const lang = String(value || "").toLowerCase().slice(0, 2);
  return MAIL_LANGS.includes(lang) ? lang : "tr";
}

export async function ensureMailSchema(db) {
  if (schemaReady) return;
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS auramenu_mail_prefs (menu_id TEXT PRIMARY KEY NOT NULL, email_lang TEXT, unsubscribed INTEGER NOT NULL DEFAULT 0, unsub_token TEXT NOT NULL UNIQUE, unsubscribed_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')))"),
    db.prepare("CREATE TABLE IF NOT EXISTS auramenu_mail_log (id TEXT PRIMARY KEY NOT NULL, batch_id TEXT NOT NULL, menu_id TEXT, email TEXT NOT NULL, lang TEXT NOT NULL, template TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT, error TEXT, actor TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_auramenu_mail_log_menu ON auramenu_mail_log(menu_id, created_at DESC)"),
    db.prepare("CREATE INDEX IF NOT EXISTS idx_auramenu_mail_log_batch ON auramenu_mail_log(batch_id)"),
  ]);
  await ensureMenuBilling(db);
  schemaReady = true;
}

/* ------------------------------------------------------------------ templates */

const COMMON = {
  tr: { hello: "Merhaba {{name}}! 👋", buddy: "Ben <strong>Chef Buddy</strong>, AuraMenu'nün maskotu.", code: "Kod", until: "Son gün", footer: "Bu e-postayı AuraMenu hesabın olduğu için aldın.", unsub: "Kampanya e-postalarından çık", plans: "Standart 399 TL/ay · Premium 599 TL/ay · Yıllık 2.500 TL" },
  en: { hello: "Hi {{name}}! 👋", buddy: "I'm <strong>Chef Buddy</strong>, the AuraMenu mascot.", code: "Code", until: "Valid until", footer: "You're receiving this because you have an AuraMenu account.", unsub: "Unsubscribe from offers", plans: "Standard 399 TL/mo · Premium 599 TL/mo · Annual 2,500 TL" },
  ar: { hello: "مرحباً {{name}}! 👋", buddy: "أنا <strong>شيف بادي</strong>، تميمة AuraMenu.", code: "الرمز", until: "صالح حتى", footer: "تصلك هذه الرسالة لأن لديك حساباً في AuraMenu.", unsub: "إلغاء الاشتراك في العروض", plans: "قياسي 399 ليرة/شهر · بريميوم 599 ليرة/شهر · سنوي 2.500 ليرة" },
  fr: { hello: "Bonjour {{name}} ! 👋", buddy: "Je suis <strong>Chef Buddy</strong>, la mascotte d'AuraMenu.", code: "Code", until: "Valable jusqu'au", footer: "Vous recevez cet e-mail car vous avez un compte AuraMenu.", unsub: "Se désabonner des offres", plans: "Standard 399 TL/mois · Premium 599 TL/mois · Annuel 2 500 TL" },
};

export const TEMPLATES = Object.freeze({
  promo: {
    label: "Discount / offer", mascot: "wave",
    tr: { subject: "{{business}} için özel indirim 🎉", preheader: "Chef Buddy'den sana özel bir teklif var.", headline: "Premium menüye geç, %20 indirim kazan", body: "Restoranının menüsünü bir üst seviyeye taşı: premium tasarımlar, TR/EN/AR dil desteği, WhatsApp sipariş ve misafirlerin için Chef Buddy mini oyunu.", coupon: "MENU20", expiry: "31.12.2026", ctaLabel: "İndirimi kullan", ctaUrl: `${MENU_SITE}/#pricing` },
    en: { subject: "A special discount for {{business}} 🎉", preheader: "Chef Buddy has an offer just for you.", headline: "Upgrade to Premium and save 20%", body: "Take your menu to the next level: premium designs, TR/EN/AR languages, WhatsApp ordering and the Chef Buddy mini-game for your guests.", coupon: "MENU20", expiry: "31.12.2026", ctaLabel: "Claim the discount", ctaUrl: `${MENU_SITE}/#pricing` },
    ar: { subject: "خصم خاص لـ {{business}} 🎉", preheader: "لدى شيف بادي عرض خاص لك.", headline: "انتقل إلى بريميوم ووفّر 20٪", body: "ارتقِ بقائمة مطعمك: تصاميم بريميوم، لغات التركية والإنجليزية والعربية، الطلب عبر واتساب، ولعبة شيف بادي الصغيرة لضيوفك.", coupon: "MENU20", expiry: "31.12.2026", ctaLabel: "استخدم الخصم", ctaUrl: `${MENU_SITE}/#pricing` },
    fr: { subject: "Une remise spéciale pour {{business}} 🎉", preheader: "Chef Buddy a une offre rien que pour vous.", headline: "Passez à Premium et économisez 20 %", body: "Faites passer votre menu au niveau supérieur : designs premium, langues TR/EN/AR, commande WhatsApp et le mini-jeu Chef Buddy pour vos clients.", coupon: "MENU20", expiry: "31.12.2026", ctaLabel: "Profiter de la remise", ctaUrl: `${MENU_SITE}/#pricing` },
  },
  news: {
    label: "New feature / news", mascot: "celebrate",
    tr: { subject: "AuraMenu'de yeni bir şey var ✨", preheader: "Menün için yeni özellikler hazır.", headline: "Menün için yeni tasarımlar geldi", body: "AuraMenu'ye yeni premium tasarımlar ve özellikler ekledik. Menünü hemen güncelle ve misafirlerini şaşırt.", ctaLabel: "Yenilikleri gör", ctaUrl: `${MENU_SITE}/gallery.html` },
    en: { subject: "Something new on AuraMenu ✨", preheader: "New features are ready for your menu.", headline: "New designs for your menu", body: "We've added new premium designs and features to AuraMenu. Update your menu today and surprise your guests.", ctaLabel: "See what's new", ctaUrl: `${MENU_SITE}/gallery.html` },
    ar: { subject: "جديد في AuraMenu ✨", preheader: "ميزات جديدة جاهزة لقائمتك.", headline: "تصاميم جديدة لقائمتك", body: "أضفنا تصاميم بريميوم وميزات جديدة إلى AuraMenu. حدّث قائمتك اليوم وفاجئ ضيوفك.", ctaLabel: "شاهد الجديد", ctaUrl: `${MENU_SITE}/gallery.html` },
    fr: { subject: "Du nouveau sur AuraMenu ✨", preheader: "De nouvelles fonctionnalités pour votre menu.", headline: "De nouveaux designs pour votre menu", body: "Nous avons ajouté de nouveaux designs premium et des fonctionnalités à AuraMenu. Mettez votre menu à jour et surprenez vos clients.", ctaLabel: "Voir les nouveautés", ctaUrl: `${MENU_SITE}/gallery.html` },
  },
  reminder: {
    label: "Reminder / come back", mascot: "thinking",
    tr: { subject: "{{business}}, menün seni bekliyor 🍽️", preheader: "Birkaç dakikada menünü tamamla.", headline: "Menünü yayına almaya çok yakınsın", body: "Menünü tamamlamak sadece birkaç dakika sürer. Yardıma ihtiyacın olursa bize WhatsApp'tan yazabilirsin.", ctaLabel: "Menüme git", ctaUrl: "{{menu_url}}" },
    en: { subject: "{{business}}, your menu is waiting 🍽️", preheader: "Finish your menu in a few minutes.", headline: "You're close to going live", body: "Finishing your menu only takes a few minutes. If you need help, message us on WhatsApp.", ctaLabel: "Go to my menu", ctaUrl: "{{menu_url}}" },
    ar: { subject: "{{business}}، قائمتك بانتظارك 🍽️", preheader: "أكمل قائمتك في دقائق.", headline: "أنت قريب جداً من نشر قائمتك", body: "إكمال قائمتك يستغرق بضع دقائق فقط. إذا احتجت إلى مساعدة راسلنا عبر واتساب.", ctaLabel: "اذهب إلى قائمتي", ctaUrl: "{{menu_url}}" },
    fr: { subject: "{{business}}, votre menu vous attend 🍽️", preheader: "Terminez votre menu en quelques minutes.", headline: "Vous êtes presque en ligne", body: "Terminer votre menu ne prend que quelques minutes. Besoin d'aide ? Écrivez-nous sur WhatsApp.", ctaLabel: "Aller à mon menu", ctaUrl: "{{menu_url}}" },
  },
  custom: {
    label: "Custom message", mascot: "wave",
    tr: { subject: "AuraMenu'den bir mesaj", preheader: "", headline: "", body: "", ctaLabel: "", ctaUrl: "" },
    en: { subject: "A message from AuraMenu", preheader: "", headline: "", body: "", ctaLabel: "", ctaUrl: "" },
    ar: { subject: "رسالة من AuraMenu", preheader: "", headline: "", body: "", ctaLabel: "", ctaUrl: "" },
    fr: { subject: "Un message d'AuraMenu", preheader: "", headline: "", body: "", ctaLabel: "", ctaUrl: "" },
  },
});

export function templateCatalog() {
  return Object.entries(TEMPLATES).map(([id, t]) => ({
    id, label: t.label, mascot: t.mascot,
    defaults: Object.fromEntries(MAIL_LANGS.map(lang => [lang, { coupon: "", expiry: "", imageUrl: "", ...t[lang] }])),
  }));
}

// Merge admin edits over the template defaults for one language.
export function resolveContent(templateId, lang, content = {}) {
  const template = TEMPLATES[templateId];
  if (!template) return null;
  const base = { coupon: "", expiry: "", imageUrl: "", ...template[lang] };
  const edits = content && typeof content === "object" ? content[lang] : null;
  const out = {};
  for (const field of FIELDS) {
    const max = field === "body" ? 4000 : field.endsWith("Url") ? 600 : 300;
    out[field] = edits && typeof edits[field] === "string" ? clean(edits[field], max) : clean(String(base[field] ?? ""), max);
  }
  return out;
}

function fill(text, vars) {
  return String(text || "").replace(/\{\{\s*(name|business|menu_url)\s*\}\}/g, (_, key) => vars[key] || "");
}

export function renderEmail({ templateId, lang, content, mascot, client = {}, unsubscribeUrl = `${SITE}/api/auramenu-mail/unsubscribe` }) {
  const L = normalizeLang(lang);
  const c = resolveContent(templateId, L, content);
  if (!c) return null;
  const t = COMMON[L];
  const rtl = L === "ar";
  const dir = rtl ? "rtl" : "ltr";
  const align = rtl ? "right" : "left";
  const vars = {
    name: clean(client.contactName, 80) || clean(client.businessName, 80) || ({ tr: "değerli müşterimiz", en: "there", ar: "صديقنا", fr: "cher client" })[L],
    business: clean(client.businessName, 120) || "AuraMenu",
    menu_url: client.slug ? `${MENU_SITE}/${encodeURIComponent(client.slug)}` : MENU_SITE,
  };
  const subject = fill(c.subject, vars).replace(/\s+/g, " ").slice(0, 200) || "AuraMenu";
  const preheader = fill(c.preheader, vars);
  const headline = fill(c.headline, vars);
  const body = fill(c.body, vars);
  const ctaUrl = httpsUrl(fill(c.ctaUrl, vars));
  const imageUrl = httpsUrl(c.imageUrl);
  const pose = MASCOTS.has(mascot) ? mascot : (TEMPLATES[templateId].mascot || "wave");
  const font = rtl ? "Tahoma,Arial,sans-serif" : "Arial,Helvetica,sans-serif";
  const serif = rtl ? "Tahoma,Arial,sans-serif" : "Georgia,'Times New Roman',serif";
  const paragraphs = body.split(/\n{2,}/).map(p => p.trim()).filter(Boolean)
    .map(p => `<p style="margin:0 0 14px 0">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");

  const html = `<!DOCTYPE html>
<html lang="${L}" dir="${dir}"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting"><meta name="color-scheme" content="light"><title>${esc(subject)}</title>
<style>@media only screen and (max-width:620px){.c{width:100%!important}.px{padding-left:20px!important;padding-right:20px!important}.col{display:block!important;width:100%!important;text-align:center!important}.h1{font-size:25px!important;line-height:31px!important}}</style></head>
<body style="margin:0;padding:0;background:#F3EADB">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F3EADB"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" class="c" width="600" cellpadding="0" cellspacing="0" border="0" dir="${dir}" style="width:600px;max-width:600px;background:#FBF5EA;border-radius:16px;overflow:hidden">
<tr><td class="px" style="background:#6B1E2E;padding:18px 32px;font-family:${serif};font-size:24px;font-weight:bold;color:#FBF5EA" align="${align}"><a href="${MENU_SITE}" style="color:#FBF5EA;text-decoration:none">Aura<span style="color:#F2C14E">Menu</span></a></td></tr>
<tr><td class="px" style="padding:30px 32px 6px 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" dir="${dir}"><tr>
<td class="col" width="190" valign="middle" align="center"><img src="${ASSETS}/chef-buddy-${pose}.gif" width="180" height="165" alt="Chef Buddy" style="display:block;margin:0 auto;border:0;font-family:${font};font-size:14px;color:#6B1E2E"></td>
<td class="col" valign="middle" align="${align}" style="padding:8px 4px 0 4px">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;border:2px solid #E8A317;border-radius:14px"><tr><td dir="${dir}" style="padding:13px 17px;font-family:${font};font-size:15px;line-height:22px;color:#3A1A20;text-align:${align}">${esc(fill(t.hello, vars))}<br>${t.buddy}</td></tr></table>
${headline ? `<h1 class="h1" dir="${dir}" style="margin:16px 0 0 0;font-family:${serif};font-size:30px;line-height:37px;color:#6B1E2E;font-weight:bold;text-align:${align}">${esc(headline)}</h1>` : ""}
</td></tr></table></td></tr>
${paragraphs ? `<tr><td class="px" dir="${dir}" style="padding:16px 32px 0 32px;font-family:${font};font-size:16px;line-height:25px;color:#3A1A20;text-align:${align}">${paragraphs}</td></tr>` : ""}
${imageUrl ? `<tr><td class="px" style="padding:10px 32px 4px 32px"><img src="${esc(imageUrl)}" width="536" alt="" style="display:block;width:100%;height:auto;border:0;border-radius:12px"></td></tr>` : ""}
${c.coupon ? `<tr><td class="px" align="center" style="padding:14px 32px 4px 32px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:2px dashed #C7841A;border-radius:12px;background:#FFF6DE"><tr><td align="center" style="padding:16px;font-family:${font}"><div style="font-size:13px;letter-spacing:1px;color:#6B1E2E">${esc(t.code)}</div><div style="font-family:'Courier New',monospace;font-size:28px;font-weight:bold;color:#6B1E2E;letter-spacing:3px;padding:6px 0" dir="ltr">${esc(c.coupon)}</div>${c.expiry ? `<div style="font-size:13px;color:#7A5A60">${esc(t.until)}: <span dir="ltr">${esc(c.expiry)}</span></div>` : ""}</td></tr></table></td></tr>` : ""}
${ctaUrl && c.ctaLabel ? `<tr><td align="center" style="padding:22px 32px 30px 32px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#6B1E2E" style="border-radius:999px"><a href="${esc(ctaUrl)}" style="display:inline-block;padding:15px 36px;font-family:${font};font-size:16px;font-weight:bold;color:#FBF5EA;text-decoration:none;border-radius:999px">${esc(fill(c.ctaLabel, vars))}</a></td></tr></table></td></tr>` : `<tr><td style="padding:12px"></td></tr>`}
<tr><td class="px" dir="${dir}" style="background:#6B1E2E;padding:18px 32px;font-family:${font};color:#FBF5EA;font-size:14px;line-height:22px" align="center">${esc(t.plans)}</td></tr>
<tr><td class="px" dir="${dir}" style="padding:22px 32px;font-family:${font};font-size:12px;line-height:18px;color:#7A5A60" align="center">
<img src="${ASSETS}/chef-buddy-small.png" width="48" height="44" alt="" style="display:block;margin:0 auto 10px auto;border:0">
AuraMenu · AuraDigital · İstanbul<br><a href="${MENU_SITE}" style="color:#6B1E2E">auramenu.space</a><br><br>${esc(t.footer)}<br><a href="${esc(unsubscribeUrl)}" style="color:#7A5A60">${esc(t.unsub)}</a>
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    fill(t.hello, vars).replace(/<[^>]+>/g, ""), "", headline, "", body,
    c.coupon ? `\n${t.code}: ${c.coupon}${c.expiry ? ` (${t.until}: ${c.expiry})` : ""}` : "",
    ctaUrl && c.ctaLabel ? `\n${fill(c.ctaLabel, vars)}: ${ctaUrl}` : "",
    "", "AuraMenu · auramenu.space", `${t.unsub}: ${unsubscribeUrl}`,
  ].filter(line => line !== undefined).join("\n").replace(/\n{3,}/g, "\n\n");
  return { subject, html, text, lang: L };
}

/* ------------------------------------------------------------------ data */

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function prefsFor(db, menuId) {
  let row = await db.prepare("SELECT * FROM auramenu_mail_prefs WHERE menu_id=? LIMIT 1").bind(menuId).first();
  if (!row) {
    await db.prepare("INSERT OR IGNORE INTO auramenu_mail_prefs (menu_id, unsub_token) VALUES (?, ?)").bind(menuId, randomToken()).run();
    row = await db.prepare("SELECT * FROM auramenu_mail_prefs WHERE menu_id=? LIMIT 1").bind(menuId).first();
  }
  return row;
}

const CLIENT_SQL = "SELECT r.id, r.slug, r.business_name, r.contact_name, r.email, r.interface_language, r.status, r.payment_status, r.created_at, " +
  "p.email_lang, COALESCE(p.unsubscribed,0) AS unsubscribed, b.plan_id, " +
  "(SELECT MAX(l.created_at) FROM auramenu_mail_log l WHERE l.menu_id=r.id AND l.status='sent') AS last_sent_at " +
  "FROM auramenu_requests r LEFT JOIN auramenu_mail_prefs p ON p.menu_id=r.id LEFT JOIN auramenu_billing b ON b.menu_id=r.id";

function mapClient(row) {
  const email = clean(row.email, 254).toLowerCase();
  return {
    id: row.id, slug: row.slug || "", businessName: row.business_name || "", contactName: row.contact_name || "",
    email, hasEmail: validEmail(email),
    lang: normalizeLang(row.email_lang || row.interface_language),
    langSource: row.email_lang ? "set" : "account",
    status: row.status || "", paymentStatus: row.payment_status || "", plan: row.plan_id || "",
    unsubscribed: Boolean(Number(row.unsubscribed)), lastSentAt: row.last_sent_at || "", createdAt: row.created_at || "",
  };
}

async function readBody(request, limit = 65536) {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > limit) return { error: "Request is too large." };
  try { return { value: JSON.parse(raw || "{}") }; } catch { return { error: "Invalid JSON." }; }
}

async function resendBatch(env, messages, idempotencyKey) {
  const response = await fetch(RESEND_BATCH, {
    method: "POST",
    signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
    body: JSON.stringify(messages),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(clean(result?.message || result?.name || `resend_http_${response.status}`, 200));
    error.status = response.status;
    throw error;
  }
  return Array.isArray(result?.data) ? result.data : [];
}

function message({ to, rendered, unsubscribeUrl, oneClickUrl }) {
  return {
    from: FROM, to: [to], subject: rendered.subject, html: rendered.html, text: rendered.text,
    reply_to: "auramenu@auradigitalworks.com",
    headers: { "List-Unsubscribe": `<${oneClickUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    tags: [{ name: "product", value: "auramenu" }],
  };
}

/* ------------------------------------------------------------------ unsubscribe */

const UNSUB_COPY = {
  tr: ["Abonelikten çık", "AuraMenu kampanya e-postalarını artık almak istemiyor musun?", "Evet, çıkmak istiyorum", "Tamam! Artık kampanya e-postası almayacaksın.", "Bu bağlantı geçersiz."],
  en: ["Unsubscribe", "Stop receiving AuraMenu offer emails?", "Yes, unsubscribe me", "Done! You won't receive offer emails anymore.", "This link is not valid."],
  ar: ["إلغاء الاشتراك", "هل تريد إيقاف رسائل عروض AuraMenu؟", "نعم، ألغِ اشتراكي", "تم! لن تصلك رسائل العروض بعد الآن.", "هذا الرابط غير صالح."],
  fr: ["Se désabonner", "Ne plus recevoir les offres AuraMenu ?", "Oui, me désabonner", "C'est fait ! Vous ne recevrez plus nos offres.", "Ce lien n'est pas valide."],
};
function unsubPage(lang, state, token = "") {
  const L = normalizeLang(lang), c = UNSUB_COPY[L], rtl = L === "ar";
  const inner = state === "ask"
    ? `<p>${esc(c[1])}</p><form method="post" action="/api/auramenu-mail/unsubscribe"><input type="hidden" name="t" value="${esc(token)}"><button type="submit">${esc(c[2])}</button></form>`
    : `<p>${esc(state === "done" ? c[3] : c[4])}</p>`;
  const html = `<!doctype html><html lang="${L}" dir="${rtl ? "rtl" : "ltr"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(c[0])} · AuraMenu</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#F3EADB;font-family:Arial,Helvetica,sans-serif;color:#3A1A20}main{background:#FBF5EA;max-width:420px;margin:20px;padding:32px;border-radius:16px;text-align:center;box-shadow:0 10px 30px rgba(107,30,46,.12)}img{width:150px;height:auto}h1{color:#6B1E2E;font-family:Georgia,serif}button{background:#6B1E2E;color:#FBF5EA;border:0;border-radius:999px;padding:13px 28px;font-size:16px;font-weight:bold;cursor:pointer}</style></head>
<body><main><img src="/email/auramenu/chef-buddy-${state === "done" ? "thinking" : "wave"}.gif" alt="Chef Buddy"><h1>${esc(c[0])}</h1>${inner}</main></body></html>`;
  return new Response(html, { status: state === "invalid" ? 404 : 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

async function handleUnsubscribe(request, env, url) {
  let token = clean(url.searchParams.get("t"), 80);
  const oneClick = url.searchParams.get("one") === "1";
  if (request.method === "POST" && !token) {
    const form = await request.formData().catch(() => null);
    token = clean(form?.get("t") || "", 80);
  }
  const row = /^[A-Za-z0-9_-]{20,64}$/.test(token)
    ? await env.DB.prepare("SELECT p.menu_id, p.email_lang, r.interface_language FROM auramenu_mail_prefs p LEFT JOIN auramenu_requests r ON r.id=p.menu_id WHERE p.unsub_token=? LIMIT 1").bind(token).first()
    : null;
  const lang = normalizeLang(row?.email_lang || row?.interface_language || url.searchParams.get("lang"));
  if (!row) return request.method === "POST" && oneClick ? json({ ok: false }, 404) : unsubPage(lang, "invalid");
  if (request.method === "GET") return unsubPage(lang, "ask", token); // GET never unsubscribes (link scanners).
  await env.DB.prepare("UPDATE auramenu_mail_prefs SET unsubscribed=1, unsubscribed_at=datetime('now'), updated_at=datetime('now') WHERE menu_id=?").bind(row.menu_id).run();
  return oneClick ? json({ ok: true }) : unsubPage(lang, "done");
}

/* ------------------------------------------------------------------ router */

export async function handleAuraMenuMail(request, env) {
  const url = new URL(request.url);
  const isAdmin = url.pathname.startsWith("/api/admin/auramenu-mail");
  const isPublic = url.pathname === "/api/auramenu-mail/unsubscribe";
  if (!isAdmin && !isPublic) return null;
  if (!env.DB) return json({ error: "Service unavailable." }, 503);
  await ensureMailSchema(env.DB);

  if (isPublic) {
    if (!["GET", "POST"].includes(request.method)) return json({ error: "Method not allowed." }, 405);
    return handleUnsubscribe(request, env, url);
  }

  const admin = await getAuthenticatedAdmin(request, env.DB);
  if (!admin) return json({ error: "Unauthorized." }, 401);
  const writer = admin.role === "owner" || admin.role === "manager";
  const path = url.pathname.slice("/api/admin/auramenu-mail".length) || "/";

  if (request.method !== "GET" && !sameOrigin(request)) return json({ error: "Invalid request origin." }, 403);

  if (path === "/clients" && request.method === "GET") {
    const rows = await env.DB.prepare(CLIENT_SQL + " ORDER BY r.created_at DESC LIMIT 500").all();
    return json({
      clients: (rows.results || []).map(mapClient),
      languages: MAIL_LANGS,
      templates: templateCatalog(),
      configured: Boolean(env.RESEND_API_KEY),
      from: FROM,
      maxRecipients: MAX_RECIPIENTS,
      canSend: writer,
    });
  }

  const langMatch = path.match(/^\/clients\/([A-Za-z0-9_-]{1,80})$/);
  if (langMatch && request.method === "PATCH") {
    if (!writer) return json({ error: "Read-only account." }, 403);
    const body = await readBody(request, 2048);
    if (body.error) return json({ error: body.error }, 400);
    const lang = String(body.value.lang || "");
    if (!MAIL_LANGS.includes(lang)) return json({ error: "Unsupported language." }, 400);
    const exists = await env.DB.prepare("SELECT id FROM auramenu_requests WHERE id=? LIMIT 1").bind(langMatch[1]).first();
    if (!exists) return json({ error: "Client not found." }, 404);
    await prefsFor(env.DB, langMatch[1]);
    await env.DB.prepare("UPDATE auramenu_mail_prefs SET email_lang=?, updated_at=datetime('now') WHERE menu_id=?").bind(lang, langMatch[1]).run();
    const row = await env.DB.prepare(CLIENT_SQL + " WHERE r.id=? LIMIT 1").bind(langMatch[1]).first();
    return json({ client: mapClient(row) });
  }

  if (path === "/preview" && request.method === "POST") {
    const body = await readBody(request);
    if (body.error) return json({ error: body.error }, 400);
    const { template, lang, content, mascot, menuId } = body.value;
    if (!TEMPLATES[template]) return json({ error: "Unknown template." }, 400);
    let client = { contactName: "Ayşe", businessName: "Café Lale", slug: "cafe-lale" };
    if (menuId) {
      const row = await env.DB.prepare(CLIENT_SQL + " WHERE r.id=? LIMIT 1").bind(clean(menuId, 80)).first();
      if (row) client = mapClient(row);
    }
    const rendered = renderEmail({ templateId: template, lang, content, mascot, client });
    return json({ subject: rendered.subject, html: rendered.html, lang: rendered.lang });
  }

  if ((path === "/send" || path === "/test") && request.method === "POST") {
    if (!writer) return json({ error: "Only owners and managers can send emails." }, 403);
    if (!env.RESEND_API_KEY) return json({ error: "Email sending is not configured (RESEND_API_KEY missing)." }, 503);
    const body = await readBody(request);
    if (body.error) return json({ error: body.error }, 400);
    const { template, content, mascot } = body.value;
    if (!TEMPLATES[template]) return json({ error: "Unknown template." }, 400);
    const batchId = crypto.randomUUID();
    const actor = clean(admin.username, 80);

    if (path === "/test") {
      const to = clean(body.value.to, 254).toLowerCase();
      if (!validEmail(to)) return json({ error: "Enter a valid test email address." }, 400);
      const lang = normalizeLang(body.value.lang);
      const rendered = renderEmail({ templateId: template, lang, content, mascot, client: { contactName: "Test", businessName: "Café Lale", slug: "cafe-lale" } });
      rendered.subject = `[TEST] ${rendered.subject}`;
      try {
        const [result] = await resendBatch(env, [message({ to, rendered, unsubscribeUrl: `${SITE}/api/auramenu-mail/unsubscribe`, oneClickUrl: `${SITE}/api/auramenu-mail/unsubscribe?one=1` })], `auramenu-test/${batchId}`);
        return json({ sent: 1, id: result?.id || "" });
      } catch (error) {
        return json({ error: `Resend rejected the test email: ${error.message}` }, 502);
      }
    }

    const ids = [...new Set((Array.isArray(body.value.menuIds) ? body.value.menuIds : []).map(id => clean(String(id), 80)).filter(Boolean))];
    if (!ids.length) return json({ error: "Choose at least one client." }, 400);
    if (ids.length > MAX_RECIPIENTS) return json({ error: `You can send to at most ${MAX_RECIPIENTS} clients at once.` }, 400);

    const recipients = [], skipped = [], seen = new Set();
    for (const id of ids) {
      const row = await env.DB.prepare(CLIENT_SQL + " WHERE r.id=? LIMIT 1").bind(id).first();
      if (!row) { skipped.push({ id, reason: "not_found" }); continue; }
      const client = mapClient(row);
      if (!client.hasEmail) { skipped.push({ id, name: client.businessName, reason: "no_email" }); continue; }
      if (client.unsubscribed) { skipped.push({ id, name: client.businessName, reason: "unsubscribed" }); continue; }
      if (seen.has(client.email)) { skipped.push({ id, name: client.businessName, reason: "duplicate_email" }); continue; }
      seen.add(client.email);
      const prefs = await prefsFor(env.DB, id);
      const unsubscribeUrl = `${SITE}/api/auramenu-mail/unsubscribe?t=${encodeURIComponent(prefs.unsub_token)}`;
      const rendered = renderEmail({ templateId: template, lang: client.lang, content, mascot, client, unsubscribeUrl });
      recipients.push({ client, rendered, msg: message({ to: client.email, rendered, unsubscribeUrl, oneClickUrl: `${unsubscribeUrl}&one=1` }) });
    }
    if (!recipients.length) return json({ sent: 0, failed: 0, skipped, batchId });

    let results = [], failure = "";
    try { results = await resendBatch(env, recipients.map(r => r.msg), `auramenu-batch/${batchId}`); }
    catch (error) { failure = error.message || "send_failed"; }

    const logs = recipients.map((r, index) => {
      const ok = !failure && results[index]?.id;
      return env.DB.prepare("INSERT INTO auramenu_mail_log (id, batch_id, menu_id, email, lang, template, subject, status, provider_id, error, actor) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
        .bind(crypto.randomUUID(), batchId, r.client.id, r.client.email, r.rendered.lang, template, r.rendered.subject, ok ? "sent" : "failed", ok ? clean(results[index].id, 120) : null, ok ? null : clean(failure || "no_id", 200), actor);
    });
    await env.DB.batch(logs);
    const sent = failure ? 0 : results.filter(item => item?.id).length;
    const byLang = recipients.reduce((acc, r) => ({ ...acc, [r.rendered.lang]: (acc[r.rendered.lang] || 0) + 1 }), {});
    if (failure) return json({ error: `Resend rejected the batch: ${failure}`, sent: 0, failed: recipients.length, skipped, batchId }, 502);
    return json({ sent, failed: recipients.length - sent, skipped, byLang, batchId });
  }

  if (path === "/history" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT batch_id, template, MIN(created_at) AS created_at, actor, SUM(CASE WHEN status='sent' THEN 1 ELSE 0 END) AS sent, SUM(CASE WHEN status!='sent' THEN 1 ELSE 0 END) AS failed, GROUP_CONCAT(DISTINCT lang) AS langs FROM auramenu_mail_log GROUP BY batch_id, template, actor ORDER BY created_at DESC LIMIT 30").all();
    return json({ batches: rows.results || [] });
  }

  return json({ error: "Not found." }, 404);
}
