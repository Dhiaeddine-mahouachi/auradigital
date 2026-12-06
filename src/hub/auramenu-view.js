// AuraHub → AuraMenu: the same menus the account sees in AuraMenu Studio (owner and staff roles).
const copy = {
  en: { title: 'AuraMenu', intro: 'Your restaurant menus and the menus you help manage.', empty: 'No AuraMenu menus on this account yet. Menus you open in AuraMenu Studio while signed in appear here.', create: 'Create a menu', open: 'Open in Studio', view: 'View menu', roles: { owner: 'Owner', manager: 'Manager', editor: 'Editor' }, live: 'Live', waiting: 'Waiting for approval', unpaid: 'Waiting for payment', error: 'Your menus could not be loaded. Try again.' },
  tr: { title: 'AuraMenu', intro: 'Restoran menülerin ve yönetmene yardım ettiğin menüler.', empty: 'Bu hesapta henüz AuraMenu menüsü yok. Giriş yapmışken AuraMenu Studio’da açtığın menüler burada görünür.', create: 'Menü oluştur', open: 'Studio’da aç', view: 'Menüyü gör', roles: { owner: 'Sahip', manager: 'Yönetici', editor: 'Editör' }, live: 'Yayında', waiting: 'Onay bekliyor', unpaid: 'Ödeme bekliyor', error: 'Menüler yüklenemedi. Tekrar dene.' },
  fr: { title: 'AuraMenu', intro: 'Vos menus de restaurant et ceux que vous aidez à gérer.', empty: 'Aucun menu AuraMenu sur ce compte. Les menus ouverts dans AuraMenu Studio en étant connecté apparaissent ici.', create: 'Créer un menu', open: 'Ouvrir dans Studio', view: 'Voir le menu', roles: { owner: 'Propriétaire', manager: 'Gérant', editor: 'Éditeur' }, live: 'En ligne', waiting: 'En attente de validation', unpaid: 'En attente de paiement', error: 'Impossible de charger vos menus. Réessayez.' },
  ar: { title: 'AuraMenu', intro: 'قوائم مطعمك والقوائم التي تساعد في إدارتها.', empty: 'لا توجد قوائم AuraMenu في هذا الحساب بعد. القوائم التي تفتحها في استوديو AuraMenu بعد تسجيل الدخول تظهر هنا.', create: 'أنشئ قائمة', open: 'افتح في الاستوديو', view: 'عرض القائمة', roles: { owner: 'المالك', manager: 'مدير', editor: 'محرر' }, live: 'منشورة', waiting: 'بانتظار الموافقة', unpaid: 'بانتظار الدفع', error: 'تعذر تحميل القوائم. حاول مجدداً.' },
};
// Use the environment-specific Studio address returned by our own backend.
// Always use the PKCE bridge: a cached AuraMenu session may belong to another account.
export function studioSignIn(studio, lang) {
  const url = new URL(studio);
  const trusted = url.hostname === 'auramenu.space' || url.hostname === 'www.auramenu.space'
    || url.hostname === 'staging.auramenu.space'
    || /^auramenu-staging\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname);
  if (!trusted || url.protocol !== 'https:' || url.port || url.username || url.password || url.pathname !== '/studio.html') throw Error('Invalid Studio address');
  const language = ['tr','en','ar'].includes(lang) ? lang : 'en';
  return url.origin + '/signin.html?' + new URLSearchParams({ from:'hub', lang:language, next:'studio.html?lang='+language });
}
export async function renderAuraMenus({ host, lang, esc }) {
  const c = copy[lang] || copy.en;
  host.innerHTML = `<section class="os-card"><p class="os-muted" role="status">${esc(c.open)}…</p></section>`;
  try {
    const response = await fetch('/api/auramenu/hub/menus', { credentials:'same-origin', cache:'no-store', signal:AbortSignal.timeout(8000) });
    if (!response.ok) throw Error(String(response.status));
    const data = await response.json();
    if (!host.isConnected) return;
    location.replace(studioSignIn(data.studio, lang));
  } catch {
    if (!host.isConnected) return;
    host.innerHTML = `<section class="os-card"><p class="os-muted" role="alert">${esc(c.error)}</p><button class="os-btn is-primary is-sm" type="button" data-studio-retry>${esc(c.open)}</button></section>`;
    host.querySelector('[data-studio-retry]')?.addEventListener('click', () => void renderAuraMenus({host,lang,esc}));
  }
}
