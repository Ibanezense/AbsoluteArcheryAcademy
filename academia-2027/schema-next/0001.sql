-- Esquema nuevo y aislado para pruebas locales. No aplicar a producción todavía.
PRAGMA foreign_keys = ON;
CREATE TABLE students (
  id TEXT PRIMARY KEY NOT NULL, full_name TEXT NOT NULL CHECK(length(trim(full_name))>0),
  dni TEXT UNIQUE, phone TEXT, email TEXT, birth_date TEXT,
  home_location_id TEXT REFERENCES locations(id), bow_use TEXT CHECK(bow_use IN ('own','assigned','shared') OR bow_use IS NULL)
);
CREATE TABLE locations (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL UNIQUE);
CREATE TABLE distance_capacity (
  location_id TEXT NOT NULL REFERENCES locations(id), distance_m INTEGER NOT NULL CHECK(distance_m>0),
  target_count INTEGER NOT NULL CHECK(target_count>=0), PRIMARY KEY(location_id,distance_m)
);
CREATE TABLE class_accounts (
  student_id TEXT PRIMARY KEY REFERENCES students(id), balance INTEGER NOT NULL DEFAULT 0 CHECK(balance>=0),
  expires_on TEXT, revision INTEGER NOT NULL DEFAULT 0 CHECK(revision>=0)
);
CREATE TABLE plans (
  id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, classes INTEGER NOT NULL CHECK(classes>0),
  duration_days INTEGER NOT NULL CHECK(duration_days>0), price_cents INTEGER NOT NULL CHECK(price_cents>=0),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1))
);
CREATE TABLE membership_purchases (
  id TEXT PRIMARY KEY NOT NULL, student_id TEXT NOT NULL REFERENCES students(id), plan_id TEXT REFERENCES plans(id),
  purchased_on TEXT NOT NULL, classes INTEGER NOT NULL CHECK(classes>0), duration_days INTEGER NOT NULL CHECK(duration_days>0),
  resulting_expiry TEXT NOT NULL, resulting_balance INTEGER NOT NULL CHECK(resulting_balance>=0)
);
CREATE TABLE class_sessions (
  id TEXT PRIMARY KEY NOT NULL, location_id TEXT NOT NULL REFERENCES locations(id), session_date TEXT NOT NULL,
  starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, capacity INTEGER NOT NULL CHECK(capacity>=0),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','cancelled','closed'))
);
CREATE TABLE bookings (
  id TEXT PRIMARY KEY NOT NULL, student_id TEXT NOT NULL REFERENCES students(id),
  session_id TEXT NOT NULL REFERENCES class_sessions(id), distance_m INTEGER NOT NULL CHECK(distance_m>0),
  equipment_use TEXT NOT NULL CHECK(equipment_use IN ('own','assigned','shared')),
  status TEXT NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','attended','cancelled'))
);
CREATE UNIQUE INDEX one_active_booking_per_student ON bookings(student_id,session_id) WHERE status IN ('reserved','attended');
CREATE TABLE payments (
  id TEXT PRIMARY KEY NOT NULL, student_id TEXT NOT NULL REFERENCES students(id),
  amount_cents INTEGER NOT NULL CHECK(amount_cents>=0), method TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','confirmed','rejected')), receipt_type TEXT CHECK(receipt_type IN ('boleta','factura') OR receipt_type IS NULL),
  receipt_number TEXT, CHECK((receipt_type IS NULL AND receipt_number IS NULL) OR (receipt_type IS NOT NULL AND receipt_number IS NOT NULL AND length(trim(receipt_number))>0))
);
CREATE INDEX booking_session_status ON bookings(session_id,status);
CREATE INDEX booking_student_status ON bookings(student_id,status);
-- Reglas de integridad para el prototipo. La API deberá validar identidad y fecha
-- de Lima, y ejecutar cada operación de negocio como una transacción atómica.
CREATE TRIGGER booking_insert_guard BEFORE INSERT ON bookings BEGIN
  SELECT CASE WHEN NEW.status <> 'reserved' THEN RAISE(ABORT,'booking_must_start_reserved') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM class_sessions s JOIN class_accounts a ON a.student_id=NEW.student_id WHERE s.id=NEW.session_id AND s.status='open' AND a.expires_on IS NOT NULL AND s.session_date<=a.expires_on) THEN RAISE(ABORT,'session_or_membership_invalid') END;
  SELECT CASE WHEN (SELECT count(*) FROM bookings b WHERE b.student_id=NEW.student_id AND b.status='reserved') >= (SELECT balance FROM class_accounts WHERE student_id=NEW.student_id) THEN RAISE(ABORT,'insufficient_unreserved_classes') END;
  SELECT CASE WHEN (SELECT count(*) FROM bookings b WHERE b.session_id=NEW.session_id AND b.status IN ('reserved','attended')) >= (SELECT capacity FROM class_sessions WHERE id=NEW.session_id) THEN RAISE(ABORT,'session_full') END;
END;
CREATE TRIGGER booking_identity_immutable BEFORE UPDATE OF student_id,session_id,distance_m,equipment_use ON bookings BEGIN
  SELECT RAISE(ABORT,'booking_identity_immutable');
END;
CREATE TRIGGER booking_transition_guard BEFORE UPDATE OF status ON bookings WHEN NEW.status<>OLD.status BEGIN
  SELECT CASE WHEN OLD.status<>'reserved' OR NEW.status NOT IN ('attended','cancelled') THEN RAISE(ABORT,'invalid_booking_transition') END;
  SELECT CASE WHEN NEW.status='attended' AND NOT EXISTS (SELECT 1 FROM class_accounts WHERE student_id=NEW.student_id AND balance>0) THEN RAISE(ABORT,'insufficient_balance') END;
END;
CREATE TRIGGER booking_attendance_debit AFTER UPDATE OF status ON bookings WHEN OLD.status='reserved' AND NEW.status='attended' BEGIN
  UPDATE class_accounts SET balance=balance-1, revision=revision+1 WHERE student_id=NEW.student_id;
END;
