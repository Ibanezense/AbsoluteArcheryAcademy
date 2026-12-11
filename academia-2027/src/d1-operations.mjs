// Capa de datos interna: el llamador debe autenticar, autorizar y validar
// permisos antes de invocar estas operaciones. No exponer directamente.
export async function getClassAccount(db, studentId, now = new Date()) {
  const row = await db.prepare(`SELECT a.balance, a.expires_on, a.revision,
    (SELECT count(*) FROM bookings b JOIN class_sessions s ON s.id=b.session_id WHERE b.student_id=a.student_id AND b.status='reserved' AND s.session_date>=?) AS committed
    FROM class_accounts a WHERE a.student_id=?`).bind(limaDate(now),studentId).first()
  if (!row) return null
  const active = row.expires_on !== null && row.expires_on >= limaDate(now)
  const balance = active ? row.balance : 0, committed = active ? row.committed : 0
  return { balance, expiresOn: row.expires_on, revision: row.revision,
    committed, available: Math.max(0,balance-committed) }
}
export async function reserveClass(db, booking, now = new Date()) {
  const { id, studentId, sessionId, distanceM, equipmentUse } = booking
  if (![id,studentId,sessionId].every(v=>typeof v==='string' && v.trim()) || !Number.isSafeInteger(distanceM) || distanceM<=0 || !['own','assigned','shared'].includes(equipmentUse)) throw new Error('Reserva inválida')
  await db.prepare('INSERT INTO bookings(id,student_id,session_id,distance_m,equipment_use) VALUES (?,?,?,?,?)').bind(id,studentId,sessionId,distanceM,equipmentUse).run()
  return getClassAccount(db,studentId,now)
}
export function limaDate(now = new Date()) {
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw new Error('Fecha inválida')
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now)
  const field = type => parts.find(part => part.type === type)?.value
  return `${field('year')}-${field('month')}-${field('day')}`
}
export async function markPresent(db, bookingId, now = new Date()) {
  if (typeof bookingId!=='string' || !bookingId.trim()) throw new Error('Reserva inválida')
  const today=limaDate(now)
  const result = await db.prepare(`UPDATE bookings SET status='attended' WHERE id=? AND status='reserved'
    AND EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=bookings.session_id AND s.session_date=? AND s.status='open')`).bind(bookingId,today).run()
  if (result.meta.changes!==1) throw new Error('La reserva no está disponible para asistencia hoy')
  return { marked: true }
}
// La ejecución programada debe invocar esta operación desde una ruta protegida.
// Las reservas sin asistencia dejan de comprometer el saldo después de su día en Lima.
export async function closePastReservations(db, now = new Date()) {
  const today=limaDate(now)
  const result=await db.prepare(`UPDATE bookings SET status='cancelled' WHERE status='reserved'
    AND EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=bookings.session_id AND s.session_date < ?)`).bind(today).run()
  return {cancelled:result.meta.changes}
}
// El servidor controla identidad, permisos y validación del pago antes de invocar.
// Cada INSERT crea el historial y actualiza el saldo mediante el trigger, en una operación.
export async function purchasePlan(db, {id,studentId,planId}, now = new Date()) {
  if (![id,studentId,planId].every(v=>typeof v==='string' && v.trim())) throw new Error('Compra inválida')
  const date=limaDate(now)
  const result=await db.prepare(`INSERT INTO membership_purchases(id,student_id,plan_id,purchased_on,classes,duration_days,resulting_expiry,resulting_balance)
    SELECT ?,a.student_id,p.id,?,p.classes,p.duration_days,
      date(CASE WHEN a.expires_on IS NOT NULL AND ?<=a.expires_on THEN a.expires_on ELSE ? END,
        printf('+%d days',CASE WHEN a.expires_on IS NOT NULL AND ?<=a.expires_on THEN p.duration_days ELSE p.duration_days-1 END)),
      (CASE WHEN a.expires_on IS NOT NULL AND ?<=a.expires_on THEN a.balance ELSE 0 END)+p.classes
    FROM class_accounts a JOIN plans p ON p.id=? AND p.active=1 WHERE a.student_id=?`).bind(id,date,date,date,date,date,planId,studentId).run()
  if (result.meta.changes!==1) throw new Error('Plan o cuenta no disponibles')
  return getClassAccount(db,studentId,now)
}
// Para reservas del alumno, la identidad y el equipo proceden de su cuenta autorizada.
async function closeStudentPastReservations(db,studentId,date) {
  await db.prepare("UPDATE bookings SET status='cancelled' WHERE student_id=? AND status='reserved' AND EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=bookings.session_id AND s.session_date<?)").bind(studentId,date).run()
}
export async function reserveForStudent(db, {id,studentId,sessionId,distanceM}, now = new Date()) {
  if (![id,studentId,sessionId].every(v=>typeof v==='string' && v.trim()) || !Number.isSafeInteger(distanceM) || distanceM<=0 || distanceM>100) throw new Error('Reserva inválida')
  const date=limaDate(now)
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Lima',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now)
  const part=type=>parts.find(p=>p.type===type)?.value
  const time=`${part('hour')}:${part('minute')}`
  await closeStudentPastReservations(db,studentId,date)
  const result=await db.prepare(`INSERT INTO bookings(id,student_id,session_id,distance_m,equipment_use)
    SELECT ?,st.id,s.id,?,st.bow_use FROM students st JOIN class_sessions s ON s.id=?
    JOIN student_allowed_locations allowed ON allowed.student_id=st.id AND allowed.location_id=s.location_id
    WHERE st.id=? AND st.bow_use IS NOT NULL AND (s.session_date>? OR (s.session_date=? AND s.starts_at>?))`).bind(id,distanceM,sessionId,studentId,date,date,time).run()
  if(result.meta.changes!==1)throw new Error('Turno no disponible')
  return getClassAccount(db,studentId,now)
}
export async function cancelStudentBooking(db, {bookingId,studentId}, now = new Date()) {
  if (![bookingId,studentId].every(v=>typeof v==='string'&&v.trim())) throw new Error('Reserva inválida')
  const result=await db.prepare(`UPDATE bookings SET status='cancelled' WHERE id=? AND student_id=? AND status='reserved'
    AND EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=bookings.session_id AND s.session_date>=?)`).bind(bookingId,studentId,limaDate(now)).run()
  if(result.meta.changes!==1)throw new Error('Reserva no disponible')
  return getClassAccount(db,studentId,now)
}
// D1 batch es transaccional: si un turno deja de estar disponible, ninguno se registra.
export async function reserveBatchForStudent(db, {studentId,bookings}, now=new Date()) {
  if(typeof studentId!=='string'||!studentId.trim()||!Array.isArray(bookings)||bookings.length<1||bookings.length>30)throw new Error('Reserva inválida')
  const ids=new Set()
  for(const b of bookings){if(!b||Object.keys(b).sort().join(',')!=='distanceM,sessionId'||typeof b.sessionId!=='string'||!b.sessionId.trim()||b.sessionId.length>128||!Number.isSafeInteger(b.distanceM)||b.distanceM<1||b.distanceM>100||ids.has(b.sessionId))throw new Error('Reserva inválida');ids.add(b.sessionId)}
  const date=limaDate(now),parts=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Lima',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now), part=type=>parts.find(p=>p.type===type)?.value,time=`${part('hour')}:${part('minute')}`
  const sql=`INSERT INTO bookings(id,student_id,session_id,distance_m,equipment_use) VALUES (?,?,
    CASE WHEN EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=? AND (s.session_date>? OR (s.session_date=? AND s.starts_at>?))) THEN ? ELSE NULL END,
    ?, (SELECT bow_use FROM students WHERE id=?))`
  const statements=bookings.map(b=>db.prepare(sql).bind(crypto.randomUUID(),studentId,b.sessionId,date,date,time,b.sessionId,b.distanceM,studentId))
  const cleanup=db.prepare("UPDATE bookings SET status='cancelled' WHERE student_id=? AND status='reserved' AND EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=bookings.session_id AND s.session_date<?)").bind(studentId,date)
  await db.batch([cleanup,...statements])
  return getClassAccount(db,studentId,now)
}
