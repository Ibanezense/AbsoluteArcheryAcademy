export function validMonth(month){return typeof month==='string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(month)}
export async function readFinance(db,month,page=1){
 const from=`${month}-01`, nextDate=new Date(`${from}T00:00:00Z`);nextDate.setUTCMonth(nextDate.getUTCMonth()+1);const until=nextDate.toISOString().slice(0,10)
 const rows=`SELECT p.id AS id,p.amount_cents,p.method,p.paid_on,p.receipt_type,p.receipt_number,s.full_name,coalesce(r.plan_name,'Ingreso') AS description FROM payments p JOIN students s ON s.id=p.student_id LEFT JOIN renewal_requests r ON r.id=p.id WHERE p.state='confirmed'
 UNION ALL SELECT 'trial:'||t.id,t.amount_cents,t.method,t.paid_on,t.receipt_type,t.receipt_number,t.full_name,'Clase de prueba' FROM trial_classes t`
 const [list,total]=await Promise.all([
  db.prepare(`SELECT * FROM (${rows}) WHERE paid_on>=? AND paid_on<? ORDER BY paid_on DESC,id DESC LIMIT 200 OFFSET ?`).bind(from,until,(page-1)*200).all(),
  db.prepare(`SELECT count(*) AS count,coalesce(sum(amount_cents),0) AS total FROM (${rows}) WHERE paid_on>=? AND paid_on<?`).bind(from,until).first()
 ])
 return {totalCents:total.total,count:total.count,page,totalPages:Math.max(1,Math.ceil(total.count/200)),payments:list.results.map(r=>({id:r.id,studentName:r.full_name,description:r.description,amountCents:r.amount_cents,method:r.method,paidOn:r.paid_on,receiptType:r.receipt_type,receiptNumber:r.receipt_number}))}
}
export async function saveReceipt(db,{paymentId,receiptType,receiptNumber}){
 const trial=paymentId.startsWith('trial:'),id=trial?paymentId.slice(6):paymentId
 const r=await db.prepare(trial?"UPDATE trial_classes SET receipt_type=?,receipt_number=? WHERE id=?":"UPDATE payments SET receipt_type=?,receipt_number=? WHERE id=? AND state='confirmed'").bind(receiptType,receiptNumber,id).run()
 return r.meta.changes===1
}
