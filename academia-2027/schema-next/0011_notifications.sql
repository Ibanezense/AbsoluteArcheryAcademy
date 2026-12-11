CREATE TABLE notifications (
 id TEXT PRIMARY KEY NOT NULL,title TEXT NOT NULL CHECK(length(trim(title))>0),body TEXT NOT NULL CHECK(length(trim(body))>0),
 created_at INTEGER NOT NULL,target_student_id TEXT REFERENCES students(id)
);
CREATE INDEX notifications_target ON notifications(target_student_id,created_at DESC);
CREATE TABLE notification_reads (
 notification_id TEXT NOT NULL REFERENCES notifications(id),student_id TEXT NOT NULL REFERENCES students(id),read_at INTEGER NOT NULL,
 PRIMARY KEY(notification_id,student_id)
);
