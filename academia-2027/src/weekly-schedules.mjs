import {limaDate} from './d1-operations.mjs'

// El aforo efectivo se determina por las pacas y los límites de la sede.
export function planWeeklySchedules(rows,capacityModes={}) {
 const seen=new Set()
 return rows.filter(row=>row.is_active).map(row=>{
  const start=String(row.start_time??'').slice(0,5),end=String(row.end_time??'').slice(0,5)
  const time=/^([01]\d|2[0-3]):[0-5]\d$/
  if(typeof row.id!=='string'||!row.id||typeof row.location_id!=='string'||!row.location_id||!Number.isInteger(row.weekday)||row.weekday<1||row.weekday>7||!time.test(start)||!time.test(end)||start>=end||row.physical_capacity!=null&&(!Number.isSafeInteger(row.physical_capacity)||row.physical_capacity<1||row.physical_capacity>500))throw new Error('Horario semanal inválido')
  if(row.physical_capacity==null&&capacityModes[row.location_id]!=='total_targets')throw new Error('Falta configurar el aforo de la sede')
  const weekday=row.weekday%7,key=[row.location_id,weekday,start,end].join('|')
  if(seen.has(key))throw new Error('Horario semanal duplicado')
  seen.add(key)
  return {id:row.id,locationId:row.location_id,weekday,startsAt:start,endsAt:end,capacity:row.physical_capacity??500,active:1}
 })
}

export function plannedSessions(schedules,now,days=30) {
 if(!(now instanceof Date)||!Number.isFinite(now.valueOf())||!Number.isInteger(days)||days<1||days>90)throw new Error('Rango inválido')
 const today=limaDate(now),time=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Lima',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now),start=new Date(today+'T00:00:00Z'),sessions=[]
 for(let offset=0;offset<=days;offset++){
  const day=new Date(start.valueOf()+offset*86400000),date=day.toISOString().slice(0,10)
  for(const schedule of schedules)if(schedule.active&&schedule.weekday===day.getUTCDay()&&(date>today||schedule.startsAt>time))sessions.push({scheduleId:schedule.id,locationId:schedule.locationId,date,startsAt:schedule.startsAt,endsAt:schedule.endsAt,capacity:schedule.capacity})
 }
 return sessions
}

export async function readWeeklySchedules(db) {
 const rows=await db.prepare('SELECT id,location_id,weekday,starts_at,ends_at,capacity,active FROM weekly_schedules ORDER BY location_id,weekday,starts_at,id').all()
 return rows.results.map(x=>({id:x.id,locationId:x.location_id,weekday:x.weekday,startsAt:x.starts_at,endsAt:x.ends_at,capacity:x.capacity,active:x.active}))
}

// Una sesión cancelada también bloquea la recreación automática de ese turno.
export async function materializeWeeklySessions(db,now,days=30) {
 const schedules=await readWeeklySchedules(db),rows=plannedSessions(schedules,now,days)
 for(let offset=0;offset<rows.length;offset+=80) {
  const statements=rows.slice(offset,offset+80).map(s=>db.prepare(`INSERT INTO class_sessions(id,location_id,session_date,starts_at,ends_at,capacity) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM weekly_schedules WHERE id=? AND active=1) AND NOT EXISTS(SELECT 1 FROM class_sessions WHERE location_id=? AND session_date=? AND starts_at=? AND ends_at=?)`).bind(`weekly:${s.scheduleId}:${s.date}`,s.locationId,s.date,s.startsAt,s.endsAt,s.capacity,s.scheduleId,s.locationId,s.date,s.startsAt,s.endsAt))
  if(statements.length)await db.batch(statements)
 }
}
