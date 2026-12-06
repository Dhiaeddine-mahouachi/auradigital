// Admin 2.0 command center API.
//
// Routes (all require an authenticated administrator; capabilities are
// enforced server-side through admin-permissions.js):
//   GET  /api/admin/v2/me                  – current user + capabilities
//   GET  /api/admin/v2/registry            – product registry (active / partial / planned)
//   GET  /api/admin/v2/command-center      – executive metrics from real records
//   GET  /api/admin/v2/finance/payments    – payment ledger (finance.view)
//   POST /api/admin/v2/finance/payments    – register a payment (finance.write)
//   POST /api/admin/v2/finance/payments/:id/void – void a payment, never delete (finance.write)
//   PUT  /api/admin/v2/finance/targets     – set a monthly revenue target (finance.targets)
//
// Metric rules: every number is computed from stored records. When the data
// needed for a metric is not recorded, the metric is null with a reason; it is
// never estimated. Amounts are reported per currency; no conversion is applied
// until explicit conversion-rate records exist.

import { json, readJson, ApiError } from "./http.js";
import { getAuthenticatedAdmin, sameOrigin } from "./security.js";
import { can, capabilitiesFor, requireCapability } from "./admin-permissions.js";
import { PRODUCTS, publicRegistry, productByKey } from "./product-registry.js";

const PREFIX = "/api/admin/v2/";
const CURRENCIES = new Set(["TRY", "USD", "EUR", "TND"]);
const METHODS = new Set(["bank_transfer", "cash", "card", "iyzico", "paypal", "other"]);
const BODY_BYTES = 8 * 1024;
const NO_STORE = { "Cache-Control": "no-store" };

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS admin_payments (id TEXT PRIMARY KEY NOT NULL, client_id INTEGER, invoice_id INTEGER, product_key TEXT NOT NULL DEFAULT 'other', amount_minor INTEGER NOT NULL CHECK (amount_minor > 0), currency TEXT NOT NULL DEFAULT 'TRY' CHECK (currency IN ('TRY','USD','EUR','TND')), received_at TEXT NOT NULL, method TEXT NOT NULL DEFAULT 'bank_transfer', reference TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')), voided_at TEXT, voided_by TEXT)",
  "CREATE INDEX IF NOT EXISTS idx_admin_payments_received ON admin_payments(received_at)",
  "CREATE TABLE IF NOT EXISTS admin_revenue_targets (period TEXT NOT NULL CHECK (length(period) = 7), product_key TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'TRY' CHECK (currency IN ('TRY','USD','EUR','TND')), amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (period, product_key, currency))",
];
let schemaReady = false;

async function ensureSchema(db) {
  if (schemaReady) return;
  for (const sql of SCHEMA) await db.prepare(sql).run();
  schemaReady = true;
}

// Tests run several in-memory databases in one process.
export function resetCommandCenterSchemaCache() { schemaReady = false; }

function isMissingTable(error) {
  return /no such table|no such column/i.test(String(error?.message || error));
}

async function first(db, sql, ...args) {
  try { return await db.prepare(sql).bind(...args).first(); }
  catch (error) { if (isMissingTable(error)) return undefined; throw error; }
}

async function all(db, sql, ...args) {
  try { return (await db.prepare(sql).bind(...args).all()).results || []; }
  catch (error) { if (isMissingTable(error)) return undefined; throw error; }
}

const isoDate = date => date.toISOString().slice(0, 10);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function periodBoundaries(now = new Date()) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const weekday = (today.getUTCDay() + 6) % 7; // Monday = 0
  const weekStart = new Date(today); weekStart.setUTCDate(today.getUTCDate() - weekday);
  const monthStart = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  const in7 = new Date(today); in7.setUTCDate(today.getUTCDate() + 7);
  const in30 = new Date(today); in30.setUTCDate(today.getUTCDate() + 30);
  return {
    today: isoDate(today), weekStart: isoDate(weekStart), monthStart: isoDate(monthStart),
    yearStart: isoDate(yearStart), in7: isoDate(in7), in30: isoDate(in30),
    period: isoDate(today).slice(0, 7),
  };
}

function parseRange(url, bounds) {
  const from = url.searchParams.get("from") || bounds.monthStart;
  const to = url.searchParams.get("to") || bounds.today;
  if (!DATE_RE.test(from) || !DATE_RE.test(to) || from > to) throw new ApiError(400, "Use from/to dates as YYYY-MM-DD with from ≤ to.");
  return { from, to };
}

const byCurrency = rows => rows === undefined ? null : Object.fromEntries(rows.map(row => [row.currency, Number(row.total || 0) / 100]));

async function collected(db, from, to) {
  return byCurrency(await all(db,
    "SELECT currency, SUM(amount_minor) AS total FROM admin_payments WHERE voided_at IS NULL AND received_at >= ? AND received_at <= ? GROUP BY currency ORDER BY currency",
    from, to + "T23:59:59"));
}

async function financeMetrics(db, bounds, range) {
  const [today, week, month, year, inRange, byProduct] = await Promise.all([
    collected(db, bounds.today, bounds.today),
    collected(db, bounds.weekStart, bounds.today),
    collected(db, bounds.monthStart, bounds.today),
    collected(db, bounds.yearStart, bounds.today),
    collected(db, range.from, range.to),
    all(db, "SELECT product_key AS product, currency, SUM(amount_minor) AS total FROM admin_payments WHERE voided_at IS NULL AND received_at >= ? AND received_at <= ? GROUP BY product_key, currency ORDER BY total DESC", range.from, range.to + "T23:59:59"),
  ]);
  const outstanding = await first(db, "SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount FROM invoices WHERE status NOT IN ('paid','cancelled','draft')");
  const overdue = await first(db, "SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount FROM invoices WHERE status NOT IN ('paid','cancelled','draft') AND due_date IS NOT NULL AND due_date <> '' AND due_date < ?", bounds.today);
  const legacyPaid = await first(db, "SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS amount FROM invoices WHERE status = 'paid'");
  const expensesMonth = await first(db, "SELECT COALESCE(SUM(amount),0) AS amount FROM expenses WHERE date >= ? AND date <= ?", bounds.monthStart, bounds.today);
  const expensesRange = await first(db, "SELECT COALESCE(SUM(amount),0) AS amount FROM expenses WHERE date >= ? AND date <= ?", range.from, range.to);
  const subs = await first(db, "SELECT COUNT(*) AS count, COALESCE(SUM(CASE WHEN interval = 'weekly' THEN amount * 52.0 / 12 WHEN interval = 'annual' OR interval = 'yearly' THEN amount / 12.0 ELSE amount END),0) AS mrr FROM subscriptions WHERE status = 'active'");
  const renewals = await all(db,
    "SELECT s.id, s.plan, s.amount, s.interval, s.next_billing_date AS date, c.id AS clientId, COALESCE(NULLIF(c.company,''), c.name) AS client FROM subscriptions s LEFT JOIN clients c ON c.id = s.client_id WHERE s.status = 'active' AND s.next_billing_date IS NOT NULL AND s.next_billing_date <> '' AND s.next_billing_date <= ? ORDER BY s.next_billing_date LIMIT 20",
    bounds.in30);
  const target = await first(db, "SELECT amount_minor, currency FROM admin_revenue_targets WHERE period = ? AND product_key = '' ORDER BY CASE currency WHEN 'TRY' THEN 0 ELSE 1 END LIMIT 1", bounds.period);

  const mrr = subs === undefined ? null : Math.round(Number(subs.mrr || 0) * 100) / 100;
  const tryMonth = month?.TRY ?? 0;
  const targetBlock = target ? {
    period: bounds.period, currency: target.currency, amount: Number(target.amount_minor) / 100,
    collected: month?.[target.currency] ?? 0,
    progress: Number(target.amount_minor) > 0 ? Math.min(999, Math.round(((month?.[target.currency] ?? 0) * 100) / (Number(target.amount_minor) / 100))) : null,
  } : null;

  return {
    collected: { today, week, month, year, range: inRange, source: "admin_payments (dated payment ledger)" },
    revenueByProduct: byProduct === undefined ? null : byProduct.map(row => ({ product: row.product, name: productByKey(row.product)?.name || row.product, currency: row.currency, amount: Number(row.total) / 100 })),
    legacyPaidInvoices: legacyPaid === undefined ? null : {
      count: Number(legacyPaid.count), amount: Number(legacyPaid.amount), currency: "TRY",
      note: "Invoices marked paid before the payment ledger have no payment date, so they are excluded from period totals.",
    },
    outstandingInvoices: outstanding === undefined ? null : { count: Number(outstanding.count), amount: Number(outstanding.amount), currency: "TRY" },
    overdueInvoices: overdue === undefined ? null : { count: Number(overdue.count), amount: Number(overdue.amount), currency: "TRY" },
    expenses: {
      month: expensesMonth === undefined ? null : Number(expensesMonth.amount), range: expensesRange === undefined ? null : Number(expensesRange.amount), currency: "TRY",
    },
    netCashMonth: month === null || expensesMonth === undefined ? null : {
      amount: Math.round((tryMonth - Number(expensesMonth.amount)) * 100) / 100, currency: "TRY",
      basis: "TRY payments collected this month minus TRY expenses recorded this month (cash basis, before tax).",
    },
    grossProfit: null,
    grossProfitReason: "Cost of goods per product is not recorded yet.",
    mrr: mrr === null ? null : { amount: mrr, currency: "TRY", basis: "Active subscriptions; weekly × 52 / 12." },
    arr: mrr === null ? null : { amount: Math.round(mrr * 12 * 100) / 100, currency: "TRY" },
    activeSubscriptions: subs === undefined ? null : Number(subs.count),
    upcomingRenewals: renewals === undefined ? null : renewals.map(r => ({ ...r, amount: Number(r.amount), overdue: r.date < bounds.today })),
    target: targetBlock,
  };
}

async function pendingRequests(db) {
  const results = [];
  for (const product of PRODUCTS) {
    if (!product.requests) continue;
    const { table, status, pending, payment } = product.requests;
    const row = await first(db, `SELECT COUNT(*) AS total, SUM(CASE WHEN ${payment} = 'paid' THEN 1 ELSE 0 END) AS paid FROM ${table} WHERE ${status} = ?`, pending);
    results.push({ product: product.key, name: product.name, view: product.adminView, pending: row === undefined ? null : Number(row.total || 0), paidAwaitingApproval: row === undefined ? null : Number(row.paid || 0) });
  }
  return results;
}

async function salesMetrics(db, bounds, range) {
  const leads = await first(db, "SELECT COUNT(*) AS count FROM clients WHERE status = 'lead' AND substr(created_at,1,10) >= ? AND substr(created_at,1,10) <= ?", range.from, range.to);
  const active = await first(db, "SELECT COUNT(*) AS count FROM clients WHERE status = 'active'");
  const openLeads = await first(db, "SELECT COUNT(*) AS count FROM clients WHERE status = 'lead'");
  const closed = await first(db, "SELECT SUM(CASE WHEN stage = 'won' THEN 1 ELSE 0 END) AS won, SUM(CASE WHEN stage = 'lost' THEN 1 ELSE 0 END) AS lost FROM ops_pipeline");
  const won = Number(closed?.won || 0), lost = Number(closed?.lost || 0);
  return {
    newLeads: leads === undefined ? null : Number(leads.count),
    openLeads: openLeads === undefined ? null : Number(openLeads.count),
    activeCustomers: active === undefined ? null : Number(active.count),
    winRate: closed === undefined || won + lost === 0 ? null : { percent: Math.round((won / (won + lost)) * 100), won, lost, basis: "Closed deals in the Operations pipeline (won ÷ won + lost)." },
  };
}

async function operationsMetrics(db, bounds) {
  const overdueTasks = await all(db, "SELECT t.id, t.title, t.due_date AS dueDate, t.priority, COALESCE(NULLIF(c.company,''), c.name) AS client FROM ops_tasks t LEFT JOIN clients c ON c.id = t.client_id WHERE t.status <> 'done' AND t.due_date IS NOT NULL AND t.due_date <> '' AND t.due_date < ? ORDER BY t.due_date LIMIT 20", bounds.today);
  const openOrders = await first(db, "SELECT COUNT(*) AS count FROM orders WHERE status NOT IN ('completed','cancelled')");
  const overdueOrders = await first(db, "SELECT COUNT(*) AS count FROM orders WHERE status NOT IN ('completed','cancelled') AND due_date IS NOT NULL AND due_date <> '' AND due_date < ?", bounds.today);
  return {
    overdueTasks: overdueTasks === undefined ? null : overdueTasks,
    openOrders: openOrders === undefined ? null : Number(openOrders.count),
    overdueOrders: overdueOrders === undefined ? null : Number(overdueOrders.count),
    pendingRequests: await pendingRequests(db),
  };
}

function priorityActions(finance, ops) {
  const actions = [];
  for (const request of ops.pendingRequests) {
    if (request.paidAwaitingApproval) actions.push({ severity: "high", kind: "approval", title: `${request.paidAwaitingApproval} paid ${request.name} request${request.paidAwaitingApproval === 1 ? "" : "s"} awaiting approval`, view: request.view });
  }
  if (finance?.overdueInvoices?.count) actions.push({ severity: "high", kind: "invoice", title: `${finance.overdueInvoices.count} overdue invoice${finance.overdueInvoices.count === 1 ? "" : "s"}`, view: "invoices" });
  for (const task of (ops.overdueTasks || []).slice(0, 5)) actions.push({ severity: task.priority === "high" ? "high" : "medium", kind: "task", title: `Overdue task: ${task.title}`, detail: task.client || "", view: "operations" });
  for (const renewal of (finance?.upcomingRenewals || []).filter(r => r.overdue || r.date <= periodBoundaries().in7).slice(0, 5)) {
    actions.push({ severity: renewal.overdue ? "high" : "medium", kind: "renewal", title: `${renewal.overdue ? "Overdue renewal" : "Renewal due"}: ${renewal.client || renewal.plan}`, detail: renewal.date, view: "subscriptions" });
  }
  for (const request of ops.pendingRequests) {
    const unpaid = (request.pending || 0) - (request.paidAwaitingApproval || 0);
    if (unpaid > 0) actions.push({ severity: "low", kind: "payment", title: `${unpaid} ${request.name} request${unpaid === 1 ? "" : "s"} waiting for payment`, view: request.view });
  }
  const order = { high: 0, medium: 1, low: 2 };
  return actions.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 12);
}

async function commandCenter(db, admin, url) {
  const bounds = periodBoundaries();
  const range = parseRange(url, bounds);
  const financeAllowed = can(admin, "finance.view");
  const [finance, sales, operations] = await Promise.all([
    financeAllowed ? financeMetrics(db, bounds, range) : Promise.resolve(null),
    salesMetrics(db, bounds, range),
    operationsMetrics(db, bounds),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    dates: { ...bounds, from: range.from, to: range.to, basis: "UTC calendar dates" },
    restricted: financeAllowed ? [] : ["finance"],
    finance, sales, operations,
    actions: priorityActions(finance, operations),
    products: publicRegistry().map(product => ({ key: product.key, name: product.name, status: product.status })),
  };
}

function cleanText(value, max) {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

function parseAmountMinor(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) throw new ApiError(400, "Enter an amount greater than zero.");
  return Math.round(amount * 100);
}

async function audit(db, admin, action, resource, targetId, request) {
  await db.prepare("INSERT INTO admin_audit_log (id, admin_user_id, username_snapshot, action, resource, target_id, request_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), admin.id || null, String(admin.username || "unknown").slice(0, 64), action, resource, String(targetId || "").slice(0, 128), String(request.headers.get("CF-Ray") || "").slice(0, 80))
    .run().catch(() => {});
}

async function createPayment(db, admin, request) {
  requireCapability(admin, "finance.write");
  const body = await readJson(request, BODY_BYTES);
  const currency = String(body.currency || "TRY").toUpperCase();
  if (!CURRENCIES.has(currency)) throw new ApiError(400, "Currency must be TRY, USD, EUR or TND.");
  const method = String(body.method || "bank_transfer");
  if (!METHODS.has(method)) throw new ApiError(400, "Unknown payment method.");
  const productKey = String(body.productKey || "other");
  if (!productByKey(productKey)) throw new ApiError(400, "Unknown product.");
  const receivedAt = String(body.receivedAt || periodBoundaries().today);
  if (!DATE_RE.test(receivedAt) || receivedAt > periodBoundaries().in7) throw new ApiError(400, "Enter the date the payment was received (YYYY-MM-DD).");
  const clientId = body.clientId === undefined || body.clientId === null || body.clientId === "" ? null : Number(body.clientId);
  if (clientId !== null) {
    if (!Number.isInteger(clientId) || clientId <= 0) throw new ApiError(400, "Invalid customer.");
    const exists = await first(db, "SELECT id FROM clients WHERE id = ?", clientId);
    if (!exists) throw new ApiError(400, "Customer not found.");
  }
  const invoiceId = body.invoiceId === undefined || body.invoiceId === null || body.invoiceId === "" ? null : Number(body.invoiceId);
  if (invoiceId !== null) {
    if (!Number.isInteger(invoiceId) || invoiceId <= 0) throw new ApiError(400, "Invalid invoice.");
    const exists = await first(db, "SELECT id FROM invoices WHERE id = ?", invoiceId);
    if (!exists) throw new ApiError(400, "Invoice not found.");
  }
  const id = crypto.randomUUID();
  const amountMinor = parseAmountMinor(body.amount);
  await db.prepare("INSERT INTO admin_payments (id, client_id, invoice_id, product_key, amount_minor, currency, received_at, method, reference, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, clientId, invoiceId, productKey, amountMinor, currency, receivedAt, method, cleanText(body.reference, 120), cleanText(body.notes, 500), admin.id).run();
  await audit(db, admin, "create", "payment", id, request);
  return json({ ok: true, id, amount: amountMinor / 100, currency }, 201, NO_STORE);
}

async function listPayments(db, admin, url) {
  requireCapability(admin, "finance.view");
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);
  const rows = await all(db,
    "SELECT p.id, p.client_id AS clientId, COALESCE(NULLIF(c.company,''), c.name) AS client, p.invoice_id AS invoiceId, p.product_key AS productKey, p.amount_minor AS amountMinor, p.currency, p.received_at AS receivedAt, p.method, p.reference, p.notes, p.created_at AS createdAt, p.voided_at AS voidedAt FROM admin_payments p LEFT JOIN clients c ON c.id = p.client_id ORDER BY p.received_at DESC, p.created_at DESC LIMIT ? OFFSET ?",
    limit + 1, offset);
  const items = (rows || []).slice(0, limit).map(row => ({ ...row, amount: Number(row.amountMinor) / 100 }));
  return json({ items, nextOffset: (rows || []).length > limit ? offset + limit : null }, 200, NO_STORE);
}

async function voidPayment(db, admin, id, request) {
  requireCapability(admin, "finance.write");
  const result = await db.prepare("UPDATE admin_payments SET voided_at = datetime('now'), voided_by = ? WHERE id = ? AND voided_at IS NULL").bind(admin.id, id).run();
  if (!Number(result?.meta?.changes ?? 1)) throw new ApiError(404, "Payment not found or already voided.");
  await audit(db, admin, "void", "payment", id, request);
  return json({ ok: true }, 200, NO_STORE);
}

async function setTarget(db, admin, request) {
  requireCapability(admin, "finance.targets");
  const body = await readJson(request, BODY_BYTES);
  const period = String(body.period || periodBoundaries().period);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new ApiError(400, "Period must be YYYY-MM.");
  const currency = String(body.currency || "TRY").toUpperCase();
  if (!CURRENCIES.has(currency)) throw new ApiError(400, "Currency must be TRY, USD, EUR or TND.");
  const productKey = String(body.productKey || "");
  if (productKey && !productByKey(productKey)) throw new ApiError(400, "Unknown product.");
  const amount = Number(body.amount);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) throw new ApiError(400, "Enter a valid target amount.");
  await db.prepare("INSERT INTO admin_revenue_targets (period, product_key, currency, amount_minor, updated_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(period, product_key, currency) DO UPDATE SET amount_minor = excluded.amount_minor, updated_by = excluded.updated_by, updated_at = datetime('now')")
    .bind(period, productKey, currency, Math.round(amount * 100), admin.id).run();
  await audit(db, admin, "update", "revenue_target", `${period}:${productKey || "all"}:${currency}`, request);
  return json({ ok: true, period, productKey, currency, amount }, 200, NO_STORE);
}

export async function handleCommandCenter(request, env) {
  const url = new URL(request.url);
  if (!url.pathname.startsWith(PREFIX)) return null;
  const db = env.DB;
  if (!db) return json({ error: "Database unavailable." }, 503, NO_STORE);
  try {
    const admin = await getAuthenticatedAdmin(request, db);
    if (!admin) return json({ error: "Unauthorized." }, 401, NO_STORE);
    const write = !["GET", "HEAD"].includes(request.method);
    if (write && !sameOrigin(request)) return json({ error: "Invalid request origin." }, 403, NO_STORE);
    await ensureSchema(db);
    const route = url.pathname.slice(PREFIX.length);

    if (route === "me" && request.method === "GET") return json({ user: admin, capabilities: capabilitiesFor(admin.role) }, 200, NO_STORE);
    if (route === "registry" && request.method === "GET") return json({ products: publicRegistry() }, 200, NO_STORE);
    if (route === "command-center" && request.method === "GET") {
      requireCapability(admin, "dashboard.view");
      return json(await commandCenter(db, admin, url), 200, NO_STORE);
    }
    if (route === "finance/payments" && request.method === "GET") return await listPayments(db, admin, url);
    if (route === "finance/payments" && request.method === "POST") return await createPayment(db, admin, request);
    const voidMatch = route.match(/^finance\/payments\/([a-f0-9-]{36})\/void$/i);
    if (voidMatch && request.method === "POST") return await voidPayment(db, admin, voidMatch[1], request);
    if (route === "finance/targets" && request.method === "PUT") return await setTarget(db, admin, request);
    return json({ error: "Not found." }, 404, NO_STORE);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status, { ...NO_STORE, ...error.headers });
    throw error;
  }
}
