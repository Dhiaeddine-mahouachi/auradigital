import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { d1 } from "./d1.mjs";
import { createSession, hashPassword } from "../src/security.js";
import { handleCommandCenter, periodBoundaries, resetCommandCenterSchemaCache } from "../src/admin-command-center.js";
import { can, capabilitiesFor, PLANNED_ROLES, CAPABILITIES } from "../src/admin-permissions.js";
import { PRODUCTS, publicRegistry } from "../src/product-registry.js";

const ORIGIN = "https://auradigitalworks.com";
function req(path, method = "GET", body = null, cookie = "", origin = ORIGIN) {
  const headers = { Origin: origin };
  if (cookie) headers.Cookie = cookie;
  if (body !== null) headers["Content-Type"] = "application/json";
  return new Request(ORIGIN + path, { method, headers, body: body === null ? undefined : JSON.stringify(body) });
}

async function fixture({ legacyTables = true } = {}) {
  resetCommandCenterSchemaCache();
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(await readFile(new URL("../migrations/0001_admin_security.sql", import.meta.url), "utf8"));
  if (legacyTables) {
    sqlite.exec("CREATE TABLE clients (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', service TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'lead', renewal_date TEXT, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))");
    sqlite.exec("CREATE TABLE invoices (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER, invoice_number TEXT NOT NULL, amount REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'draft', due_date TEXT, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))");
    sqlite.exec("CREATE TABLE subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER, plan TEXT NOT NULL DEFAULT '', amount REAL NOT NULL DEFAULT 0, interval TEXT NOT NULL DEFAULT 'monthly', status TEXT NOT NULL DEFAULT 'active', next_billing_date TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))");
    sqlite.exec("CREATE TABLE expenses (id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL DEFAULT 'General', description TEXT NOT NULL DEFAULT '', amount REAL NOT NULL DEFAULT 0, date TEXT NOT NULL DEFAULT (date('now')), notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))");
    sqlite.exec("CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, client_id INTEGER, type TEXT NOT NULL DEFAULT 'NFC', quantity INTEGER NOT NULL DEFAULT 1, amount REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'new', due_date TEXT, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))");
    sqlite.exec("CREATE TABLE nfc_requests (id TEXT PRIMARY KEY, payment_status TEXT NOT NULL DEFAULT 'unpaid', status TEXT NOT NULL DEFAULT 'pending')");
    sqlite.exec("CREATE TABLE ops_tasks (id TEXT PRIMARY KEY,client_id INTEGER,employee_id TEXT,title TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'todo',priority TEXT NOT NULL DEFAULT 'normal',due_date TEXT,request_kind TEXT,request_id TEXT,created_by TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT (datetime('now')),updated_at TEXT NOT NULL DEFAULT (datetime('now')))");
    sqlite.exec("CREATE TABLE ops_pipeline (client_id INTEGER PRIMARY KEY,stage TEXT NOT NULL,employee_id TEXT,updated_at TEXT NOT NULL DEFAULT (datetime('now')))");
  }
  const db = d1(sqlite);
  const users = {};
  for (const role of ["owner", "manager", "viewer"]) {
    const id = crypto.randomUUID();
    await db.prepare("INSERT INTO admin_users(id,username,display_name,password_hash,role) VALUES (?,?,?,?,?)").bind(id, role + "-user", role, await hashPassword("SecurePassword2026!" + role), role).run();
    users[role] = "__Host-aura_admin=" + await createSession(db, id);
  }
  return { sqlite, db, env: { DB: db }, users };
}

test("capability map is server-side, role-specific and covers planned roles", () => {
  assert.ok(can({ role: "owner" }, "finance.targets"));
  assert.ok(can({ role: "manager" }, "finance.view"));
  assert.ok(!can({ role: "manager" }, "team.manage"));
  assert.ok(!can({ role: "viewer" }, "finance.view"));
  assert.ok(!can({ role: "viewer" }, "crm.write"));
  assert.ok(!can(null, "dashboard.view"));
  assert.ok(!can({ role: "intruder" }, "dashboard.view"));
  assert.deepEqual(capabilitiesFor("owner"), [...CAPABILITIES].sort());
  for (const caps of Object.values(PLANNED_ROLES)) for (const cap of caps) assert.ok(CAPABILITIES.includes(cap), cap);
});

test("product registry marks unsupported products as planned and never as active", () => {
  const registry = publicRegistry();
  assert.equal(registry.length, PRODUCTS.length);
  assert.equal(registry.find(p => p.key === "auracontrol").status, "planned");
  for (const product of registry) {
    assert.ok(["active", "partial", "planned"].includes(product.status));
    if (product.status === "planned") assert.equal(product.adminView, null);
  }
});

test("v2 routes require authentication and ignore unrelated paths", async () => {
  const { env } = await fixture();
  assert.equal(await handleCommandCenter(req("/api/admin/clients"), env), null);
  assert.equal((await handleCommandCenter(req("/api/admin/v2/command-center"), env)).status, 401);
  assert.equal((await handleCommandCenter(req("/api/admin/v2/registry"), env)).status, 401);
});

test("command center reports real records only and nulls what is not recorded", async () => {
  const { sqlite, env, users } = await fixture();
  const { today, monthStart } = periodBoundaries();
  sqlite.exec(`INSERT INTO clients (name, company, status) VALUES ('Lead One','Cafe A','lead'),('Active One','Shop B','active')`);
  sqlite.exec(`INSERT INTO invoices (client_id, invoice_number, amount, status, due_date) VALUES (2,'INV-1',1000,'sent','2000-01-01'),(2,'INV-2',500,'paid',NULL),(2,'INV-3',250,'draft',NULL)`);
  sqlite.exec(`INSERT INTO subscriptions (client_id, plan, amount, interval, status, next_billing_date) VALUES (2,'Care',1200,'monthly','active','${today}'),(2,'Weekly',100,'weekly','active',NULL),(2,'Old',999,'monthly','cancelled',NULL)`);
  sqlite.exec(`INSERT INTO expenses (category, description, amount, date) VALUES ('Hosting','Workers',300,'${monthStart}')`);
  sqlite.exec(`INSERT INTO nfc_requests (id, payment_status, status) VALUES ('a','paid','pending'),('b','unpaid','pending'),('c','paid','approved')`);
  sqlite.exec(`INSERT INTO ops_tasks (id, client_id, title, status, priority, due_date, created_by) VALUES ('t1',2,'Ship menu','todo','high','2000-01-02','x'),('t2',2,'Done task','done','high','2000-01-02','x')`);
  sqlite.exec(`INSERT INTO ops_pipeline (client_id, stage) VALUES (1,'won'),(2,'lost'),(3,'won'),(4,'contacted')`);

  // Before any payment is registered, period revenue is empty – not invented.
  let response = await handleCommandCenter(req("/api/admin/v2/command-center", "GET", null, users.owner), env);
  assert.equal(response.status, 200);
  let data = await response.json();
  assert.deepEqual(data.finance.collected.month, {});
  assert.equal(data.finance.legacyPaidInvoices.amount, 500);

  const pay = await handleCommandCenter(req("/api/admin/v2/finance/payments", "POST", { amount: 1500.5, currency: "TRY", productKey: "auramenu", clientId: 2, receivedAt: today, reference: "TR-1" }, users.manager), env);
  assert.equal(pay.status, 201);
  await handleCommandCenter(req("/api/admin/v2/finance/payments", "POST", { amount: 40, currency: "EUR", productKey: "websites", receivedAt: today }, users.owner), env);
  const target = await handleCommandCenter(req("/api/admin/v2/finance/targets", "PUT", { amount: 3001, currency: "TRY" }, users.owner), env);
  assert.equal(target.status, 200);

  response = await handleCommandCenter(req("/api/admin/v2/command-center", "GET", null, users.owner), env);
  data = await response.json();
  const f = data.finance;
  assert.deepEqual(f.collected.today, { EUR: 40, TRY: 1500.5 });
  assert.deepEqual(f.collected.month, { EUR: 40, TRY: 1500.5 });
  assert.equal(f.outstandingInvoices.count, 1);
  assert.equal(f.outstandingInvoices.amount, 1000);
  assert.equal(f.overdueInvoices.count, 1);
  assert.equal(f.expenses.month, 300);
  assert.equal(f.netCashMonth.amount, 1200.5);
  assert.equal(f.grossProfit, null);
  assert.equal(f.activeSubscriptions, 2);
  assert.equal(f.mrr.amount, Math.round((1200 + 100 * 52 / 12) * 100) / 100);
  assert.equal(f.arr.amount, Math.round(f.mrr.amount * 12 * 100) / 100);
  assert.equal(f.upcomingRenewals.length, 1);
  assert.equal(f.target.amount, 3001);
  assert.equal(f.target.progress, 50);
  assert.equal(f.revenueByProduct.find(r => r.product === "auramenu").amount, 1500.5);

  assert.equal(data.sales.newLeads, 1);
  assert.equal(data.sales.activeCustomers, 1);
  assert.deepEqual([data.sales.winRate.won, data.sales.winRate.lost, data.sales.winRate.percent], [2, 1, 67]);
  assert.equal(data.operations.overdueTasks.length, 1);
  const nfc = data.operations.pendingRequests.find(r => r.product === "nfc-shop");
  assert.deepEqual([nfc.pending, nfc.paidAwaitingApproval], [2, 1]);
  const auramenu = data.operations.pendingRequests.find(r => r.product === "auramenu");
  assert.equal(auramenu.pending, null, "missing source tables report null, not zero");
  assert.equal(data.actions[0].severity, "high");
  assert.ok(data.actions.some(a => a.kind === "approval"));
});

test("viewer sees operations but never finance, and cannot write", async () => {
  const { env, users } = await fixture();
  const response = await handleCommandCenter(req("/api/admin/v2/command-center", "GET", null, users.viewer), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.finance, null);
  assert.deepEqual(data.restricted, ["finance"]);
  assert.equal((await handleCommandCenter(req("/api/admin/v2/finance/payments", "GET", null, users.viewer), env)).status, 403);
  assert.equal((await handleCommandCenter(req("/api/admin/v2/finance/payments", "POST", { amount: 10 }, users.viewer), env)).status, 403);
  assert.equal((await handleCommandCenter(req("/api/admin/v2/finance/targets", "PUT", { amount: 10 }, users.manager), env)).status, 403);
  const me = await (await handleCommandCenter(req("/api/admin/v2/me", "GET", null, users.viewer), env)).json();
  assert.ok(!me.capabilities.includes("finance.view"));
});

test("payments validate input, reject cross-origin writes, and are voided rather than deleted", async () => {
  const { sqlite, env, users } = await fixture();
  const bad = [
    { amount: 0 }, { amount: -5 }, { amount: "abc" }, { amount: 10, currency: "GBP" },
    { amount: 10, productKey: "nope" }, { amount: 10, receivedAt: "yesterday" }, { amount: 10, clientId: 999 },
    { amount: 10, receivedAt: "2999-01-01" }, { amount: 10, method: "crypto" },
  ];
  for (const body of bad) assert.equal((await handleCommandCenter(req("/api/admin/v2/finance/payments", "POST", body, users.owner), env)).status, 400, JSON.stringify(body));
  assert.equal((await handleCommandCenter(req("/api/admin/v2/finance/payments", "POST", { amount: 10 }, users.owner, "https://evil.example"), env)).status, 403);

  const created = await (await handleCommandCenter(req("/api/admin/v2/finance/payments", "POST", { amount: 99, notes: "<script>x</script>\u0000" }, users.owner), env)).json();
  const voided = await handleCommandCenter(req(`/api/admin/v2/finance/payments/${created.id}/void`, "POST", null, users.owner), env);
  assert.equal(voided.status, 200);
  assert.equal((await handleCommandCenter(req(`/api/admin/v2/finance/payments/${created.id}/void`, "POST", null, users.owner), env)).status, 404);
  const row = sqlite.prepare("SELECT voided_at, notes FROM admin_payments WHERE id = ?").get(created.id);
  assert.ok(row.voided_at, "voided row is kept");
  assert.ok(!row.notes.includes("\u0000"));
  const list = await (await handleCommandCenter(req("/api/admin/v2/finance/payments", "GET", null, users.manager), env)).json();
  assert.equal(list.items.length, 1);
  const data = await (await handleCommandCenter(req("/api/admin/v2/command-center", "GET", null, users.owner), env)).json();
  assert.deepEqual(data.finance.collected.today, {}, "voided payments are excluded from totals");
  const audit = sqlite.prepare("SELECT action FROM admin_audit_log WHERE resource = 'payment' ORDER BY created_at").all().map(r => r.action);
  assert.deepEqual(audit.sort(), ["create", "void"]);
});

test("date range filter validates input and works on a database without legacy tables", async () => {
  const { env, users } = await fixture({ legacyTables: false });
  assert.equal((await handleCommandCenter(req("/api/admin/v2/command-center?from=2026-12-31&to=2026-01-01", "GET", null, users.owner), env)).status, 400);
  assert.equal((await handleCommandCenter(req("/api/admin/v2/command-center?from=bad", "GET", null, users.owner), env)).status, 400);
  const response = await handleCommandCenter(req("/api/admin/v2/command-center?from=2026-01-01&to=2026-12-31", "GET", null, users.owner), env);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.finance.outstandingInvoices, null);
  assert.equal(data.finance.mrr, null);
  assert.equal(data.sales.activeCustomers, null);
  assert.equal(data.dates.from, "2026-01-01");
});

test("migration 0042 is additive only", async () => {
  const sql = await readFile(new URL("../migrations/0042_admin_v2_finance_foundation.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /\b(DROP|DELETE|ALTER\s+TABLE\s+\w+\s+DROP|UPDATE)\b/i);
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(sql);
  sqlite.exec(sql); // idempotent
});
