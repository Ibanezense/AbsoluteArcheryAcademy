import test from 'node:test'
import assert from 'node:assert/strict'
import { purchase, reserve, attend, cancel, balanceOn } from '../src/class-account.mjs'

const empty = () => ({ balance: 0, expiresOn: null, bookings: [] })
test('la primera membresía de 30 días incluye el día de compra', () => {
  const a = purchase(empty(), { classes: 4, days: 30, date: '2027-01-01' })
  assert.equal(a.expiresOn, '2027-01-30')
  assert.equal(a.balance, 4)
})
test('la renovación anticipada añade clases de inmediato y extiende el vencimiento', () => {
  const initial = purchase(empty(), { classes: 4, days: 30, date: '2027-01-01' })
  const used = { ...initial, balance: 3 }
  const a = purchase(used, { classes: 8, days: 30, date: '2027-01-20' })
  assert.equal(a.balance, 11)
  assert.equal(a.expiresOn, '2027-03-01')
})
test('después del vencimiento el saldo anterior no se recupera', () => {
  const old = { balance: 3, expiresOn: '2027-01-30', bookings: [] }
  const a = purchase(old, { classes: 8, days: 30, date: '2027-02-01' })
  assert.equal(a.balance, 8)
  assert.equal(a.expiresOn, '2027-03-02')
  assert.equal(balanceOn(old, '2027-01-30'), 3)
  assert.equal(balanceOn(old, '2027-01-31'), 0)
})
test('reservar compromete una clase, pero solo asistir descuenta el saldo', () => {
  const account = { balance: 2, expiresOn: '2027-01-30', bookings: [] }
  const one = reserve(account, { id: '1', date: '2027-01-10' })
  const two = reserve(one, { id: '2', date: '2027-01-11' })
  assert.equal(two.balance, 2)
  assert.throws(() => reserve(two, { id: '3', date: '2027-01-12' }))
  const attended = attend(two, '1')
  assert.equal(attended.balance, 1)
  assert.throws(() => attend(attended, '1'))
  const cancelled = cancel(attended, '2')
  assert.equal(cancelled.balance, 1)
  assert.equal(reserve(cancelled, { id: '3', date: '2027-01-12' }).balance, 1)
})
test('impide reservar después del vencimiento y duplicar una reserva', () => {
  const a = { balance: 2, expiresOn: '2027-01-30', bookings: [] }
  assert.throws(() => reserve(a, { id: 'x', date: '2027-01-31' }))
  const b = reserve(a, { id: 'x', date: '2027-01-30' })
  assert.throws(() => reserve(b, { id: 'x', date: '2027-01-30' }))
})
