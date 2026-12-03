CREATE TABLE IF NOT EXISTS auramenu_restore_audit (
  menu_id TEXT NOT NULL REFERENCES auramenu_requests(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  source_revision INTEGER NOT NULL,
  actor_id TEXT NOT NULL,
  restored_at TEXT NOT NULL,
  PRIMARY KEY (menu_id, revision)
);
