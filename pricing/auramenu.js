// Canonical prices for new AuraMenu purchases. Billing rows retain their original terms.
export const AURAMENU_CURRENCY = 'TRY';
export const MENU_PLANS = Object.freeze({
  starter: { id: 'starter', name: 'Standard', amount: 399, interval: 'monthly', months: 1, hostingAmount: 0, designTier: 'standard' },
  pro: { id: 'pro', name: 'Premium', amount: 599, interval: 'monthly', months: 1, hostingAmount: 0, designTier: 'premium' },
  annual: { id: 'annual', name: 'Annual', amount: 2500, interval: 'yearly', months: 12, hostingAmount: 0, designTier: 'standard' },
  // No longer sold (replaced by Annual on 2026-11-27). Kept so existing one-time contracts renew on their original terms.
  onetime: { id: 'onetime', name: 'One-time', amount: 2500, interval: 'one-time', months: 6, hostingAmount: 200, legacy: true },
});
export const OFFERED_MENU_PLANS = Object.freeze(Object.values(MENU_PLANS).filter(plan => !plan.legacy));
export const AURAMENU_NFC_PRODUCTS = Object.freeze([
  { id: 'review-card', amount: 600, cards: 1 },
  { id: 'table-card', amount: 200, cards: 1 },
  { id: 'table-pack', amount: 1500, cards: 10 },
]);
