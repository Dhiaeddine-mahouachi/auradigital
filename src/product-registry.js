// Shared product registry for Admin 2.0.
//
// status:
//   active  – administration backed by real records in this repository
//   partial – some records exist, but the module lacks integrations listed in `missing`
//   planned – no authoritative backend in this repository; shown as planned, never as operational
//
// `requests` lists the tables that hold customer requests for the product, with
// the column holding the lifecycle status. The command center counts pending
// requests from these tables only when they exist.

export const PRODUCTS = Object.freeze([
  {
    key: "auramenu", name: "AuraMenu", icon: "◫", status: "active", adminView: "auramenu",
    sources: ["auramenu_requests", "auramenu_billing", "auramenu_menu_owners", "auramenu_edit_access"],
    requests: { table: "auramenu_requests", status: "status", pending: "pending", payment: "payment_status" },
    missing: ["QR/NFC scan analytics", "storage usage per menu", "menu version history"],
  },
  {
    key: "websites", name: "Websites", icon: "◎", status: "partial", adminView: "quicksite",
    sources: ["quicksite_projects", "clients (service = website)"],
    requests: { table: "quicksite_projects", status: "status", pending: "pending", payment: "payment_status" },
    missing: ["domain/SSL registry", "hosting inventory", "deployment history", "uptime checks"],
  },
  {
    key: "aurapops", name: "AuraPops", icon: "✦", status: "active", adminView: "aurapops",
    sources: ["aurapops", "aurapop_images"],
    requests: { table: "aurapops", status: "status", pending: "pending", payment: "payment_status" },
    missing: ["scan analytics", "subscription records"],
  },
  {
    key: "nfc-shop", name: "NFC Shop", icon: "▣", status: "active", adminView: "nfc",
    sources: ["nfc_requests", "shop_bank_orders", "orders (type = NFC)"],
    requests: { table: "nfc_requests", status: "status", pending: "pending", payment: "payment_status" },
    missing: ["inventory", "suppliers", "manufacturing costs", "delivery tracking"],
  },
  {
    key: "auraweddings", name: "AuraWeddings", icon: "♡", status: "partial", adminView: null,
    sources: ["wedding_invitations", "wedding_rsvps"],
    requests: null,
    missing: ["admin list of invitations", "payments linked to invitations", "expiration dates"],
  },
  {
    key: "auracontrol", name: "AuraControl", icon: "⚙", status: "planned", adminView: null,
    sources: [],
    requests: null,
    missing: ["AuraControl runs outside this repository; an authorised read API is required before any data is shown"],
  },
  {
    key: "other", name: "Other services", icon: "◈", status: "active", adminView: "orders",
    sources: ["orders", "clients"],
    requests: null,
    missing: [],
  },
]);

export function productByKey(key) {
  return PRODUCTS.find(product => product.key === key) || null;
}

export function publicRegistry() {
  return PRODUCTS.map(({ key, name, icon, status, adminView, sources, missing }) => ({
    key, name, icon, status, adminView, sources: [...sources], missing: [...missing],
  }));
}
