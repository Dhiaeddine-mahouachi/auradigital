CREATE TABLE IF NOT EXISTS auramenu_alerts (
  id TEXT PRIMARY KEY,
  status INTEGER NOT NULL CHECK (status BETWEEN 500 AND 599),
  occurred_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER NOT NULL DEFAULT 0,
  lease_token TEXT,
  delivered_at INTEGER
);
CREATE INDEX IF NOT EXISTS auramenu_alerts_due ON auramenu_alerts(delivered_at, next_at);
