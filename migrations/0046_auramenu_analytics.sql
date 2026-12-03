CREATE TABLE IF NOT EXISTS auramenu_analytics_settings (
  menu_id TEXT PRIMARY KEY REFERENCES auramenu_requests(id) ON DELETE CASCADE,
  retention_days INTEGER NOT NULL CHECK (retention_days IN (0,7,30,90))
);
CREATE TABLE IF NOT EXISTS auramenu_analytics (
  menu_id TEXT NOT NULL REFERENCES auramenu_requests(id) ON DELETE CASCADE,
  day TEXT NOT NULL,
  hour INTEGER NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('view','product','whatsapp')),
  source TEXT NOT NULL,
  lang TEXT NOT NULL,
  device TEXT NOT NULL,
  table_number TEXT NOT NULL,
  item TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (menu_id,day,hour,metric,source,lang,device,table_number,item)
);
CREATE INDEX IF NOT EXISTS auramenu_analytics_expiry ON auramenu_analytics(day);
