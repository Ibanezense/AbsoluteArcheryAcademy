export async function listAgenda(db,from,to){
 const result=await db.prepare(`SELECT s.id,s.session_date,s.starts_at,s.ends_at,COALESCE(rl.physical_capacity,s.capacity) AS capacity,s.status,l.id AS location_id,l.name AS location,(SELECT count(*) FROM all_class_occupancy o WHERE o.session_id=s.id) AS occupied FROM class_sessions s JOIN locations l ON l.id=s.location_id LEFT JOIN session_resource_limits rl ON rl.id=s.id WHERE s.session_date BETWEEN ? AND ? ORDER BY s.session_date,s.starts_at,s.id LIMIT 500`).bind(from,to).all()
 return result.results.map(s=>({id:s.id,date:s.session_date,startsAt:s.starts_at,endsAt:s.ends_at,capacity:s.capacity,status:s.status,locationId:s.location_id,location:s.location,occupied:s.occupied}))
}
export async function readSessionDetail(db,id){
 const session=await db.prepare(`SELECT s.id,s.session_date,s.starts_at,s.ends_at,COALESCE(rl.physical_capacity,s.capacity) AS capacity,s.status,l.id AS location_id,l.name AS location FROM class_sessions s JOIN locations l ON l.id=s.location_id LEFT JOIN session_resource_limits rl ON rl.id=s.id WHERE s.id=?`).bind(id).first();if(!session)return null
 const [bookings,trials]=await Promise.all([
 db.prepare(`SELECT b.id,b.student_id,b.status,b.distance_m,b.equipment_use,s.full_name FROM bookings b JOIN students s ON s.id=b.student_id WHERE b.session_id=? ORDER BY s.full_name,b.id`).bind(id).all(),
 db.prepare(`SELECT id,full_name,status,distance_m FROM trial_classes WHERE session_id=? ORDER BY full_name,id`).bind(id).all()])
 return {session:{id:session.id,date:session.session_date,startsAt:session.starts_at,endsAt:session.ends_at,capacity:session.capacity,status:session.status,locationId:session.location_id,location:session.location},bookings:bookings.results.map(b=>({id:b.id,studentId:b.student_id,fullName:b.full_name,status:b.status,distanceM:b.distance_m,equipmentUse:b.equipment_use})),trials:trials.results.map(t=>({id:t.id,fullName:t.full_name,status:t.status,distanceM:t.distance_m}))}
}
