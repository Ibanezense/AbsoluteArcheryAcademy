import {readDashboard} from './admin-dashboard.mjs'
import {readLocationResources,setLocationResources,setDistanceCapacity,setWeekdayBows} from './location-resources.mjs'
import {readWeeklySchedules,materializeWeeklySessions} from './weekly-schedules.mjs'
import {readNotifications,markNotificationsRead} from './notifications-store.mjs'
import {purchaseForStudent,membershipHistory} from './membership-store.mjs'
import {getAdminStudentProfile,saveAdminStudentDetails} from './admin-student-profile.mjs'
import {listAgenda,readSessionDetail} from './admin-agenda.mjs'
import {validMonth,readFinance,saveReceipt} from './finance-store.mjs'
import {requestRenewal,decideRenewal,listRenewals} from './renewal-store.mjs'
import {addSportControl,readSportControls,readSportRevision} from './sport-store.mjs'
import {readStudent,readBookings,readSessions,validateWindow} from './student-read.mjs'
import {login,authenticate,logout,provisionStudentAccess,resetStudentAccess,setStudentAccessBlocked} from './auth.mjs'
import {limaDate,getClassAccount,reserveForStudent,reserveBatchForStudent,markPresent,cancelStudentBooking} from './d1-operations.mjs'
const noStore={'Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'}
function json(data,status=200,headers={}) {return new Response(JSON.stringify(data),{status,headers:{...noStore,'Content-Type':'application/json; charset=utf-8',...headers}})}
async function bodyJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type')||'')) throw new Error('invalid_body')
  const length=request.headers.get('content-length');if(length && (!/^\d+$/.test(length)||Number(length)>8192)) throw new Error('invalid_body')
  if(!request.body)throw new Error('invalid_body')
  const reader=request.body.getReader(),chunks=[];let size=0
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();throw new Error('invalid_body')}chunks.push(value)}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
  const parsed=JSON.parse(new TextDecoder().decode(bytes));if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('invalid_body');return parsed
}
export async function handleRequest(request,env,now=new Date()) {
  const url=new URL(request.url),path=url.pathname
  if (!path.startsWith('/api/')) return json({error:'No encontrado'},404)
  if (!env?.DB || !env.AUTH_SECRET) return json({error:'Servicio no disponible'},503)
  if (!['GET','POST'].includes(request.method)) return json({error:'Método no permitido'},405)
  if (request.method==='POST' && request.headers.get('origin')!==url.origin) return json({error:'Solicitud no permitida'},403)
  if(path==='/api/login' && request.method==='POST') {
    try {const body=await bodyJson(request), ip=request.headers.get('CF-Connecting-IP');const result=await login(env.DB,{code:body.accessCode,ip,secret:env.AUTH_SECRET,now});return json({role:result.role},200,{'Set-Cookie':result.cookie})}
    catch(e){if(e.message==='Demasiados intentos')return json({error:'Demasiados intentos'},429,{'Retry-After':'900'});if(e.message==='Acceso no válido')return json({error:'Acceso no válido'},401);if(e.message==='invalid_body'||e instanceof SyntaxError)return json({error:'Solicitud inválida'},400);return json({error:'Servicio no disponible'},503)}
  }
  try {
    const cookie=request.headers.get('cookie')||'',principal=await authenticate(env.DB,cookie,now)
    if(!principal)return json({error:'Inicia sesión'},401)
    if(path==='/api/session' && request.method==='GET')return json({role:principal.role})
    if(path==='/api/logout' && request.method==='POST')return json({ok:true},200,{'Set-Cookie':await logout(env.DB,cookie,now)})
    if(path==='/api/notifications' && request.method==='GET') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      return json(await readNotifications(env.DB,principal.studentId))
    }
    if(path==='/api/notifications/read' && request.method==='POST') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).length)return json({error:'Solicitud inválida'},400)
      await markNotificationsRead(env.DB,principal.studentId,now);return json({ok:true})
    }
    if(path==='/api/plans' && request.method==='GET') {
      if(principal.role!=='student')return json({error:'Acceso denegado'},403)
      const r=await env.DB.prepare('SELECT id,name,classes,duration_days,price_cents FROM plans WHERE active=1 ORDER BY price_cents,id').all()
      return json({plans:r.results.map(p=>({id:p.id,name:p.name,classes:p.classes,durationDays:p.duration_days,priceCents:p.price_cents}))})
    }
    if(path==='/api/renewals' && principal.role==='student' && principal.studentId) {
      if(request.method==='GET')return json({requests:await listRenewals(env.DB,principal.studentId)})
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).join(',')!=='planId'||typeof b.planId!=='string'||!b.planId.trim()||b.planId.length>128)return json({error:'Solicitud inválida'},400)
      try{const renewal=await requestRenewal(env.DB,principal.studentId,b.planId,now);return renewal?json({request:renewal},201):json({error:'Plan no disponible'},409)}catch(e){if(/UNIQUE constraint/.test(String(e)))return json({error:'Ya tienes una solicitud pendiente.'},409);throw e}
    }
    if(path==='/api/admin/renewals' && request.method==='GET') {
      if(principal.role!=='admin')return json({error:'Acceso denegado'},403)
      return json({requests:await listRenewals(env.DB)})
    }
    if(path==='/api/admin/renewals/decide' && request.method==='POST') {
      if(principal.role!=='admin')return json({error:'Acceso denegado'},403)
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='decision,method,requestId'||typeof b.requestId!=='string'||!b.requestId.trim()||!['approve','reject'].includes(b.decision)||typeof b.method!=='string'||b.method.length>80||(b.decision==='approve'&&!b.method.trim()))return json({error:'Solicitud inválida'},400)
      try{return await decideRenewal(env.DB,{requestId:b.requestId,decision:b.decision,method:b.method.trim()},now)?json({ok:true}):json({error:'Solicitud ya procesada o inexistente'},409)}catch(e){if(/renewal_plan_changed|renewal_missing_account|invalid_membership_purchase/.test(String(e)))return json({error:'El plan o la cuenta cambió; revisa la solicitud.'},409);throw e}
    }
    if(path==='/api/sport-controls/detail' && request.method==='GET') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      const id=url.searchParams.get('id');if(!id||id.length>128)return json({error:'Control inválido'},400)
      const r=await env.DB.prepare('SELECT notes FROM sport_controls WHERE id=? AND student_id=?').bind(id,principal.studentId).first()
      return r?json({control:{id,notes:r.notes}}):json({error:'Control no encontrado'},404)
    }
    if(path==='/api/sport-controls/revision' && request.method==='GET') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      return json(await readSportRevision(env.DB,principal.studentId))
    }
    if(path==='/api/sport-controls' && request.method==='GET') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      return json(await readSportControls(env.DB,principal.studentId))
    }
    if(path==='/api/admin/sport-controls' && request.method==='GET') {
      if(principal.role!=='admin')return json({error:'Acceso denegado'},403)
      const id=url.searchParams.get('studentId');if(!id||id.length>128)return json({error:'Alumno inválido'},400)
      const student=await env.DB.prepare('SELECT id FROM students WHERE id=?').bind(id).first();return student?json(await readSportControls(env.DB,id)):json({error:'Alumno no encontrado'},404)
    }
    if(path==='/api/admin/sport-controls' && request.method==='POST') {
      if(principal.role!=='admin')return json({error:'Acceso denegado'},403)
      let body;try{body=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(body).sort().join(',')!=='bow,date,distance,location,notes,series,studentId'||typeof body.studentId!=='string'||!body.studentId.trim()||typeof body.notes!=='string'||body.notes.length>1000)return json({error:'Solicitud inválida'},400)
      let control;try{control=await addSportControl(env.DB,body.studentId,body)}catch(e){if(e instanceof TypeError||/Indica|Selecciona/.test(String(e)))return json({error:'Datos del control inválidos'},400);throw e}
      return control?json({control},201):json({error:'Alumno no encontrado'},404)
    }
    if(path==='/api/account' && request.method==='GET') {if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403);const account=await getClassAccount(env.DB,principal.studentId,now);return account?json(account):json({error:'No disponible'},404)}
    if(['/api/student','/api/bookings','/api/sessions'].includes(path) && request.method==='GET') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      if(path==='/api/student'){const student=await readStudent(env.DB,principal.studentId);return student?json({student}):json({error:'No disponible'},404)}
      if(path==='/api/bookings')return json({bookings:await readBookings(env.DB,principal.studentId,now)})
      const from=url.searchParams.get('from'),to=url.searchParams.get('to');if(!validateWindow(from,to))return json({error:'Rango inválido'},400)
      return json({sessions:await readSessions(env.DB,principal.studentId,from,to,now)})
    }
    if(path==='/api/bookings/batch' && request.method==='POST') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      let body;try{body=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(body).join(',')!=='bookings'||!Array.isArray(body.bookings))return json({error:'Solicitud inválida'},400)
      try {const account=await reserveBatchForStudent(env.DB,{studentId:principal.studentId,bookings:body.bookings},now);return json({account},201)}
      catch(e){if(/Reserva inválida/.test(String(e)))return json({error:'Solicitud inválida'},400);if(/session_or_membership_invalid|insufficient_unreserved_classes|session_full|distance_full|distance_not_configured|shared_bows_full|shared_bows_not_configured|resources_not_configured|physical_full|equipment_mismatch|location_not_allowed|UNIQUE constraint|NOT NULL constraint/.test(String(e)))return json({error:'Una o más reservas ya no están disponibles.'},409);throw e}
    }
    if(path==='/api/bookings/cancel' && request.method==='POST') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      let body;try{body=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(body).join(',')!=='bookingId'||typeof body.bookingId!=='string'||!body.bookingId.trim())return json({error:'Solicitud inválida'},400)
      try{return json({account:await cancelStudentBooking(env.DB,{bookingId:body.bookingId,studentId:principal.studentId},now)})}
      catch(e){if(/Reserva no disponible|invalid_booking_transition/.test(String(e)))return json({error:'La reserva no está disponible.'},409);throw e}
    }
    if(path==='/api/bookings' && request.method==='POST') {
      if(principal.role!=='student'||!principal.studentId)return json({error:'Acceso denegado'},403)
      let body; try {body=await bodyJson(request)} catch {return json({error:'Solicitud inválida'},400)}
      if(Object.keys(body).sort().join(',')!=='distanceM,sessionId'||typeof body.sessionId!=='string'||!body.sessionId.trim()||!Number.isSafeInteger(body.distanceM)||body.distanceM<1||body.distanceM>100)return json({error:'Solicitud inválida'},400)
      try {const account=await reserveForStudent(env.DB,{id:crypto.randomUUID(),studentId:principal.studentId,sessionId:body.sessionId,distanceM:body.distanceM},now);return json({account},201)}
      catch(e){if(/Turno no disponible|session_or_membership_invalid|insufficient_unreserved_classes|session_full|distance_full|distance_not_configured|shared_bows_full|shared_bows_not_configured|resources_not_configured|physical_full|equipment_mismatch|location_not_allowed|UNIQUE constraint/.test(String(e)))return json({error:'La reserva no está disponible. Actualiza los horarios e inténtalo de nuevo.'},409);throw e}
    }
    if(path.startsWith('/api/admin/') && principal.role!=='admin')return json({error:'Acceso denegado'},403)
    if(path==='/api/admin/trial-leads' && request.method==='GET') {
      const r=await env.DB.prepare("SELECT id,full_name,age,phone,created_on FROM trial_leads l WHERE status='pending' AND NOT EXISTS(SELECT 1 FROM trial_classes t WHERE t.lead_id=l.id) ORDER BY created_on DESC,id DESC LIMIT 200").all();return json({leads:r.results.map(x=>({id:x.id,fullName:x.full_name,age:x.age,phone:x.phone,createdOn:x.created_on}))})
    }
    if(path==='/api/admin/trial-leads' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='age,fullName,phone'||typeof b.fullName!=='string'||!b.fullName.trim()||b.fullName.trim().length>150||!Number.isSafeInteger(b.age)||b.age<1||b.age>120||typeof b.phone!=='string'||b.phone.trim().length>30)return json({error:'Revisa los datos del interesado.'},400)
      const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO trial_leads(id,full_name,age,phone,created_on) VALUES (?,?,?,?,?)').bind(id,b.fullName.trim(),b.age,b.phone.trim()||null,limaDate(now)).run();return json({id},201)
    }
    if(path==='/api/admin/trial-leads/discard' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)};if(Object.keys(b).join(',')!=='leadId'||typeof b.leadId!=='string'||!b.leadId.trim()||b.leadId.length>128)return json({error:'Solicitud inválida'},400)
      const r=await env.DB.prepare("UPDATE trial_leads SET status='discarded' WHERE id=? AND status='pending' AND NOT EXISTS(SELECT 1 FROM trial_classes t WHERE t.lead_id=trial_leads.id)").bind(b.leadId).run();return r.meta.changes===1?json({ok:true}):json({error:'El interesado ya no está disponible.'},409)
    }
    if(path==='/api/admin/trials/followup' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='outcome,trialId'||typeof b.trialId!=='string'||!b.trialId.trim()||b.trialId.length>128||!['pending','enrolled','not_interested'].includes(b.outcome))return json({error:'Datos de seguimiento inválidos.'},400)
      const r=await env.DB.prepare("UPDATE trial_classes SET followup_status=? WHERE id=? AND status='attended' AND (?='enrolled' OR NOT EXISTS(SELECT 1 FROM trial_conversions WHERE trial_id=trial_classes.id))").bind(b.outcome,b.trialId,b.outcome).run();return r.meta.changes===1?json({ok:true}):json({error:'Solo se puede hacer seguimiento de clases realizadas.'},409)
    }
    if(path==='/api/admin/trials/status' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='status,trialId'||typeof b.trialId!=='string'||!b.trialId.trim()||!['attended','cancelled'].includes(b.status))return json({error:'Solicitud inválida'},400)
      const today=limaDate(now),result=await env.DB.prepare(`UPDATE trial_classes SET status=? WHERE id=? AND status='reserved' AND EXISTS(SELECT 1 FROM class_sessions s WHERE s.id=trial_classes.session_id AND ( (?='attended' AND s.session_date=? AND s.status='open') OR (?='cancelled' AND s.session_date>=?) ))`).bind(b.status,b.trialId,b.status,today,b.status,today).run()
      return result.meta.changes===1?json({ok:true}):json({error:'La clase de prueba no está disponible.'},409)
    }
    if(path==='/api/admin/trials' && request.method==='GET') {
      const r=await env.DB.prepare(`SELECT t.id,t.full_name,t.age,t.status,t.followup_status,t.amount_cents,t.method,s.session_date,s.starts_at,l.id AS location_id,l.name AS location,lead.phone,conv.student_id AS converted_student_id FROM trial_classes t JOIN class_sessions s ON s.id=t.session_id JOIN locations l ON l.id=s.location_id LEFT JOIN trial_leads lead ON lead.id=t.lead_id LEFT JOIN trial_conversions conv ON conv.trial_id=t.id ORDER BY s.session_date DESC,s.starts_at DESC,t.id DESC LIMIT 200`).all()
      return json({trials:r.results.map(t=>({id:t.id,fullName:t.full_name,age:t.age,status:t.status,followupStatus:t.followup_status,convertedStudentId:t.converted_student_id,phone:t.phone,locationId:t.location_id,amountCents:t.amount_cents,method:t.method,date:t.session_date,startsAt:t.starts_at,location:t.location}))})
    }
    if(path==='/api/admin/trial-sessions' && request.method==='GET') {
      const date=limaDate(now),time=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Lima',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now)
      const r=await env.DB.prepare(`SELECT s.id,s.session_date,s.starts_at,l.name AS location,group_concat(d.distance_m) AS distances FROM class_sessions s JOIN locations l ON l.id=s.location_id JOIN distance_capacity d ON d.location_id=s.location_id AND d.target_count>0 JOIN location_equipment_limits e ON e.location_id=s.location_id WHERE s.status='open' AND (s.session_date>? OR (s.session_date=? AND s.starts_at>?)) AND s.session_date<=date(?,'+30 days') GROUP BY s.id ORDER BY s.session_date,s.starts_at LIMIT 200`).bind(date,date,time,date).all()
      return json({sessions:r.results.map(x=>({id:x.id,date:x.session_date,startsAt:x.starts_at,location:x.location,distances:x.distances.split(',').map(Number)}))})
    }
    if(path==='/api/admin/trials' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(!['age,amountCents,distanceM,fullName,method,sessionId','age,amountCents,distanceM,fullName,leadId,method,sessionId'].includes(Object.keys(b).sort().join(','))||(b.leadId!==undefined&&(typeof b.leadId!=='string'||!b.leadId.trim()||b.leadId.length>128))||typeof b.fullName!=='string'||!b.fullName.trim()||b.fullName.length>150||!Number.isSafeInteger(b.age)||b.age<1||b.age>120||typeof b.sessionId!=='string'||!b.sessionId.trim()||!Number.isSafeInteger(b.distanceM)||b.distanceM<1||b.distanceM>100||!Number.isSafeInteger(b.amountCents)||b.amountCents<0||b.amountCents>10000000||typeof b.method!=='string'||!b.method.trim()||b.method.length>80)return json({error:'Datos de clase de prueba inválidos'},400)
      const date=limaDate(now),time=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Lima',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now),id=crypto.randomUUID()
      try{const r=await env.DB.prepare(`INSERT INTO trial_classes(id,full_name,age,session_id,distance_m,amount_cents,method,paid_on,lead_id) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM class_sessions s WHERE s.id=? AND (s.session_date>? OR (s.session_date=? AND s.starts_at>?)))`).bind(id,b.fullName.trim(),b.age,b.sessionId,b.distanceM,b.amountCents,b.method.trim(),date,b.leadId||null,b.sessionId,date,date,time).run();return r.meta.changes===1?json({id},201):json({error:'Turno no disponible'},409)}catch(e){if(/trial_lead_invalid|UNIQUE constraint failed: trial_classes.lead_id/.test(String(e)))return json({error:'El interesado ya fue procesado o sus datos cambiaron.'},409);if(/trial_limit_reached/.test(String(e)))return json({error:'El turno alcanzó el límite de clases de prueba.'},409);if(/resources_not_configured|session_full|distance_full|shared_bows_full|physical_full/.test(String(e)))return json({error:'No hay capacidad o recursos disponibles para este turno.'},409);throw e}
    }
    if(path==='/api/admin/finance' && request.method==='GET') {
      const month=url.searchParams.get('month'),pageText=url.searchParams.get('page')||'1';if(!validMonth(month)||!/^[1-9]\d{0,5}$/.test(pageText))return json({error:'Mes o página inválidos'},400)
      return json(await readFinance(env.DB,month,Number(pageText)))
    }
    if(path==='/api/admin/finance/confirm-payment' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='method,paymentId'||typeof b.paymentId!=='string'||!b.paymentId.trim()||b.paymentId.length>128||!['Plin','Yape','Efectivo','Transferencia','Tarjeta'].includes(b.method))return json({error:'Indica el pago y el medio de pago.'},400)
      const r=await env.DB.prepare("UPDATE payments SET state='confirmed',method=?,paid_on=? WHERE id=? AND state='pending'").bind(b.method,limaDate(now),b.paymentId).run()
      return r.meta.changes===1?json({ok:true}):json({error:'El pago ya fue procesado o no existe.'},409)
    }
    if(path==='/api/admin/finance/receipt' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='paymentId,receiptNumber,receiptType'||typeof b.paymentId!=='string'||!b.paymentId.trim()||b.paymentId.length>128||!['boleta','factura'].includes(b.receiptType)||typeof b.receiptNumber!=='string'||!b.receiptNumber.trim()||b.receiptNumber.trim().length>80)return json({error:'Indica el tipo y el número de comprobante.'},400)
      return await saveReceipt(env.DB,{paymentId:b.paymentId,receiptType:b.receiptType,receiptNumber:b.receiptNumber.trim()})?json({ok:true}):json({error:'Pago no disponible'},404)
    }
    if(path==='/api/admin/location-resources' && request.method==='GET')return json({locations:await readLocationResources(env.DB)})
    if(path==='/api/admin/weekly-schedules' && request.method==='GET')return json({schedules:await readWeeklySchedules(env.DB)})
    if(path==='/api/admin/weekly-schedules' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      const timeOk=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t)
      if(Object.keys(b).sort().join(',')!=='capacity,endsAt,locationId,startsAt,weekday'||typeof b.locationId!=='string'||!b.locationId.trim()||b.locationId.length>128||!Number.isSafeInteger(b.weekday)||b.weekday<0||b.weekday>6||!timeOk(b.startsAt)||!timeOk(b.endsAt)||b.endsAt<=b.startsAt||!Number.isSafeInteger(b.capacity)||b.capacity<1||b.capacity>500)return json({error:'Revisa el horario y la capacidad.'},400)
      try{const id=crypto.randomUUID(),r=await env.DB.prepare('INSERT INTO weekly_schedules(id,location_id,weekday,starts_at,ends_at,capacity) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM locations WHERE id=?)').bind(id,b.locationId,b.weekday,b.startsAt,b.endsAt,b.capacity,b.locationId).run();if(!r.meta.changes)return json({error:'La sede no existe.'},404);await materializeWeeklySessions(env.DB,now);return json({id},201)}catch(e){if(/UNIQUE constraint/.test(String(e)))return json({error:'Ese horario ya existe.'},409);throw e}
    }
    if(path==='/api/admin/weekly-schedules/status' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='active,id'||typeof b.id!=='string'||!b.id.trim()||b.id.length>128||typeof b.active!=='boolean')return json({error:'Datos inválidos'},400)
      const r=await env.DB.prepare('UPDATE weekly_schedules SET active=? WHERE id=?').bind(b.active?1:0,b.id).run();if(!r.meta.changes)return json({error:'Horario no encontrado.'},404);if(b.active)await materializeWeeklySessions(env.DB,now);return json({ok:true})
    }
    if(path==='/api/admin/location-resources' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(!['locationId,physicalLimit,sharedBows','locationId,physicalLimit,sharedBows,trialLimit'].includes(Object.keys(b).sort().join(','))||(b.trialLimit!==undefined&&b.trialLimit!==null&&(!Number.isSafeInteger(b.trialLimit)||b.trialLimit<0||b.trialLimit>500))||typeof b.locationId!=='string'||!b.locationId.trim()||b.locationId.length>128||!Number.isSafeInteger(b.sharedBows)||b.sharedBows<0||b.sharedBows>500||(b.physicalLimit!==null&&(!Number.isSafeInteger(b.physicalLimit)||b.physicalLimit<0||b.physicalLimit>500)))return json({error:'Revisa los límites de la sede.'},400)
      return await setLocationResources(env.DB,b,now)?json({ok:true}):json({error:'La sede no existe o el límite es menor que las reservas existentes.'},409)
    }
    if(path==='/api/admin/location-distance' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='distanceM,locationId,targetCount'||typeof b.locationId!=='string'||!b.locationId.trim()||b.locationId.length>128||!Number.isSafeInteger(b.distanceM)||b.distanceM<1||b.distanceM>100||!Number.isSafeInteger(b.targetCount)||b.targetCount<0||b.targetCount>125)return json({error:'Revisa la distancia y la cantidad de pacas.'},400)
      return await setDistanceCapacity(env.DB,b,now)?json({ok:true}):json({error:'La sede no existe o las pacas son insuficientes para las reservas existentes.'},409)
    }
    if(path==='/api/admin/location-weekday-bows' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='locationId,sharedBows,weekday'||typeof b.locationId!=='string'||!b.locationId.trim()||b.locationId.length>128||!Number.isSafeInteger(b.weekday)||b.weekday<0||b.weekday>6||!Number.isSafeInteger(b.sharedBows)||b.sharedBows<0||b.sharedBows>500)return json({error:'Revisa el día y la cantidad de arcos.'},400)
      return await setWeekdayBows(env.DB,b,now)?json({ok:true}):json({error:'La sede no existe o hay reservas que usan esos arcos.'},409)
    }
    if(path==='/api/admin/locations' && request.method==='GET') {
      const result=await env.DB.prepare('SELECT id,name FROM locations ORDER BY name,id').all()
      return json({locations:result.results})
    }
    if(path==='/api/admin/agenda' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      const timeOk=t=>typeof t==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t)
      if(Object.keys(b).sort().join(',')!=='capacity,date,endsAt,locationId,startsAt'||typeof b.locationId!=='string'||!b.locationId.trim()||!validateWindow(b.date,b.date)||b.date<limaDate(now)||!timeOk(b.startsAt)||!timeOk(b.endsAt)||b.endsAt<=b.startsAt||!Number.isSafeInteger(b.capacity)||b.capacity<1||b.capacity>500)return json({error:'Datos de sesión inválidos'},400)
      const id=crypto.randomUUID(),r=await env.DB.prepare(`INSERT INTO class_sessions(id,location_id,session_date,starts_at,ends_at,capacity) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM locations WHERE id=?) AND NOT EXISTS(SELECT 1 FROM class_sessions WHERE location_id=? AND session_date=? AND starts_at=? AND ends_at=? AND status='open')`).bind(id,b.locationId,b.date,b.startsAt,b.endsAt,b.capacity,b.locationId,b.locationId,b.date,b.startsAt,b.endsAt).run()
      return r.meta.changes===1?json({id},201):json({error:'La sede no existe o la sesión ya está creada.'},409)
    }
    if(path==='/api/admin/dashboard' && request.method==='GET') {const id=url.searchParams.get('locationId')||'';if(id.length>128)return json({error:'Sede inválida'},400);return json(await readDashboard(env.DB,id,now))}
    if(path==='/api/admin/agenda' && request.method==='GET') {
      const from=url.searchParams.get('from'),to=url.searchParams.get('to');if(!validateWindow(from,to))return json({error:'Rango inválido'},400)
      return json({sessions:await listAgenda(env.DB,from,to)})
    }
    if(path==='/api/admin/session' && request.method==='GET') {
      const id=url.searchParams.get('id');if(!id||id.length>128)return json({error:'Sesión inválida'},400)
      const detail=await readSessionDetail(env.DB,id);return detail?json(detail):json({error:'Sesión no encontrada'},404)
    }
    if(path==='/api/admin/student-equipment-use' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='bowUse,studentId'||typeof b.studentId!=='string'||!b.studentId.trim()||b.studentId.length>128||!['own','assigned','shared'].includes(b.bowUse))return json({error:'Selecciona un tipo de arco válido.'},400)
      const r=await env.DB.prepare('UPDATE students SET bow_use=? WHERE id=?').bind(b.bowUse,b.studentId).run()
      return r.meta.changes===1?json({ok:true}):json({error:'Alumno no encontrado.'},404)
    }
    if(path==='/api/admin/student-personal' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      const required=['birthDate','dni','email','fullName','phone','studentId'],optional=['admissionDate','medicalNotes'];if(required.some(k=>!Object.hasOwn(b,k))||Object.keys(b).some(k=>!required.includes(k)&&!optional.includes(k))||Object.values(b).some(v=>typeof v!=='string'))return json({error:'Datos personales inválidos'},400)
      for(const key of Object.keys(b))b[key]=b[key].trim()
      if(!b.studentId||b.studentId.length>128||!b.fullName||b.fullName.length>150)return json({error:'Indica el nombre del alumno.'},400)
      if(b.dni&&!/^\d{8}$/.test(b.dni))return json({error:'El DNI debe contener 8 dígitos.'},400)
      if(b.phone.length>30||b.email.length>150||(b.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)))return json({error:'Revisa el teléfono y el correo.'},400)
      if(b.birthDate&&(!validateWindow(b.birthDate,b.birthDate)||b.birthDate>limaDate(now)))return json({error:'Indica una fecha de nacimiento válida.'},400)
      if(b.admissionDate&&(!validateWindow(b.admissionDate,b.admissionDate)||b.admissionDate>limaDate(now)))return json({error:'Indica una fecha de ingreso válida.'},400)
      if((b.medicalNotes||'').length>2000)return json({error:'Las notas médicas son demasiado largas.'},400)
      try{const r=await env.DB.prepare('UPDATE students SET full_name=?,dni=?,phone=?,email=?,birth_date=?,admission_date=CASE WHEN ? THEN ? ELSE admission_date END,medical_notes=CASE WHEN ? THEN ? ELSE medical_notes END WHERE id=?').bind(b.fullName,b.dni||null,b.phone||null,b.email||null,b.birthDate||null,Object.hasOwn(b,'admissionDate')?1:0,b.admissionDate||null,Object.hasOwn(b,'medicalNotes')?1:0,b.medicalNotes||null,b.studentId).run();return r.meta.changes===1?json({ok:true}):json({error:'Alumno no encontrado'},404)}catch(e){if(/UNIQUE constraint failed: students.dni/.test(String(e)))return json({error:'Ya existe un alumno con ese DNI.'},409);throw e}
    }
    if(path==='/api/admin/student-access/reset' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).join(',')!=='studentId'||typeof b.studentId!=='string'||!b.studentId.trim()||b.studentId.length>128)return json({error:'Alumno inválido'},400)
      try{return json({accessCode:await resetStudentAccess(env.DB,b.studentId,env.AUTH_SECRET,now)})}catch(e){if(['No hay un acceso activo','El acceso cambió; actualiza la ficha'].includes(e.message))return json({error:e.message},409);throw e}
    }
    if(path==='/api/admin/student-access' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).join(',')!=='studentId'||typeof b.studentId!=='string'||!b.studentId.trim()||b.studentId.length>128)return json({error:'Alumno inválido'},400)
      try{return json({accessCode:await provisionStudentAccess(env.DB,b.studentId,env.AUTH_SECRET)},201)}catch(e){if(e.message==='El alumno ya tiene una cuenta')return json({error:e.message},409);if(e.message==='Alumno no encontrado')return json({error:e.message},404);throw e}
    }
    if(path==='/api/admin/student-profile' && request.method==='GET') {
      const id=url.searchParams.get('id');if(!id||id.length>128)return json({error:'Alumno inválido'},400)
      const profile=await getAdminStudentProfile(env.DB,id);if(!profile)return json({error:'Alumno no encontrado'},404)
      const access=await env.DB.prepare("SELECT active FROM access_accounts WHERE role='student' AND student_id=?").bind(id).first();return json({profile,account:await getClassAccount(env.DB,id,now),access:access?{exists:true,active:!!access.active}:{exists:false,active:false}})
    }
    if(path==='/api/admin/student-profile' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      const fields=['studentId','gender','division','category','level','dominantHand','distanceM','bowType','bowPoundage','brace','drawLength','guardianName','guardianPhone','guardianEmail','guardianDni']
      if(!Object.hasOwn(b,'studentId')||Object.keys(b).length<2||Object.keys(b).some(k=>!fields.includes(k)||typeof b[k]!=='string'||b[k].length>150))return json({error:'Datos de ficha inválidos'},400)
      for(const key of Object.keys(b))b[key]=b[key].trim()
      if(!b.studentId||b.studentId.length>128||Object.hasOwn(b,'dominantHand')&&!['','left','right','ambidextrous'].includes(b.dominantHand))return json({error:'Datos deportivos inválidos'},400)
      if((b.guardianDni&&!/^\d{8}$/.test(b.guardianDni))||(b.guardianEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.guardianEmail))||(b.guardianPhone||'').length>30)return json({error:'Revisa los datos de contacto.'},400)
      for(const [key,max] of [['distanceM',100],['bowPoundage',200],['brace',100],['drawLength',100]])if(b[key]&&(!/^\d+(?:\.\d{1,2})?$/.test(b[key])||Number(b[key])<1||Number(b[key])>max))return json({error:'Revisa las medidas deportivas.'},400)
      return await saveAdminStudentDetails(env.DB,b)?json({ok:true}):json({error:'Alumno no encontrado'},404)
    }
    if(path==='/api/admin/student-access/block' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='blocked,studentId'||typeof b.studentId!=='string'||!b.studentId.trim()||b.studentId.length>128||typeof b.blocked!=='boolean')return json({error:'Solicitud inválida'},400)
      return await setStudentAccessBlocked(env.DB,b.studentId,b.blocked,principal.id,now)?json({ok:true}):json({error:'Alumno no encontrado'},404)
    }
    if(path==='/api/admin/memberships' && request.method==='GET') {
      const id=url.searchParams.get('studentId'),page=url.searchParams.get('page')||'1';if(!id||id.length>128||!/^[1-9]\d{0,5}$/.test(page))return json({error:'Solicitud inválida'},400)
      const history=await membershipHistory(env.DB,id,Number(page),now);return history?json(history):json({error:'Alumno no encontrado'},404)
    }
    if(path==='/api/admin/memberships' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='method,operationId,planId,studentId'||Object.values(b).some(v=>typeof v!=='string')||!b.studentId.trim()||b.studentId.length>128||!b.planId.trim()||b.planId.length>128||!b.method.trim()||b.method.length>80||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(b.operationId))return json({error:'Indica alumno, plan y medio de pago válidos.'},400)
      try{return await purchaseForStudent(env.DB,{...b,method:b.method.trim()},now)?json({ok:true},201):json({error:'Plan o alumno no disponible.'},409)}catch(e){if(/UNIQUE constraint|renewal_plan_changed|invalid_membership_purchase|renewal_missing_account/.test(String(e)))return json({error:'La operación ya existe o requiere revisar la solicitud pendiente.'},409);throw e}
    }
    if(path==='/api/admin/plans/manage' && request.method==='GET') {
      const r=await env.DB.prepare('SELECT id,name,classes,duration_days,price_cents,active,revision FROM plans ORDER BY active DESC,name,id LIMIT 500').all()
      return json({plans:r.results.map(p=>({id:p.id,name:p.name,classes:p.classes,durationDays:p.duration_days,priceCents:p.price_cents,active:!!p.active,revision:p.revision}))})
    }
    if(path==='/api/admin/plans/manage' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='active,classes,durationDays,id,name,priceCents,revision'||typeof b.id!=='string'||b.id.length>128||typeof b.name!=='string'||!b.name.trim()||b.name.trim().length>120||!Number.isSafeInteger(b.classes)||b.classes<1||b.classes>1000||!Number.isSafeInteger(b.durationDays)||b.durationDays<1||b.durationDays>3650||!Number.isSafeInteger(b.priceCents)||b.priceCents<0||b.priceCents>10000000||typeof b.active!=='boolean'||!Number.isSafeInteger(b.revision)||b.revision<0)return json({error:'Revisa los datos del plan.'},400)
      if(!b.id){const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO plans(id,name,classes,duration_days,price_cents,active) VALUES (?,?,?,?,?,?)').bind(id,b.name.trim(),b.classes,b.durationDays,b.priceCents,b.active?1:0).run();return json({id},201)}
      const r=await env.DB.prepare('UPDATE plans SET name=?,classes=?,duration_days=?,price_cents=?,active=?,revision=revision+1 WHERE id=? AND revision=?').bind(b.name.trim(),b.classes,b.durationDays,b.priceCents,b.active?1:0,b.id,b.revision).run()
      return r.meta.changes===1?json({id:b.id}):json({error:'El plan cambió o ya no existe. Actualiza la lista.'},409)
    }
    if(path==='/api/admin/plans' && request.method==='GET') {
      const r=await env.DB.prepare('SELECT id,name,classes,duration_days,price_cents FROM plans WHERE active=1 ORDER BY price_cents,id').all()
      return json({plans:r.results.map(p=>({id:p.id,name:p.name,classes:p.classes,durationDays:p.duration_days,priceCents:p.price_cents}))})
    }
    if(path==='/api/admin/students' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      const required=['birthDate','bowUse','dni','email','fullName','locationId','phone'],sport=['gender','division','category','level','dominantHand','distanceM','bowType','bowPoundage','brace','drawLength','guardianName','guardianPhone','guardianEmail','guardianDni'],optional=['admissionDate','medicalNotes','trialId'];if(required.some(k=>!Object.hasOwn(b,k))||Object.keys(b).some(k=>!required.includes(k)&&!sport.includes(k)&&!optional.includes(k))||Object.entries(b).some(([k,v])=>typeof v!=='string'||v.length>(k==='medicalNotes'?2000:150)))return json({error:'Datos del alumno inválidos'},400)
      for(const key of sport)b[key]=(b[key]||'').trim()
      b.trialId=(b.trialId||'').trim();if(b.trialId.length>128)return json({error:'Clase de prueba inválida.'},400);b.admissionDate=(b.admissionDate||'').trim();b.medicalNotes=(b.medicalNotes||'').trim();if(b.admissionDate&&(!validateWindow(b.admissionDate,b.admissionDate)||b.admissionDate>limaDate(now)))return json({error:'Indica una fecha de ingreso válida.'},400)
      if(!['','left','right','ambidextrous'].includes(b.dominantHand))return json({error:'Selecciona una mano dominante válida.'},400)
      if((b.guardianDni&&!/^\d{8}$/.test(b.guardianDni))||(b.guardianEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.guardianEmail))||b.guardianPhone.length>30)return json({error:'Revisa los datos de contacto responsable.'},400)
      for(const [key,max] of [['distanceM',100],['bowPoundage',200],['brace',100],['drawLength',100]])if(b[key]&&(!/^\d+(?:\.\d{1,2})?$/.test(b[key])||Number(b[key])<1||Number(b[key])>max))return json({error:'Revisa las medidas deportivas.'},400)
      const fullName=b.fullName.trim(),dni=b.dni.trim(),phone=b.phone.trim(),email=b.email.trim(),birthDate=b.birthDate.trim(),locationId=b.locationId.trim()
      if(!fullName||fullName.length>150)return json({error:'Indica el nombre del alumno.'},400)
      if(dni&&!/^\d{8}$/.test(dni))return json({error:'El DNI debe contener 8 dígitos.'},400)
      if(phone.length>30||email.length>150||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))return json({error:'Revisa el teléfono y el correo.'},400)
      if(birthDate&&(!validateWindow(birthDate,birthDate)||birthDate>limaDate(now)))return json({error:'Indica una fecha de nacimiento válida.'},400)
      if(!locationId||locationId.length>128||!['own','assigned','shared'].includes(b.bowUse))return json({error:'Indica la sede y el tipo de arco.'},400)
      const id=crypto.randomUUID()
      try {const operations=[
        env.DB.prepare('INSERT INTO students(id,full_name,dni,phone,email,birth_date,home_location_id,bow_use,admission_date,medical_notes) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(id,fullName,dni||null,phone||null,email||null,birthDate||null,locationId,b.bowUse,b.admissionDate||limaDate(now),b.medicalNotes||null),
        env.DB.prepare('INSERT INTO class_accounts(student_id,balance) VALUES (?,0)').bind(id),
        env.DB.prepare('INSERT INTO student_allowed_locations(student_id,location_id) VALUES (?,?)').bind(id,locationId),
        env.DB.prepare('INSERT INTO student_profile_details(student_id,gender,division,category,level,dominant_hand,distance_m,bow_type,bow_poundage,brace,draw_length,guardian_name,guardian_phone,guardian_email,guardian_dni) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(id,...sport.map(key=>b[key]||null))
      ];if(b.trialId)operations.push(env.DB.prepare('INSERT INTO trial_conversions(trial_id,student_id,converted_on) VALUES (?,?,?)').bind(b.trialId,id,limaDate(now)));await env.DB.batch(operations);return json({student:{id,fullName}},201)}catch(e){if(/trial_not_attended|UNIQUE constraint failed: trial_conversions.trial_id/.test(String(e)))return json({error:'La clase no está realizada o ya fue vinculada a un alumno.'},409);if(/UNIQUE constraint failed: students.dni/.test(String(e)))return json({error:'Ya existe un alumno con ese DNI.'},409);if(/FOREIGN KEY constraint/.test(String(e)))return json({error:'La sede indicada no existe.'},400);throw e}
    }
    if(path==='/api/admin/notifications' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='body,studentId,title'||Object.values(b).some(v=>typeof v!=='string')||!b.title.trim()||b.title.trim().length>120||!b.body.trim()||b.body.trim().length>2000||b.studentId.length>128)return json({error:'Indica un título y un mensaje válidos.'},400)
      const id=crypto.randomUUID(),studentId=b.studentId.trim(),r=await env.DB.prepare(`INSERT INTO notifications(id,title,body,created_at,target_student_id) SELECT ?,?,?,?,? WHERE ?='' OR EXISTS(SELECT 1 FROM students WHERE id=?)`).bind(id,b.title.trim(),b.body.trim(),now.getTime(),studentId||null,studentId,studentId).run()
      return r.meta.changes===1?json({id},201):json({error:'Alumno no encontrado'},404)
    }
    if(path==='/api/admin/student-locations' && request.method==='GET') {
      const id=url.searchParams.get('studentId');if(!id||id.length>128)return json({error:'Alumno inválido'},400)
      if(!await getClassAccount(env.DB,id,now))return json({error:'Alumno no encontrado'},404)
      const r=await env.DB.prepare(`SELECT l.id,l.name,EXISTS(SELECT 1 FROM student_allowed_locations a WHERE a.student_id=? AND a.location_id=l.id) AS allowed FROM locations l ORDER BY l.name,l.id`).bind(id).all()
      return json({locations:r.results.map(l=>({id:l.id,name:l.name,allowed:!!l.allowed}))})
    }
    if(path==='/api/admin/student-locations' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='allowed,locationId,studentId'||typeof b.studentId!=='string'||!b.studentId.trim()||b.studentId.length>128||typeof b.locationId!=='string'||!b.locationId.trim()||b.locationId.length>128||typeof b.allowed!=='boolean')return json({error:'Solicitud inválida'},400)
      if(b.allowed){await env.DB.prepare(`INSERT OR IGNORE INTO student_allowed_locations(student_id,location_id) SELECT s.id,l.id FROM students s JOIN locations l ON l.id=? WHERE s.id=?`).bind(b.locationId,b.studentId).run();const existing=await env.DB.prepare('SELECT 1 AS ok FROM student_allowed_locations WHERE student_id=? AND location_id=?').bind(b.studentId,b.locationId).first();return existing?json({ok:true}):json({error:'Alumno o sede no encontrados.'},404)}
      const r=await env.DB.prepare(`DELETE FROM student_allowed_locations WHERE student_id=? AND location_id=? AND NOT EXISTS(SELECT 1 FROM students s WHERE s.id=? AND s.home_location_id=?) AND NOT EXISTS(SELECT 1 FROM bookings b JOIN class_sessions s ON s.id=b.session_id WHERE b.student_id=? AND s.location_id=? AND b.status='reserved' AND s.session_date>=?)`).bind(b.studentId,b.locationId,b.studentId,b.locationId,b.studentId,b.locationId,limaDate(now)).run()
      return r.meta.changes===1?json({ok:true}):json({error:'No se puede retirar la sede habitual o una sede con reservas pendientes.'},409)
    }
    if(path==='/api/admin/bookings' && request.method==='GET') {
      const q=(url.searchParams.get('q')||'').trim(),date=url.searchParams.get('date')||'',site=url.searchParams.get('site')||'',status=url.searchParams.get('status')||'',pageText=url.searchParams.get('page')||'1',limit=30
      if(q.length>120||site.length>128||!['','reserved','attended','cancelled'].includes(status)||date&&!validateWindow(date,date)||!/^[1-9]\d{0,5}$/.test(pageText))return json({error:'Filtros inválidos'},400)
      const base=` FROM bookings b JOIN students s ON s.id=b.student_id JOIN class_sessions cs ON cs.id=b.session_id JOIN locations l ON l.id=cs.location_id WHERE instr(lower(s.full_name),lower(?))>0 AND (?='' OR cs.session_date=?) AND (?='' OR l.id=?) AND (?='' OR b.status=?)`
      const args=[q,date,date,site,site,status,status],count=await env.DB.prepare(`SELECT count(*) AS n ${base}`).bind(...args).first(),pages=Math.max(1,Math.ceil(count.n/limit)),page=Math.min(Number(pageText),pages)
      const rows=await env.DB.prepare(`SELECT b.id,b.student_id,b.status,b.distance_m,s.full_name,cs.session_date,cs.starts_at,cs.ends_at,l.name AS location ${base} ORDER BY cs.session_date DESC,cs.starts_at DESC,b.id LIMIT ? OFFSET ?`).bind(...args,limit,(page-1)*limit).all()
      return json({bookings:rows.results.map(x=>({id:x.id,studentId:x.student_id,fullName:x.full_name,status:x.status,distanceM:x.distance_m,date:x.session_date,startsAt:x.starts_at,endsAt:x.ends_at,location:x.location})),page,pages,total:count.n})
    }
    if(path==='/api/admin/student-bookings' && request.method==='GET') {
      const id=url.searchParams.get('studentId');if(!id||id.length>128)return json({error:'Alumno inválido'},400)
      const account=await getClassAccount(env.DB,id,now);if(!account)return json({error:'Alumno no encontrado'},404)
      const [bookings,history]=await Promise.all([readBookings(env.DB,id,now),env.DB.prepare(`SELECT b.source_id,b.source_json,s.source_json AS session_json,l.source_json AS location_json FROM legacy_records b LEFT JOIN legacy_records s ON s.source_table='sessions' AND s.source_id=json_extract(b.source_json,'$.session_id') LEFT JOIN legacy_records l ON l.source_table='academy_locations' AND l.source_id=json_extract(s.source_json,'$.location_id') WHERE b.source_table='bookings' AND b.student_id=? AND (json_extract(b.source_json,'$.status')<>'reserved' OR datetime(json_extract(s.source_json,'$.start_at'))<datetime(?)) ORDER BY json_extract(s.source_json,'$.start_at') DESC,b.source_id DESC LIMIT 100`).bind(id,now.toISOString()).all()])
      return json({account,bookings,historicalBookings:history.results.map(row=>{const b=JSON.parse(row.source_json),s=row.session_json?JSON.parse(row.session_json):null,l=row.location_json?JSON.parse(row.location_json):null;const date=s?.start_at?new Date(s.start_at):null;return {id:row.source_id,date:date&&Number.isFinite(date.getTime())?limaDate(date):null,status:b.status??null,distanceM:b.distance_m??null,location:l?.name??null}})})
    }
    if(path==='/api/admin/student-sessions' && request.method==='GET') {
      const id=url.searchParams.get('studentId'),from=url.searchParams.get('from'),to=url.searchParams.get('to');if(!id||id.length>128||!validateWindow(from,to))return json({error:'Solicitud inválida'},400)
      const account=await getClassAccount(env.DB,id,now);return account?json({account,sessions:await readSessions(env.DB,id,from,to,now)}):json({error:'Alumno no encontrado'},404)
    }
    if(path==='/api/admin/student-booking' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='distanceM,sessionId,studentId'||typeof b.studentId!=='string'||!b.studentId.trim()||b.studentId.length>128||typeof b.sessionId!=='string'||!b.sessionId.trim()||b.sessionId.length>128||!Number.isSafeInteger(b.distanceM)||b.distanceM<1||b.distanceM>100)return json({error:'Datos de reserva inválidos'},400)
      try{return json({account:await reserveForStudent(env.DB,{id:crypto.randomUUID(),studentId:b.studentId,sessionId:b.sessionId,distanceM:b.distanceM},now)},201)}catch(e){if(/Turno no disponible|session_or_membership_invalid|insufficient_unreserved_classes|session_full|distance_full|distance_not_configured|shared_bows_full|shared_bows_not_configured|resources_not_configured|physical_full|equipment_mismatch|location_not_allowed|UNIQUE constraint/.test(String(e)))return json({error:'La reserva no está disponible. Revisa saldo, sede y capacidad.'},409);throw e}
    }
    if(path==='/api/admin/student-booking/cancel' && request.method==='POST') {
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(Object.keys(b).sort().join(',')!=='bookingId,studentId'||typeof b.studentId!=='string'||!b.studentId.trim()||typeof b.bookingId!=='string'||!b.bookingId.trim())return json({error:'Solicitud inválida'},400)
      try{return json({account:await cancelStudentBooking(env.DB,b,now)})}catch(e){if(/Reserva no disponible|invalid_booking_transition/.test(String(e)))return json({error:'La reserva no está disponible.'},409);throw e}
    }
    if(path==='/api/admin/student-payments' && request.method==='GET') {
      const id=url.searchParams.get('studentId');if(!id||id.length>128)return json({error:'Alumno inválido'},400)
      const student=await env.DB.prepare('SELECT id FROM students WHERE id=?').bind(id).first();if(!student)return json({error:'Alumno no encontrado'},404)
      const [rows,renewals]=await Promise.all([env.DB.prepare(`SELECT p.id,p.amount_cents,p.method,p.state,p.paid_on,p.receipt_type,p.receipt_number,COALESCE(r.plan_name,'Ingreso') AS description FROM payments p LEFT JOIN renewal_requests r ON r.id=p.id WHERE p.student_id=? ORDER BY p.paid_on DESC,p.id DESC LIMIT 100`).bind(id).all(),listRenewals(env.DB,id)])
      return json({payments:rows.results.map(x=>({id:x.id,amountCents:x.amount_cents,method:x.method,state:x.state,paidOn:x.paid_on,receiptType:x.receipt_type,receiptNumber:x.receipt_number,description:x.description})),renewals:renewals.filter(x=>x.status==='pending')})
    }
    if(path==='/api/admin/student-directory' && request.method==='GET') {
      const date=limaDate(now),q=(url.searchParams.get('q')||'').trim(),filter=url.searchParams.get('status')||'todas',rawPage=url.searchParams.get('page')||'1',site=url.searchParams.get('site')||'',category=url.searchParams.get('category')||'',bow=url.searchParams.get('bow')||'',limit=30
      if(q.length>120||[site,category,bow].some(x=>x.length>150)||!['todas','activa','por vencer','vencida','sin membresía'].includes(filter)||!/^\d{1,6}$/.test(rawPage)||Number(rawPage)<1)return json({error:'Búsqueda inválida.'},400)
      const dates=new Date(`${date}T12:00:00Z`);dates.setUTCDate(dates.getUTCDate()+7);const soon=dates.toISOString().slice(0,10)
      const expiry=`COALESCE(a.expires_on,(SELECT MAX(h.end_date) FROM legacy_memberships h WHERE h.student_id=s.id AND h.end_date<'${date}' AND h.source_status IN ('active','expired','historical')))`
      const base=` FROM students s LEFT JOIN locations l ON l.id=s.home_location_id LEFT JOIN class_accounts a ON a.student_id=s.id LEFT JOIN student_profile_details d ON d.student_id=s.id WHERE (instr(lower(s.full_name),lower(?))>0 OR instr(coalesce(s.dni,''),?)>0 OR instr(lower(coalesce(l.name,'')),lower(?))>0) AND (?='' OR s.home_location_id=?) AND (?='' OR d.category=?) AND (?='' OR d.bow_type=?)`
      const searchArgs=[q,q,q,site,site,category,category,bow,bow]
      const count=await env.DB.prepare(`SELECT count(*) AS total,sum(CASE WHEN ${expiry}>? THEN 1 ELSE 0 END) AS active,sum(CASE WHEN ${expiry}>=? AND ${expiry}<=? THEN 1 ELSE 0 END) AS expiring,sum(CASE WHEN ${expiry}<? THEN 1 ELSE 0 END) AS expired,sum(CASE WHEN ${expiry} IS NULL THEN 1 ELSE 0 END) AS none ${base}`).bind(soon,date,soon,date,...searchArgs).first()
      const conditions={todas:'1=1',activa:`${expiry}>?`,'por vencer':`${expiry}>=? AND ${expiry}<=?`,vencida:`${expiry}<?`,'sin membresía':`${expiry} IS NULL`},params={todas:[],activa:[soon],'por vencer':[date,soon],vencida:[date],'sin membresía':[]},totals={todas:count.total,activa:count.active,'por vencer':count.expiring,vencida:count.expired,'sin membresía':count.none},total=totals[filter]||0,pages=Math.max(1,Math.ceil(total/limit)),page=Math.min(Number(rawPage),pages)
      const [result,categories,bows]=await Promise.all([env.DB.prepare(`SELECT s.id,s.full_name,s.dni,s.birth_date,s.bow_use,l.name AS location,a.balance,a.expires_on AS account_expiry,${expiry} AS expires_on,d.bow_type,d.distance_m,(SELECT count(*) FROM bookings b JOIN class_sessions cs ON cs.id=b.session_id WHERE b.student_id=s.id AND cs.session_date>=? AND b.status='reserved') AS committed ${base} AND (${conditions[filter]}) ORDER BY s.full_name,s.id LIMIT ? OFFSET ?`).bind(date,...searchArgs,...params[filter],limit,(page-1)*limit).all(),env.DB.prepare("SELECT DISTINCT category AS value FROM student_profile_details WHERE length(trim(category))>0 ORDER BY category").all(),env.DB.prepare("SELECT DISTINCT bow_type AS value FROM student_profile_details WHERE length(trim(bow_type))>0 ORDER BY bow_type").all()])
      return json({students:result.results.map(x=>({id:x.id,fullName:x.full_name,dni:x.dni,birthDate:x.birth_date,bowUse:x.bow_use,location:x.location,bowType:x.bow_type,distanceM:x.distance_m,expiresOn:x.expires_on,available:x.account_expiry&&x.account_expiry>=date?Math.max(0,(x.balance||0)-x.committed):0})),categories:categories.results.map(x=>x.value),bows:bows.results.map(x=>x.value),counts:{todas:count.total,activa:count.active||0,'por vencer':count.expiring||0,vencida:count.expired||0,'sin membresía':count.none||0},page,pages,total})
    }
    if(path==='/api/admin/students' && request.method==='GET') {
      const q=(url.searchParams.get('q')||'').trim();if(q.length>120)return json({error:'Búsqueda inválida.'},400)
      const result=await env.DB.prepare(`SELECT id,full_name FROM students WHERE instr(lower(full_name),lower(?))>0 OR instr(coalesce(dni,''),?)>0 ORDER BY full_name,id LIMIT 31`).bind(q,q).all()
      return json({students:result.results.slice(0,30).map(row=>({id:row.id,fullName:row.full_name})),more:result.results.length>30})
    }
    if(path==='/api/admin/attendance' && request.method==='POST') {
      let body; try {body=await bodyJson(request)} catch {return json({error:'Solicitud inválida'},400)}
      if(Object.keys(body).join(',')!=='bookingId'||typeof body.bookingId!=='string'||!body.bookingId.trim())return json({error:'Solicitud inválida'},400)
      try {await markPresent(env.DB,body.bookingId,now);return json({ok:true})}
      catch(e){if(/La reserva no está disponible|insufficient_balance|invalid_booking_transition/.test(String(e)))return json({error:'La asistencia no está disponible.'},409);throw e}
    }
    return json({error:'No encontrado'},404)
  } catch {return json({error:'Servicio no disponible'},503)}
}
