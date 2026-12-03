CREATE TABLE IF NOT EXISTS auramenu_auri_proposals (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  menu_id TEXT NOT NULL REFERENCES auramenu_requests(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  patch_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auramenu_auri_proposal_actor ON auramenu_auri_proposals(actor_id, menu_id);

CREATE TABLE IF NOT EXISTS auramenu_auri_audit (
  proposal_id TEXT PRIMARY KEY,
  menu_id TEXT NOT NULL REFERENCES auramenu_requests(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('price','availability')),
  product TEXT NOT NULL,
  old_value TEXT NOT NULL,
  new_value TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
