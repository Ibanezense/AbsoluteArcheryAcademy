CREATE TABLE student_access_audit (
 id TEXT PRIMARY KEY NOT NULL,
 student_id TEXT NOT NULL REFERENCES students(id),
 admin_account_id TEXT NOT NULL REFERENCES access_accounts(id),
 blocked INTEGER NOT NULL CHECK(blocked IN (0,1)),
 changed_at INTEGER NOT NULL
);
CREATE INDEX student_access_audit_student ON student_access_audit(student_id,changed_at DESC);
