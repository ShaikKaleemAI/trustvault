CREATE TABLE users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  pw_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  created_at TEXT NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE documents (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX idx_documents_owner ON documents(owner_id);
-- A row here IS the grant. Revoking deletes the row, so every later check fails at once.
CREATE TABLE shares (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL CHECK (permission IN ('view','download')),
  granted_at TEXT NOT NULL, PRIMARY KEY (document_id, user_id)
);
CREATE INDEX idx_shares_user ON shares(user_id);
-- Append-only, hash-chained. No FKs on purpose: history must survive deletion of documents.
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT NOT NULL,
  actor_id TEXT, actor_name TEXT, action TEXT NOT NULL,
  document_id TEXT, document_name TEXT, owner_id TEXT,
  target_id TEXT, target_name TEXT, detail TEXT,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
CREATE INDEX idx_audit_owner ON audit_log(owner_id, id);
CREATE INDEX idx_audit_doc ON audit_log(document_id, id);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
