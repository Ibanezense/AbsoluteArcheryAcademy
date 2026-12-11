PRAGMA foreign_keys = ON;

CREATE TABLE students (
  id TEXT PRIMARY KEY NOT NULL,
  full_name TEXT NOT NULL CHECK(length(trim(full_name)) > 0)
);

CREATE TABLE memberships (
  id TEXT PRIMARY KEY NOT NULL,
  student_id TEXT NOT NULL REFERENCES students(id),
  starts_on TEXT NOT NULL,
  ends_on TEXT NOT NULL CHECK(ends_on >= starts_on),
  remaining_classes INTEGER NOT NULL CHECK(remaining_classes >= 0),
  UNIQUE (id, student_id)
);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY NOT NULL,
  student_id TEXT NOT NULL REFERENCES students(id),
  membership_id TEXT NOT NULL,
  session_date TEXT NOT NULL,
  FOREIGN KEY (membership_id, student_id) REFERENCES memberships(id, student_id)
);
