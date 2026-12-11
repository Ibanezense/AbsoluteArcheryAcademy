export async function readNotifications(db,studentId){
 const [list,count]=await Promise.all([
  db.prepare(`SELECT n.id,n.title,n.body,n.created_at,EXISTS(SELECT 1 FROM notification_reads r WHERE r.notification_id=n.id AND r.student_id=?) AS is_read FROM notifications n WHERE n.target_student_id IS NULL OR n.target_student_id=? ORDER BY n.created_at DESC,n.id DESC LIMIT 100`).bind(studentId,studentId).all(),
  db.prepare(`SELECT count(*) AS unread FROM notifications n WHERE (n.target_student_id IS NULL OR n.target_student_id=?) AND NOT EXISTS(SELECT 1 FROM notification_reads r WHERE r.notification_id=n.id AND r.student_id=?)`).bind(studentId,studentId).first()
 ])
 return {unread:count.unread,notifications:list.results.map(n=>({id:n.id,title:n.title,body:n.body,createdAt:n.created_at,read:!!n.is_read}))}
}
export async function markNotificationsRead(db,studentId,now){
 await db.prepare(`INSERT OR IGNORE INTO notification_reads(notification_id,student_id,read_at) SELECT id,?,? FROM notifications WHERE target_student_id IS NULL OR target_student_id=?`).bind(studentId,now.getTime(),studentId).run()
}
