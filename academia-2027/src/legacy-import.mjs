// Operaciones históricas: no modifican saldo, sesiones ni pagos operativos.
const recordTables=['students','academy_locations','membership_plans','sessions','bookings','weekly_session_templates','weekly_session_template_distances','weekly_template_equipment_allocations','intro_clients','student_credit_ledger','attendance_audit','attendance_reversals','membership_class_expirations','membership_time_adjustments','membership_freezes']
function nonempty(value){return typeof value==='string'&&value.length>0}
export function planLegacyArchive(snapshot){
 const tables=snapshot?.tables
 const required=['students','student_memberships',...recordTables]
 if(!tables||required.some(t=>!Array.isArray(tables[t])))throw new Error('Extracción histórica incompleta')
 const students=new Set(tables.students.map(s=>s.id))
 const seen=new Set(), memberships=[],records=[]
 function check(table,row,studentId){if(!nonempty(row.id)||seen.has(`${table}:${row.id}`))throw new Error('Identificador histórico inválido o repetido');seen.add(`${table}:${row.id}`);if(studentId!=null&&!students.has(studentId))throw new Error('Referencia de alumno histórico desconocida')}
 for(const row of tables.student_memberships){check('student_memberships',row,row.student_id);memberships.push({sourceId:row.id,studentId:row.student_id??null,status:row.status??null,startDate:row.start_date??null,endDate:row.end_date??null,sourceJson:JSON.stringify(row)})}
 for(const table of recordTables)for(const row of tables[table]){const studentId=table==='students'?row.id:row.student_id??null;check(table,row,studentId);const preserved=table==='students'&&typeof row.avatar_url==='string'&&row.avatar_url.startsWith('data:')?{...row,avatar_url:null,avatar_preserved_in_chunks:true}:row;records.push({table,sourceId:row.id,studentId,sourceJson:JSON.stringify(preserved)})}
 return {memberships,records}
}
// Cada lote D1 es atómico. La repetición idéntica es segura; un conflicto
// distinto provoca una violación NOT NULL y detiene el lote sin sobrescribir.
export async function importLegacyArchive(db,plan){
 const statements=[]
 for(const m of plan.memberships)statements.push(db.prepare(`INSERT INTO legacy_memberships(source_id,student_id,source_status,start_date,end_date,source_json) VALUES (?,?,?,?,?,?) ON CONFLICT(source_id) DO UPDATE SET source_json=CASE WHEN legacy_memberships.student_id IS excluded.student_id AND legacy_memberships.source_status IS excluded.source_status AND legacy_memberships.start_date IS excluded.start_date AND legacy_memberships.end_date IS excluded.end_date AND legacy_memberships.source_json=excluded.source_json THEN legacy_memberships.source_json ELSE NULL END`).bind(m.sourceId,m.studentId,m.status,m.startDate,m.endDate,m.sourceJson))
 for(const r of plan.records)statements.push(db.prepare(`INSERT INTO legacy_records(source_table,source_id,student_id,source_json) VALUES (?,?,?,?) ON CONFLICT(source_table,source_id) DO UPDATE SET source_json=CASE WHEN legacy_records.student_id IS excluded.student_id AND legacy_records.source_json=excluded.source_json THEN legacy_records.source_json ELSE NULL END`).bind(r.table,r.sourceId,r.studentId,r.sourceJson))
 for(let i=0;i<statements.length;i+=50)await db.batch(statements.slice(i,i+50))
 return {memberships:plan.memberships.length,records:plan.records.length}
}
