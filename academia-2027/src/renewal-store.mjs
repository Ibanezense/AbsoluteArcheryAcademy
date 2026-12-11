import {limaDate} from './d1-operations.mjs'
export async function requestRenewal(db,studentId,planId,now){
 const id=crypto.randomUUID(),date=limaDate(now)
 const r=await db.prepare(`INSERT INTO renewal_requests(id,student_id,plan_id,plan_name,classes,duration_days,price_cents,requested_on)
 SELECT ?,?,p.id,p.name,p.classes,p.duration_days,p.price_cents,? FROM plans p WHERE p.id=? AND p.active=1 AND EXISTS(SELECT 1 FROM class_accounts WHERE student_id=?)`).bind(id,studentId,date,planId,studentId).run()
 return r.meta.changes===1?{id,status:'pending'}:null
}
export async function decideRenewal(db,{requestId,decision,method},now){
 const result=await db.prepare("UPDATE renewal_requests SET status=?,processed_on=?,payment_method=? WHERE id=? AND status='pending'").bind(decision==='approve'?'approved':'rejected',limaDate(now),decision==='approve'?method:null,requestId).run()
 return result.meta.changes===1
}
export async function listRenewals(db,studentId=null){
 const query=studentId?'WHERE r.student_id=?':'WHERE r.status=\'pending\''
 const statement=db.prepare(`SELECT r.id,r.student_id,r.plan_name,r.classes,r.duration_days,r.price_cents,r.requested_on,r.status,s.full_name FROM renewal_requests r JOIN students s ON s.id=r.student_id ${query} ORDER BY r.requested_on DESC,r.id DESC LIMIT 100`)
 const result=await (studentId?statement.bind(studentId):statement).all()
 return result.results.map(r=>({id:r.id,studentId:r.student_id,studentName:r.full_name,planName:r.plan_name,classes:r.classes,durationDays:r.duration_days,priceCents:r.price_cents,requestedOn:r.requested_on,status:r.status}))
}
