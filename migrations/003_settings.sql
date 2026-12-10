-- Runtime settings changed by an admin from the app (for example email verification on/off). Every change is also written to the audit log.
CREATE TABLE settings (
  key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT
);
