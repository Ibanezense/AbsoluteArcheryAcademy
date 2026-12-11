import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import {planLegacyArchive,importLegacyArchive} from '../src/legacy-import.mjs'
import {membershipHistory} from '../src/membership-store.mjs'

function setup() {
  const db = new DatabaseSync(':memory:')
  for (const name of ['0001.sql','0002_purchases.sql','0003_capacity.sql','0004_auth.sql','0005_location_access.sql','0006_sport_controls.sql','0007_renewals.sql','0008_finance.sql','0009_trials.sql','0010_student_profile.sql','0011_notifications.sql','0012_plan_history.sql','0013_sport_revision.sql','0014_student_history.sql','0015_trial_followup.sql','0016_trial_leads.sql','0017_trial_conversion.sql','0018_trial_limits.sql','0019_migration_archive.sql']) db.exec(readFileSync(new URL(`../schema-next/${name}`,import.meta.url),'utf8'))
  db.exec("INSERT INTO locations(id,name) VALUES ('loc','Sede'); INSERT INTO students(id,full_name) VALUES ('s','Alumno'); INSERT INTO class_accounts(student_id,balance,expires_on) VALUES ('s',3,'2027-01-30')")
  return db
}

test('guarda estados, contacto y datos de planes sin habilitar cuentas',()=>{
  const db=setup()
  db.exec("UPDATE students SET is_active=0,account_access_blocked=1,operational_status='paused' WHERE id='s'; INSERT INTO student_profile_details(student_id,guardian_name,guardian_phone) VALUES ('s','Contacto','123'); INSERT INTO plans(id,name,classes,duration_days,price_cents,currency,club_price_cents,weekly_class_target) VALUES ('p','Plan',4,30,10000,'PEN',9000,1)")
  assert.deepEqual({...db.prepare("SELECT is_active,account_access_blocked,operational_status FROM students WHERE id='s'").get()},{is_active:0,account_access_blocked:1,operational_status:'paused'})
  assert.equal(db.prepare('SELECT count(*) n FROM access_accounts').get().n,0)
  assert.equal(db.prepare('SELECT guardian_name FROM student_profile_details').get().guardian_name,'Contacto')
  db.close()
})

test('preserva historia sin ejecutar compras o modificar saldo y rechaza JSON inválido',()=>{
  const db=setup()
  db.prepare('INSERT INTO legacy_memberships(source_id,student_id,source_status,source_json) VALUES (?,?,?,?)').run('m','s','expired',JSON.stringify({classes_remaining:2,document_number:'MEM-1'}))
  db.prepare('INSERT INTO legacy_payments(source_kind,source_id,student_id,source_status,source_json) VALUES (?,?,?,?,?)').run('membership','p','s','waived',JSON.stringify({amount:'12.34',currency:'PEN'}))
  db.prepare('INSERT INTO legacy_records(source_table,source_id,student_id,source_json) VALUES (?,?,?,?)').run('attendance_audit','a','s',JSON.stringify({status_after:'attended'}))
  assert.equal(db.prepare("SELECT balance FROM class_accounts WHERE student_id='s'").get().balance,3)
  assert.equal(db.prepare('SELECT count(*) n FROM membership_purchases').get().n,0)
  assert.throws(()=>db.prepare('INSERT INTO legacy_records(source_table,source_id,source_json) VALUES (?,?,?)').run('x','y','invalid'))
  assert.throws(()=>db.prepare('INSERT INTO legacy_payments(source_kind,source_id,source_json) VALUES (?,?,?)').run('membership','p','{}'))
  db.close()
})

test('carga historial de membresías sin importar pagos antiguos ni duplicar saldo',async()=>{
 const raw=setup(), db={prepare(sql){let args=[];return {bind(...v){args=v;return this},async first(){return raw.prepare(sql).get(...args)??null},async all(){return {results:raw.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(raw.prepare(sql).run(...args).changes)}}}}},async batch(stmts){raw.exec('BEGIN');try{const results=[];for(const s of stmts)results.push(await s.run());raw.exec('COMMIT');return results}catch(e){raw.exec('ROLLBACK');throw e}}}
 const empty=['academy_locations','membership_plans','sessions','bookings','weekly_session_templates','weekly_session_template_distances','weekly_template_equipment_allocations','intro_clients','student_credit_ledger','attendance_audit','attendance_reversals','membership_class_expirations','membership_time_adjustments','membership_freezes'];const tables=Object.fromEntries(empty.map(k=>[k,[]]));Object.assign(tables,{students:[{id:'s'}],student_memberships:[{id:'old',student_id:'s',status:'expired',start_date:'2026-01-01',end_date:'2026-01-30',classes_total:4,custom_name:'Plan anterior'}],student_membership_payments:[{id:'pay',student_id:'s',payment_status:'paid',amount:100}],intro_payments:[],finance_payment_receipts:[{payment_kind:'membership',payment_id:'pay',receipt_type:'boleta',receipt_number:'B01'}]})
 const plan=planLegacyArchive({tables});await importLegacyArchive(db,plan);await importLegacyArchive(db,plan)
 assert.equal(raw.prepare('SELECT balance FROM class_accounts').get().balance,3)
 assert.equal(raw.prepare('SELECT count(*) n FROM legacy_memberships').get().n,1)
 assert.equal(raw.prepare('SELECT count(*) n FROM legacy_payments').get().n,0)
 assert.equal(raw.prepare('SELECT count(*) n FROM payments').get().n,0)
 const history=await membershipHistory(db,'s',1,new Date('2027-01-09T12:00:00Z'));assert.equal(history.purchases[0].planName,'Plan anterior');assert.equal(history.purchases[0].historical,true)
 const changed=planLegacyArchive({tables:{...tables,student_memberships:[{...tables.student_memberships[0],classes_total:8}]}});await assert.rejects(importLegacyArchive(db,changed));assert.equal(JSON.parse(raw.prepare('SELECT source_json FROM legacy_memberships').get().source_json).classes_total,4)
 raw.close()
})
