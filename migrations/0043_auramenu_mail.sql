-- AuraMenu client emails (also created at runtime by src/auramenu-mail.js).
CREATE TABLE IF NOT EXISTS auramenu_mail_prefs (menu_id TEXT PRIMARY KEY NOT NULL, email_lang TEXT, unsubscribed INTEGER NOT NULL DEFAULT 0, unsub_token TEXT NOT NULL UNIQUE, unsubscribed_at TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS auramenu_mail_log (id TEXT PRIMARY KEY NOT NULL, batch_id TEXT NOT NULL, menu_id TEXT, email TEXT NOT NULL, lang TEXT NOT NULL, template TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT, error TEXT, actor TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS idx_auramenu_mail_log_menu ON auramenu_mail_log(menu_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auramenu_mail_log_batch ON auramenu_mail_log(batch_id);
