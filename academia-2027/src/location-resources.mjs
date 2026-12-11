import {limaDate} from './d1-operations.mjs'
export async function readLocationResources(db){
 const [sites,distances,weekdays]=await Promise.all([db.prepare('SELECT l.id,l.name,e.shared_bows,e.physical_limit,e.trial_limit,e.capacity_mode FROM locations l LEFT JOIN location_equipment_limits e ON e.location_id=l.id ORDER BY l.name,l.id').all(),db.prepare('SELECT location_id,distance_m,target_count FROM distance_capacity ORDER BY distance_m').all(),db.prepare('SELECT location_id,weekday,shared_bows FROM location_weekday_bows ORDER BY weekday').all()])
 return sites.results.map(s=>({id:s.id,name:s.name,sharedBows:s.shared_bows,physicalLimit:s.physical_limit,trialLimit:s.trial_limit,capacityMode:s.capacity_mode,weekdayBows:weekdays.results.filter(x=>x.location_id===s.id).map(x=>({weekday:x.weekday,sharedBows:x.shared_bows})),distances:distances.results.filter(d=>d.location_id===s.id).map(d=>({distanceM:d.distance_m,targetCount:d.target_count}))}))
}
export async function setLocationResources(db,{locationId,sharedBows,physicalLimit,trialLimit},now){
 const date=limaDate(now)
 const r=await db.prepare(`INSERT INTO location_equipment_limits(location_id,shared_bows,physical_limit,trial_limit)
 SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM locations WHERE id=?) AND NOT EXISTS(
 SELECT 1 FROM class_sessions m WHERE m.location_id=? AND m.session_date>=? AND m.status='open' AND (
 (SELECT count(*) FROM all_class_occupancy o JOIN class_sessions s ON s.id=o.session_id WHERE s.location_id=m.location_id AND s.session_date=m.session_date AND s.status='open' AND s.starts_at<=m.starts_at AND s.ends_at>m.starts_at AND o.equipment_use='shared')>COALESCE((SELECT w.shared_bows FROM location_weekday_bows w WHERE w.location_id=m.location_id AND w.weekday=CAST(strftime('%w',m.session_date) AS INTEGER)),?)
 OR (? IS NOT NULL AND (SELECT count(*) FROM all_class_occupancy o JOIN class_sessions s ON s.id=o.session_id WHERE s.location_id=m.location_id AND s.session_date=m.session_date AND s.status='open' AND s.starts_at<=m.starts_at AND s.ends_at>m.starts_at)>?)
 OR (? IS NOT NULL AND (SELECT count(*) FROM trial_classes t WHERE t.session_id=m.id AND t.status IN ('reserved','attended'))>?)))
 ON CONFLICT(location_id) DO UPDATE SET shared_bows=excluded.shared_bows,physical_limit=excluded.physical_limit,trial_limit=CASE WHEN ? THEN excluded.trial_limit ELSE location_equipment_limits.trial_limit END`).bind(locationId,sharedBows,physicalLimit,trialLimit??null,locationId,locationId,date,sharedBows,physicalLimit,physicalLimit,trialLimit??null,trialLimit??null,trialLimit!==undefined?1:0).run()
 return r.meta.changes===1
}
export async function setWeekdayBows(db,{locationId,weekday,sharedBows},now){
 const r=await db.prepare(`INSERT INTO location_weekday_bows(location_id,weekday,shared_bows)
 SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM location_equipment_limits WHERE location_id=?) AND NOT EXISTS(
 SELECT 1 FROM class_sessions n WHERE n.location_id=? AND n.session_date>=? AND n.status='open' AND CAST(strftime('%w',n.session_date) AS INTEGER)=? AND
 (SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant AND o.equipment_use='shared')) FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments)>?)
 ON CONFLICT(location_id,weekday) DO UPDATE SET shared_bows=excluded.shared_bows`).bind(locationId,weekday,sharedBows,locationId,locationId,limaDate(now),weekday,sharedBows).run()
 return r.meta.changes===1
}
export async function setDistanceCapacity(db,{locationId,distanceM,targetCount},now){
 const config=await db.prepare('SELECT capacity_mode FROM location_equipment_limits WHERE location_id=?').bind(locationId).first()
 if(config?.capacity_mode==='total_targets'){
  const r=await db.prepare(`INSERT INTO distance_capacity(location_id,distance_m,target_count)
   SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM locations WHERE id=?) AND NOT EXISTS(
    SELECT 1 FROM class_sessions n WHERE n.location_id=? AND n.session_date>=? AND n.status='open' AND (
      (?=0 AND EXISTS(SELECT 1 FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND o.distance_m=?)) OR
      (SELECT max((SELECT count(*) FROM all_class_occupancy o JOIN class_sessions x ON x.id=o.session_id WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at<=moments.instant AND x.ends_at>moments.instant)) FROM (SELECT n.starts_at AS instant UNION SELECT x.starts_at FROM class_sessions x WHERE x.location_id=n.location_id AND x.session_date=n.session_date AND x.status='open' AND x.starts_at>n.starts_at AND x.starts_at<n.ends_at) moments) > 4*(?+COALESCE((SELECT sum(target_count) FROM distance_capacity WHERE location_id=? AND distance_m<>?),0))
    )) ON CONFLICT(location_id,distance_m) DO UPDATE SET target_count=excluded.target_count`).bind(locationId,distanceM,targetCount,locationId,locationId,limaDate(now),targetCount,distanceM,targetCount,locationId,distanceM).run()
  return r.meta.changes===1
 }
 const r=await db.prepare(`INSERT INTO distance_capacity(location_id,distance_m,target_count)
 SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM locations WHERE id=?) AND NOT EXISTS(
 SELECT 1 FROM class_sessions m WHERE m.location_id=? AND m.session_date>=? AND m.status='open' AND
 (SELECT count(*) FROM all_class_occupancy o JOIN class_sessions s ON s.id=o.session_id WHERE s.location_id=m.location_id AND s.session_date=m.session_date AND s.status='open' AND s.starts_at<=m.starts_at AND s.ends_at>m.starts_at AND o.distance_m=?)>?)
 ON CONFLICT(location_id,distance_m) DO UPDATE SET target_count=excluded.target_count`).bind(locationId,distanceM,targetCount,locationId,locationId,limaDate(now),distanceM,targetCount*4).run()
 return r.meta.changes===1
}
