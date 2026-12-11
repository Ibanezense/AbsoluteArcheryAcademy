import {limaDate} from './d1-operations.mjs'
const field=(parts,name)=>parts.find(p=>p.type===name)?.value
function validDate(date) { if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;const parsed=new Date(`${date}T00:00:00Z`);return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===date }
export function validateWindow(from,to) {if(!validDate(from)||!validDate(to))return false;const delta=Date.parse(`${to}T00:00:00Z`)-Date.parse(`${from}T00:00:00Z`);return delta>=0&&delta<=30*86400000}
export async function readStudent(db,studentId) {
  const row=await db.prepare(`SELECT s.full_name,l.name AS location,s.bow_use FROM students s LEFT JOIN locations l ON l.id=s.home_location_id WHERE s.id=?`).bind(studentId).first()
  return row?{fullName:row.full_name,location:row.location,bowUse:row.bow_use}:null
}
export async function readBookings(db,studentId,now=new Date()) {
  const res=await db.prepare(`SELECT b.id,b.status,b.distance_m,s.id AS session_id,s.session_date,s.starts_at,s.ends_at,l.name AS location
    FROM bookings b JOIN class_sessions s ON s.id=b.session_id JOIN locations l ON l.id=s.location_id
    WHERE b.student_id=? ORDER BY s.session_date DESC,s.starts_at DESC,b.id DESC LIMIT 100`).bind(studentId).all()
  return res.results.map(r=>({id:r.id,sessionId:r.session_id,status:r.status==='reserved'&&r.session_date<limaDate(now)?'cancelled':r.status,distanceM:r.distance_m,date:r.session_date,startsAt:r.starts_at,endsAt:r.ends_at,location:r.location}))
}
export async function readSessions(db,studentId,from,to,now=new Date()) {
  if(!validateWindow(from,to))throw new Error('Rango inválido')
  const date=limaDate(now),parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Lima',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now)
  const time=`${field(parts,'hour')}:${field(parts,'minute')}`
  const result=await db.prepare(`SELECT s.id,s.location_id,s.session_date,s.starts_at,s.ends_at,COALESCE(rl.physical_capacity,0) AS capacity,rl.shared_bows AS daily_shared_bows,l.name AS location,
    (SELECT count(*) FROM all_class_occupancy b WHERE b.session_id=s.id) AS occupied,
    EXISTS(SELECT 1 FROM bookings own WHERE own.session_id=s.id AND own.student_id=a.student_id AND own.status IN ('reserved','attended')) AS already_booked,
    (SELECT group_concat(d.distance_m) FROM distance_capacity d WHERE d.location_id=s.location_id AND d.target_count>0) AS distances
    FROM class_sessions s JOIN locations l ON l.id=s.location_id LEFT JOIN session_resource_limits rl ON rl.id=s.id JOIN student_allowed_locations a ON a.location_id=s.location_id
    JOIN class_accounts ca ON ca.student_id=a.student_id WHERE a.student_id=? AND s.status='open'
    AND s.session_date BETWEEN ? AND ? AND s.session_date<=ca.expires_on
    AND (s.session_date>? OR (s.session_date=? AND s.starts_at>?)) ORDER BY s.session_date,s.starts_at,s.id LIMIT 200`).bind(studentId,from,to,date,date,time).all()
  const [configuration,occupancy]=await db.batch([
    db.prepare(`SELECT a.location_id,d.distance_m,d.target_count,e.capacity_mode,st.bow_use FROM student_allowed_locations a JOIN students st ON st.id=a.student_id JOIN distance_capacity d ON d.location_id=a.location_id AND d.target_count>0 LEFT JOIN location_equipment_limits e ON e.location_id=a.location_id WHERE a.student_id=? ORDER BY a.location_id,d.distance_m`).bind(studentId),
    db.prepare(`SELECT s.location_id,s.session_date,s.starts_at,s.ends_at,o.distance_m,o.equipment_use,count(*) AS n FROM class_sessions s JOIN student_allowed_locations a ON a.location_id=s.location_id JOIN all_class_occupancy o ON o.session_id=s.id WHERE a.student_id=? AND s.status='open' AND s.session_date BETWEEN ? AND ? GROUP BY s.id,o.distance_m,o.equipment_use`).bind(studentId,from,to)
  ])
  const byLocation=new Map(),byDate=new Map()
  for(const c of configuration.results){const list=byLocation.get(c.location_id)||[];list.push(c);byLocation.set(c.location_id,list)}
  for(const o of occupancy.results){const key=`${o.location_id}|${o.session_date}`,list=byDate.get(key)||[];list.push(o);byDate.set(key,list)}
  return result.results.map(r=>{
    const events=[];for(const o of byDate.get(`${r.location_id}|${r.session_date}`)||[]){if(o.starts_at>=r.ends_at||o.ends_at<=r.starts_at)continue;events.push({time:o.starts_at<r.starts_at?r.starts_at:o.starts_at,delta:o.n,distance:o.distance_m,shared:o.equipment_use==='shared'});if(o.ends_at<r.ends_at)events.push({time:o.ends_at,delta:-o.n,distance:o.distance_m,shared:o.equipment_use==='shared'})}
    events.sort((a,b)=>a.time.localeCompare(b.time)||a.delta-b.delta);let physical=0,shared=0,physicalPeak=0,sharedPeak=0;const current=new Map(),peaks=new Map()
    for(const e of events){physical+=e.delta;if(e.shared)shared+=e.delta;const value=(current.get(e.distance)||0)+e.delta;current.set(e.distance,value);peaks.set(e.distance,Math.max(peaks.get(e.distance)||0,value));physicalPeak=Math.max(physicalPeak,physical);sharedPeak=Math.max(sharedPeak,shared)}
    const options=(byLocation.get(r.location_id)||[]).map(a=>{const limits=[r.capacity-physicalPeak];if(a.capacity_mode!=='total_targets')limits.push(a.target_count*4-(peaks.get(a.distance_m)||0));if(a.bow_use==='shared')limits.push(r.daily_shared_bows===null?0:r.daily_shared_bows-sharedPeak);if(!a.bow_use)limits.push(0);return {distanceM:a.distance_m,available:Math.max(0,Math.min(...limits))}})
    return {id:r.id,date:r.session_date,startsAt:r.starts_at,endsAt:r.ends_at,capacity:r.capacity,occupied:r.occupied,alreadyBooked:!!r.already_booked,location:r.location,distances:options.map(o=>o.distanceM),distanceAvailability:options,available:Math.max(0,...options.map(o=>o.available))}
  })
}
