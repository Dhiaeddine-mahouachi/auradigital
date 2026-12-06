-- Admin 2.0 finance foundation (additive only; no existing table is altered or dropped).
--
-- admin_payments: dated, currency-explicit ledger of collected cash. Rows are
-- never deleted; a correction sets voided_at and is excluded from totals.
-- admin_revenue_targets: monthly revenue targets per currency (optionally per product).

CREATE TABLE IF NOT EXISTS admin_payments (
  id TEXT PRIMARY KEY NOT NULL,
  client_id INTEGER,
  invoice_id INTEGER,
  product_key TEXT NOT NULL DEFAULT 'other',
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL DEFAULT 'TRY' CHECK (currency IN ('TRY','USD','EUR','TND')),
  received_at TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'bank_transfer',
  reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  voided_at TEXT,
  voided_by TEXT
);

CREATE INDEX IF NOT EXISTS idx_admin_payments_received ON admin_payments(received_at);
CREATE INDEX IF NOT EXISTS idx_admin_payments_client ON admin_payments(client_id);
CREATE INDEX IF NOT EXISTS idx_admin_payments_product ON admin_payments(product_key);

CREATE TABLE IF NOT EXISTS admin_revenue_targets (
  period TEXT NOT NULL CHECK (length(period) = 7),
  product_key TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'TRY' CHECK (currency IN ('TRY','USD','EUR','TND')),
  amount_minor INTEGER NOT NULL CHECK (amount_minor >= 0),
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (period, product_key, currency)
);
