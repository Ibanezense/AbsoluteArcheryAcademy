-- Datos operativos adicionales y archivo histórico de solo consulta.
-- La inserción en las tablas legacy no ejecuta compras ni descuenta clases.
ALTER TABLE students ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1));
ALTER TABLE students ADD COLUMN operational_status TEXT;
ALTER TABLE students ADD COLUMN operational_status_reason TEXT;
ALTER TABLE students ADD COLUMN operational_status_updated_at TEXT;
ALTER TABLE students ADD COLUMN account_access_blocked INTEGER NOT NULL DEFAULT 0 CHECK(account_access_blocked IN (0,1));
ALTER TABLE students ADD COLUMN is_country_club_member INTEGER CHECK(is_country_club_member IS NULL OR is_country_club_member IN (0,1));
ALTER TABLE students ADD COLUMN avatar_url TEXT;

ALTER TABLE plans ADD COLUMN currency TEXT;
ALTER TABLE plans ADD COLUMN description TEXT;
ALTER TABLE plans ADD COLUMN club_price_cents INTEGER CHECK(club_price_cents IS NULL OR club_price_cents>=0);
ALTER TABLE plans ADD COLUMN weekly_class_target INTEGER CHECK(weekly_class_target IS NULL OR weekly_class_target>0);

-- JSON conserva datos de origen que aún no tienen equivalente operativo, incluidos
-- estados, fechas y referencias. Las identidades no se resuelven por nombre.
CREATE TABLE legacy_memberships (
 source_id TEXT PRIMARY KEY NOT NULL,
 student_id TEXT REFERENCES students(id),
 source_status TEXT,
 start_date TEXT,
 end_date TEXT,
 source_json TEXT NOT NULL CHECK(json_valid(source_json))
);
CREATE INDEX legacy_memberships_student ON legacy_memberships(student_id,start_date DESC,source_id);

CREATE TABLE legacy_payments (
 source_kind TEXT NOT NULL CHECK(source_kind IN ('membership','intro')),
 source_id TEXT NOT NULL,
 student_id TEXT REFERENCES students(id),
 source_status TEXT,
 source_json TEXT NOT NULL CHECK(json_valid(source_json)),
 PRIMARY KEY(source_kind,source_id)
);
CREATE INDEX legacy_payments_student ON legacy_payments(student_id,source_kind,source_id);

-- Eventos, prospectos, reservas y configuraciones históricas que no son
-- operaciones activas. Se limita la identidad al identificador del origen.
CREATE TABLE legacy_records (
 source_table TEXT NOT NULL,
 source_id TEXT NOT NULL,
 student_id TEXT REFERENCES students(id),
 source_json TEXT NOT NULL CHECK(json_valid(source_json)),
 PRIMARY KEY(source_table,source_id)
);
CREATE INDEX legacy_records_student ON legacy_records(student_id,source_table,source_id);
