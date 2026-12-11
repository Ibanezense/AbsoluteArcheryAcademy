ALTER TABLE location_equipment_limits ADD COLUMN physical_limit INTEGER CHECK(physical_limit IS NULL OR physical_limit>=0);
CREATE TABLE trial_classes (
 id TEXT PRIMARY KEY NOT NULL, full_name TEXT NOT NULL CHECK(length(trim(full_name))>0), age INTEGER NOT NULL CHECK(age BETWEEN 1 AND 120),
 session_id TEXT NOT NULL REFERENCES class_sessions(id),distance_m INTEGER NOT NULL CHECK(distance_m>0),
 amount_cents INTEGER NOT NULL CHECK(amount_cents>=0),method TEXT NOT NULL CHECK(length(trim(method))>0),paid_on TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'reserved' CHECK(status IN ('reserved','attended','cancelled')),
 receipt_type TEXT CHECK(receipt_type IN ('boleta','factura') OR receipt_type IS NULL),receipt_number TEXT,
 CHECK((receipt_type IS NULL AND receipt_number IS NULL) OR (receipt_type IS NOT NULL AND receipt_number IS NOT NULL AND length(trim(receipt_number))>0))
);
CREATE VIEW all_class_occupancy AS
 SELECT session_id,distance_m,equipment_use,status FROM bookings WHERE status IN ('reserved','attended')
 UNION ALL SELECT session_id,distance_m,'shared',status FROM trial_classes WHERE status IN ('reserved','attended');
CREATE INDEX trial_session_status ON trial_classes(session_id,status);

CREATE TRIGGER bookings_combined_resources BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM class_sessions n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m WHERE n.id=NEW.session_id AND n.status='open') THEN RAISE(ABORT,'resources_not_configured') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM class_sessions n WHERE n.id=NEW.session_id AND (SELECT count(*) FROM all_class_occupancy o WHERE o.session_id=n.id)>=n.capacity) THEN RAISE(ABORT,'session_full') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM class_sessions n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m WHERE n.id=NEW.session_id AND (
 SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.distance_m=NEW.distance_m))
 FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=d.target_count*4) THEN RAISE(ABORT,'distance_full') END;
 SELECT CASE WHEN NEW.equipment_use='shared' AND NOT EXISTS(SELECT 1 FROM class_sessions n JOIN location_equipment_limits e ON e.location_id=n.location_id WHERE n.id=NEW.session_id) THEN RAISE(ABORT,'resources_not_configured') END;
 SELECT CASE WHEN NEW.equipment_use='shared' AND EXISTS(SELECT 1 FROM class_sessions n JOIN location_equipment_limits e ON e.location_id=n.location_id WHERE n.id=NEW.session_id AND (
 SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.equipment_use='shared'))
 FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=e.shared_bows) THEN RAISE(ABORT,'shared_bows_full') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM class_sessions n JOIN location_equipment_limits e ON e.location_id=n.location_id WHERE n.id=NEW.session_id AND e.physical_limit IS NOT NULL AND (
 SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant))
 FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=e.physical_limit) THEN RAISE(ABORT,'physical_full') END;
END;

CREATE TRIGGER trial_classes_combined_resources BEFORE INSERT ON trial_classes BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM class_sessions n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m WHERE n.id=NEW.session_id AND n.status='open') THEN RAISE(ABORT,'resources_not_configured') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM class_sessions n WHERE n.id=NEW.session_id AND (SELECT count(*) FROM all_class_occupancy o WHERE o.session_id=n.id)>=n.capacity) THEN RAISE(ABORT,'session_full') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM class_sessions n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m WHERE n.id=NEW.session_id AND (
 SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.distance_m=NEW.distance_m))
 FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=d.target_count*4) THEN RAISE(ABORT,'distance_full') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM class_sessions n JOIN location_equipment_limits e ON e.location_id=n.location_id WHERE n.id=NEW.session_id) THEN RAISE(ABORT,'resources_not_configured') END;
 SELECT CASE WHEN 1=1 AND EXISTS(SELECT 1 FROM class_sessions n JOIN location_equipment_limits e ON e.location_id=n.location_id WHERE n.id=NEW.session_id AND (
 SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.equipment_use='shared'))
 FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=e.shared_bows) THEN RAISE(ABORT,'shared_bows_full') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM class_sessions n JOIN location_equipment_limits e ON e.location_id=n.location_id WHERE n.id=NEW.session_id AND e.physical_limit IS NOT NULL AND (
 SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant))
 FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=e.physical_limit) THEN RAISE(ABORT,'physical_full') END;
END;
CREATE TRIGGER trial_transition_guard BEFORE UPDATE OF status ON trial_classes WHEN NEW.status<>OLD.status BEGIN
 SELECT CASE WHEN OLD.status<>'reserved' OR NEW.status NOT IN ('attended','cancelled') THEN RAISE(ABORT,'invalid_trial_transition') END;
END;
CREATE TRIGGER trial_identity_immutable BEFORE UPDATE OF id,session_id,distance_m ON trial_classes BEGIN SELECT RAISE(ABORT,'trial_identity_immutable'); END;
