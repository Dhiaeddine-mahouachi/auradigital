CREATE TABLE IF NOT EXISTS auramenu_images (
  id TEXT PRIMARY KEY NOT NULL,
  request_id TEXT NOT NULL REFERENCES auramenu_requests(id) ON DELETE CASCADE,
  content_type TEXT NOT NULL,
  image_bytes BLOB NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS auramenu_media_verifications (
  image_id TEXT PRIMARY KEY REFERENCES auramenu_images(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL CHECK (length(sha256)=64),
  verified_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS auramenu_images_request_created ON auramenu_images(request_id, created_at);

-- Count images still in use plus recent uploads that may be in flight.
-- D1 enforces the limit in the same transaction as the menu write.
CREATE TRIGGER IF NOT EXISTS auramenu_enforce_image_quota
BEFORE INSERT ON auramenu_images
FOR EACH ROW
WHEN length(NEW.image_bytes) + COALESCE((
  SELECT SUM(length(i.image_bytes)) FROM auramenu_images i
  WHERE i.request_id=NEW.request_id AND (
    julianday(i.created_at) >= julianday('now', '-1 day')
    OR EXISTS (SELECT 1 FROM auramenu_requests r WHERE r.id=i.request_id AND instr(r.categories_json, i.id)>0)
    OR EXISTS (SELECT 1 FROM auramenu_publications p WHERE p.menu_id=i.request_id AND
      (instr(p.content_json, i.id)>0 OR instr(p.presentation_json, i.id)>0))
    OR EXISTS (SELECT 1 FROM auramenu_design_settings d WHERE d.menu_id=i.request_id AND instr(d.presentation_json, i.id)>0)
  )
), 0) > CASE (SELECT plan_id FROM auramenu_billing WHERE menu_id=NEW.request_id)
  WHEN 'pro' THEN 26214400
  WHEN 'starter' THEN 10485760
  WHEN 'annual' THEN 10485760
  ELSE 10485760
END
BEGIN
  SELECT RAISE(ABORT, 'auramenu_image_quota_exceeded');
END;
