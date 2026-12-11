import test from 'node:test'
import assert from 'node:assert/strict'
import { createDemoStudent, summarizeStudent, reserveDemo, cancelDemo } from '../src/demo-student.mjs'

test('muestra saldo, reservas comprometidas y clases libres por separado', () => {
  const student = createDemoStudent()
  assert.deepEqual(summarizeStudent(student), { balance: 4, committed: 1, available: 3 })
})

test('una reserva de prueba no descuenta el saldo y cancelar libera el cupo', () => {
  const student = createDemoStudent()
  const after = reserveDemo(student, { id: 'turno-2', date: '2027-01-10' })
  assert.deepEqual(summarizeStudent(after), { balance: 4, committed: 2, available: 2 })
  assert.deepEqual(summarizeStudent(cancelDemo(after, 'turno-2')), { balance: 4, committed: 1, available: 3 })
})

test('bloquea reservas repetidas y nunca modifica el alumno anterior', () => {
  const student = createDemoStudent()
  assert.throws(() => reserveDemo(student, { id: 'turno-1', date: '2027-01-09' }))
  assert.equal(student.account.bookings.length, 1)
})

test('permite volver a reservar un turno previamente cancelado', () => {
  const cancelled = cancelDemo(createDemoStudent(), 'turno-1')
  const again = reserveDemo(cancelled, { id: 'turno-1', date: '2027-01-09' })
  assert.deepEqual(summarizeStudent(again), { balance: 4, committed: 1, available: 3 })
})
