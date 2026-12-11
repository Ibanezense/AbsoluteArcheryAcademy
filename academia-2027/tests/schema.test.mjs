import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

function database() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../migrations/0001_opening.sql', import.meta.url), 'utf8'))
  db.exec("INSERT INTO students (id, full_name) VALUES ('s1','Ana'),('s2','Luis')")
  db.exec("INSERT INTO memberships (id, student_id, starts_on, ends_on, remaining_classes) VALUES ('m1','s1','2026-12-01','2027-01-30',3)")
  return db
}

test('impide saldos negativos y vincular una reserva a la membresía de otro alumno', () => {
  const db = database()
  assert.throws(() => db.exec("UPDATE memberships SET remaining_classes = -1 WHERE id = 'm1'"))
  assert.throws(() => db.exec("INSERT INTO bookings (id, student_id, membership_id, session_date) VALUES ('b1','s2','m1','2027-01-04')"))
  db.close()
})

test('registra reserva futura sin alterar el saldo de apertura', () => {
  const db = database()
  db.exec("INSERT INTO bookings (id, student_id, membership_id, session_date) VALUES ('b1','s1','m1','2027-01-04')")
  assert.equal(db.prepare("SELECT remaining_classes FROM memberships WHERE id = 'm1'").get().remaining_classes, 3)
  db.close()
})
