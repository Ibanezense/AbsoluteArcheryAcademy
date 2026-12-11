CREATE TABLE opening_membership_reviews (
 student_id TEXT PRIMARY KEY NOT NULL REFERENCES students(id),
 source_membership_ids TEXT NOT NULL CHECK(json_valid(source_membership_ids)),
 approved_balance INTEGER NOT NULL CHECK(approved_balance>=0),
 adjustment INTEGER NOT NULL,
 expires_on TEXT NOT NULL,
 reason TEXT NOT NULL CHECK(length(trim(reason))>0)
);
