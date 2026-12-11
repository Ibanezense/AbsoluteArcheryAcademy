import {limaDate,getClassAccount} from './d1-operations.mjs'
export async function purchaseForStudent(db,{operationId,studentId,planId,method},now){
 const date=limaDate(now)
 await db.batch([
  db.prepare(`INSERT INTO renewal_requests(id,student_id,plan_id,plan_name,classes,duration_days,price_cents,requested_on) SELECT ?,a.student_id,p.id,p.name,p.classes,p.duration_days,p.price_cents,? FROM class_accounts a JOIN plans p ON p.id=? AND p.active=1 WHERE a.student_id=?`).bind(operationId,date,planId,studentId),
  db.prepare("UPDATE renewal_requests SET status='approved',processed_on=?,payment_method=? WHERE id=? AND status='pending'").bind(date,method,operationId)
 ])
 const result=await db.prepare("SELECT id FROM membership_purchases WHERE id=? AND student_id=?").bind(operationId,studentId).first()
 return !!result
}
export async function membershipHistory(db,studentId,page,now){
 const account=await getClassAccount(db,studentId,now);if(!account)return null
 const [count,rows]=await Promise.all([
  db.prepare('SELECT (SELECT count(*) FROM membership_purchases WHERE student_id=?)+(SELECT count(*) FROM legacy_memberships WHERE student_id=?) AS n').bind(studentId,studentId).first(),
  db.prepare(`SELECT * FROM (
   SELECT m.id,m.purchased_on,m.classes,m.duration_days,m.resulting_expiry,m.resulting_balance,COALESCE(m.plan_name_snapshot,r.plan_name,'Nombre histórico no disponible') AS plan_name,pay.amount_cents,pay.method,pay.state,pay.receipt_type,pay.receipt_number,0 AS historical FROM membership_purchases m LEFT JOIN renewal_requests r ON r.id=m.id LEFT JOIN payments pay ON pay.id=m.id WHERE m.student_id=?
   UNION ALL SELECT h.source_id,h.start_date,json_extract(h.source_json,'$.classes_total'),NULL,h.end_date,NULL,COALESCE(NULLIF(json_extract(h.source_json,'$.custom_name'),''),'Membresía anterior'),NULL,NULL,h.source_status,NULL,NULL,1 FROM legacy_memberships h WHERE h.student_id=?
  ) ORDER BY purchased_on DESC,id DESC LIMIT 10 OFFSET ?`).bind(studentId,studentId,(page-1)*10).all()
 ])
 return {account,page,totalPages:Math.max(1,Math.ceil(count.n/10)),total:count.n,purchases:rows.results.map(r=>({id:r.id,planName:r.plan_name,purchasedOn:r.purchased_on,classes:r.classes,durationDays:r.duration_days,resultingExpiry:r.resulting_expiry,resultingBalance:r.resulting_balance,amountCents:r.amount_cents,paymentMethod:r.method,paymentState:r.state,receiptType:r.receipt_type,receiptNumber:r.receipt_number,historical:!!r.historical}))}
}
