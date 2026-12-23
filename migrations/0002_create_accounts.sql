CREATE TABLE accounts (
  username TEXT PRIMARY KEY,
  ledger_id TEXT NOT NULL UNIQUE,
  auth_hash TEXT NOT NULL,
  wrapped_code TEXT NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
