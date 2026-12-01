CREATE TABLE tracking (
  key_hash TEXT PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision > 0),
  records TEXT NOT NULL CHECK (json_valid(records)),
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) WITHOUT ROWID;
