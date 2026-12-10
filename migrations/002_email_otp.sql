-- Existing accounts pre-date email verification, so they stay usable (DEFAULT 1). New registrations insert 0 until the OTP is confirmed.
ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1;
-- One-time codes: only a salted hash is stored. A code is single-use, expires, and is invalidated after too many wrong guesses.
CREATE TABLE otp_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL, purpose TEXT NOT NULL CHECK (purpose IN ('verify','reset')),
  code_hash TEXT NOT NULL, salt TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL, created_at TEXT NOT NULL, used_at TEXT
);
CREATE INDEX idx_otp_lookup ON otp_codes(email, purpose, id);
