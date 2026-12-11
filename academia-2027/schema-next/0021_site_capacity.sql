-- El aforo global usa el total de pacas configuradas; no reparte cupos por distancia.
ALTER TABLE location_equipment_limits ADD COLUMN capacity_mode TEXT NOT NULL DEFAULT 'per_distance' CHECK(capacity_mode IN ('per_distance','total_targets'));
CREATE TABLE location_weekday_bows (
 location_id TEXT NOT NULL REFERENCES locations(id),
 weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6),
 shared_bows INTEGER NOT NULL CHECK(shared_bows>=0),
 PRIMARY KEY(location_id,weekday)
);
CREATE VIEW session_resource_limits AS
 SELECT s.id,s.location_id,s.session_date,s.starts_at,s.ends_at,COALESCE(e.capacity_mode,'per_distance') AS capacity_mode,
 CASE WHEN e.capacity_mode='total_targets' THEN min(COALESCE((SELECT sum(target_count)*4 FROM distance_capacity d WHERE d.location_id=s.location_id),0),COALESCE(e.physical_limit,2147483647))
 ELSE min(s.capacity,COALESCE(e.physical_limit,s.capacity)) END AS physical_capacity,
 COALESCE(w.shared_bows,e.shared_bows) AS shared_bows
 FROM class_sessions s LEFT JOIN location_equipment_limits e ON e.location_id=s.location_id
 LEFT JOIN location_weekday_bows w ON w.location_id=s.location_id AND w.weekday=CAST(strftime('%w',s.session_date) AS INTEGER);

DROP TRIGGER booking_insert_guard;
CREATE TRIGGER booking_insert_guard BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NEW.status<>'reserved' THEN RAISE(ABORT,'booking_must_start_reserved') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM class_sessions s JOIN class_accounts a ON a.student_id=NEW.student_id WHERE s.id=NEW.session_id AND s.status='open' AND a.expires_on IS NOT NULL AND s.session_date<=a.expires_on) THEN RAISE(ABORT,'session_or_membership_invalid') END;
 SELECT CASE WHEN (SELECT count(*) FROM bookings b WHERE b.student_id=NEW.student_id AND b.status='reserved') >= (SELECT balance FROM class_accounts WHERE student_id=NEW.student_id) THEN RAISE(ABORT,'insufficient_unreserved_classes') END;
END;
DROP TRIGGER booking_location_resources;
CREATE TRIGGER booking_location_resources BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM students WHERE id=NEW.student_id AND bow_use=NEW.equipment_use) THEN RAISE(ABORT,'equipment_mismatch') END;
END;
DROP TRIGGER bookings_combined_resources;
CREATE TRIGGER bookings_combined_resources BEFORE INSERT ON bookings BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM session_resource_limits n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m AND d.target_count>0 JOIN class_sessions s ON s.id=n.id AND s.status='open' WHERE n.id=NEW.session_id) THEN RAISE(ABORT,'resources_not_configured') END;
 SELECT CASE WHEN NEW.equipment_use='shared' AND EXISTS(SELECT 1 FROM session_resource_limits WHERE id=NEW.session_id AND shared_bows IS NULL) THEN RAISE(ABORT,'shared_bows_not_configured') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM session_resource_limits n WHERE n.id=NEW.session_id AND (SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant)) FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=n.physical_capacity) THEN RAISE(ABORT,'physical_full') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM session_resource_limits n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m WHERE n.id=NEW.session_id AND n.capacity_mode='per_distance' AND (SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.distance_m=NEW.distance_m)) FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=d.target_count*4) THEN RAISE(ABORT,'distance_full') END;
 SELECT CASE WHEN NEW.equipment_use='shared' AND EXISTS(SELECT 1 FROM session_resource_limits n WHERE n.id=NEW.session_id AND (SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.equipment_use='shared')) FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=n.shared_bows) THEN RAISE(ABORT,'shared_bows_full') END;
END;
DROP TRIGGER trial_classes_combined_resources;
CREATE TRIGGER trial_classes_combined_resources BEFORE INSERT ON trial_classes BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM session_resource_limits n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m AND d.target_count>0 JOIN class_sessions s ON s.id=n.id AND s.status='open' WHERE n.id=NEW.session_id) THEN RAISE(ABORT,'resources_not_configured') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM session_resource_limits WHERE id=NEW.session_id AND shared_bows IS NULL) THEN RAISE(ABORT,'resources_not_configured') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM session_resource_limits n WHERE n.id=NEW.session_id AND (SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant)) FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=n.physical_capacity) THEN RAISE(ABORT,'physical_full') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM session_resource_limits n JOIN distance_capacity d ON d.location_id=n.location_id AND d.distance_m=NEW.distance_m WHERE n.id=NEW.session_id AND n.capacity_mode='per_distance' AND (SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.distance_m=NEW.distance_m)) FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=d.target_count*4) THEN RAISE(ABORT,'distance_full') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM session_resource_limits n WHERE n.id=NEW.session_id AND (SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.equipment_use='shared')) FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>=n.shared_bows) THEN RAISE(ABORT,'shared_bows_full') END;
END;
