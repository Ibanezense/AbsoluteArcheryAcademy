DROP VIEW session_resource_limits;
CREATE VIEW session_resource_limits AS
 SELECT s.id,s.location_id,s.session_date,s.starts_at,s.ends_at,COALESCE(e.capacity_mode,'per_distance') AS capacity_mode,
 CASE WHEN e.capacity_mode='total_targets' THEN COALESCE((SELECT sum(target_count)*4 FROM distance_capacity d WHERE d.location_id=s.location_id),0)
 ELSE min(s.capacity,COALESCE(e.physical_limit,s.capacity)) END AS physical_capacity,
 COALESCE(w.shared_bows,e.shared_bows) AS shared_bows
 FROM class_sessions s LEFT JOIN location_equipment_limits e ON e.location_id=s.location_id
 LEFT JOIN location_weekday_bows w ON w.location_id=s.location_id AND w.weekday=CAST(strftime('%w',s.session_date) AS INTEGER);
