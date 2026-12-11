CREATE TABLE location_equipment_limits (location_id TEXT PRIMARY KEY REFERENCES locations(id), shared_bows INTEGER NOT NULL CHECK(shared_bows>=0));
-- Cada paca permite cuatro espacios, como en el sistema actual.
-- El pico se calcula en el inicio del nuevo turno y en cada inicio solapado;
-- solo los arcos compartidos consumen el inventario común.
CREATE TRIGGER booking_location_resources BEFORE INSERT ON bookings BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM students WHERE id=NEW.student_id AND bow_use=NEW.equipment_use) THEN RAISE(ABORT,'equipment_mismatch') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM class_sessions n JOIN distance_capacity d ON d.location_id=n.location_id
      WHERE n.id=NEW.session_id AND d.distance_m=NEW.distance_m
  ) THEN RAISE(ABORT,'distance_not_configured') END;
  SELECT CASE WHEN NEW.equipment_use='shared' AND NOT EXISTS (
    SELECT 1 FROM class_sessions n JOIN location_equipment_limits e ON e.location_id=n.location_id WHERE n.id=NEW.session_id
  ) THEN RAISE(ABORT,'shared_bows_not_configured') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM class_sessions n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m
    WHERE n.id=NEW.session_id AND (
      SELECT max((SELECT count(*) FROM bookings b JOIN class_sessions s ON s.id=b.session_id
        WHERE s.location_id=n.location_id AND s.session_date=n.session_date AND s.status='open'
          AND s.starts_at<=moments.instant AND s.ends_at>moments.instant
          AND b.distance_m=NEW.distance_m AND b.status IN ('reserved','attended')))
      FROM (SELECT n.starts_at AS instant UNION SELECT s2.starts_at FROM class_sessions s2
        WHERE s2.location_id=n.location_id AND s2.session_date=n.session_date AND s2.status='open'
          AND s2.starts_at>n.starts_at AND s2.starts_at<n.ends_at) moments
    ) >= d.target_count*4
  ) THEN RAISE(ABORT,'distance_full') END;
  SELECT CASE WHEN NEW.equipment_use='shared' AND EXISTS (
    SELECT 1 FROM class_sessions n JOIN location_equipment_limits e ON e.location_id=n.location_id
    WHERE n.id=NEW.session_id AND (
      SELECT max((SELECT count(*) FROM bookings b JOIN class_sessions s ON s.id=b.session_id
        WHERE s.location_id=n.location_id AND s.session_date=n.session_date AND s.status='open'
          AND s.starts_at<=moments.instant AND s.ends_at>moments.instant
          AND b.equipment_use='shared' AND b.status IN ('reserved','attended')))
      FROM (SELECT n.starts_at AS instant UNION SELECT s2.starts_at FROM class_sessions s2
        WHERE s2.location_id=n.location_id AND s2.session_date=n.session_date AND s2.status='open'
          AND s2.starts_at>n.starts_at AND s2.starts_at<n.ends_at) moments
    ) >= e.shared_bows
  ) THEN RAISE(ABORT,'shared_bows_full') END;
END;
