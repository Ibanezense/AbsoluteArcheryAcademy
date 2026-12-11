import test from 'node:test'
import assert from 'node:assert/strict'
import { processRenewal } from '../src/renewal.mjs'

const account = { balance: 4, expiresOn: '2027-01-30', bookings: [] }
const request = { status: 'pending', classes: 8, days: 30 }
test('aprobar suma las clases y extiende desde el vencimiento', () => {
  const result = processRenewal(account, request, 'approve', '2027-01-09')
  assert.equal(result.account.balance, 12)
  assert.equal(result.account.expiresOn, '2027-03-01')
  assert.equal(result.request.status, 'approved')
  assert.throws(() => processRenewal(result.account, result.request, 'approve', '2027-01-09'))
})
test('rechazar conserva el saldo y no permite procesar dos veces', () => {
  const result = processRenewal(account, request, 'reject', '2027-01-09')
  assert.deepEqual(result.account, account)
  assert.equal(result.request.status, 'rejected')
  assert.throws(() => processRenewal(result.account, result.request, 'approve', '2027-01-09'))
})
