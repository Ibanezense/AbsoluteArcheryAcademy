-- Cuentas y sesiones internas, sin credenciales en claro.
CREATE TABLE access_accounts (
 id TEXT PRIMARY KEY NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('student','admin')),
 student_id TEXT REFERENCES students(id),
 code_digest TEXT NOT NULL UNIQUE,
 active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 CHECK((role='student' AND student_id IS NOT NULL) OR (role='admin' AND student_id IS NULL))
);
CREATE UNIQUE INDEX access_account_one_per_student ON access_accounts(student_id) WHERE student_id IS NOT NULL;
CREATE TABLE auth_sessions (
 token_hash TEXT PRIMARY KEY NOT NULL,
 account_id TEXT NOT NULL REFERENCES access_accounts(id),
 created_at INTEGER NOT NULL,
 expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
 revoked_at INTEGER
);
CREATE INDEX auth_sessions_account ON auth_sessions(account_id);
CREATE TABLE auth_limits (
 bucket_key TEXT PRIMARY KEY NOT NULL,
 window_start INTEGER NOT NULL,
 attempts INTEGER NOT NULL CHECK(attempts>0)
);
