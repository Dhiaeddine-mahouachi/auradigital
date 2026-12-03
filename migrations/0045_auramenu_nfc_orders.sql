CREATE TABLE IF NOT EXISTS auramenu_nfc_orders (
  request_id TEXT PRIMARY KEY REFERENCES nfc_requests(id) ON DELETE CASCADE,
  menu_id TEXT NOT NULL REFERENCES auramenu_requests(id) ON DELETE CASCADE,
  request_key TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  product_id TEXT NOT NULL,
  table_start INTEGER,
  delivery_address TEXT NOT NULL,
  fulfillment TEXT NOT NULL DEFAULT 'requested'
    CHECK (fulfillment IN ('requested','processing','shipped','delivered','cancelled')),
  UNIQUE (menu_id,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS auramenu_nfc_active_order
  ON auramenu_nfc_orders(menu_id,fingerprint) WHERE fulfillment NOT IN ('delivered','cancelled');
