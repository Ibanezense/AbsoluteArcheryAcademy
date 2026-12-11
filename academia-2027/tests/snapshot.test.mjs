import test from 'node:test'
import assert from 'node:assert/strict'
import { validateOpeningSnapshot, planOpeningAccounts } from '../src/snapshot.mjs'

const valid = () => ({
  version: 1,
  cutoffDate: '2026-12-31',
  students: [{ id: 'alumno-1', name: 'Alumno Ejemplo' }],
  memberships: [{ id: 'm-1', studentId: 'alumno-1', startDate: '2026-12-01', endDate: '2027-01-18', remainingClasses: 3 }],
  bookings: [{ id: 'r-1', studentId: 'alumno-1', membershipId: 'm-1', date: '2027-01-05' }],
})

test('acepta una reserva futura y conserva los saldos de apertura separados', () => {
  const result = validateOpeningSnapshot(valid())
  assert.equal(result.ok, true)
  assert.deepEqual(result.totals, { students: 1, memberships: 1, remainingClasses: 3, committedClasses: 1, availableClasses: 2, bookings: 1 })
  assert.deepEqual(result.membershipBalances, [{ membershipId: 'm-1', remainingClasses: 3, committedClasses: 1, availableClasses: 2 }])
})

test('rechaza saldos negativos y fechas inválidas', () => {
  const value = valid()
  value.memberships[0].remainingClasses = -1
  value.memberships[0].endDate = '2027-02-30'
  assert.equal(validateOpeningSnapshot(value).ok, false)
})

test('rechaza reservas que pertenecen a otro alumno o quedan fuera de la vigencia', () => {
  const value = valid()
  value.students.push({ id: 'alumno-2', name: 'Otro' })
  value.bookings[0].studentId = 'alumno-2'
  value.bookings[0].date = '2027-02-01'
  assert.equal(validateOpeningSnapshot(value).ok, false)
})

test('rechaza IDs duplicados y reservas en la fecha de corte', () => {
  const value = valid()
  value.students.push({ ...value.students[0] })
  value.bookings[0].date = '2026-12-31'
  assert.equal(validateOpeningSnapshot(value).ok, false)
})

test('rechaza estructuras incompletas sin lanzar una excepción', () => {
  assert.equal(validateOpeningSnapshot({ version: 1 }).ok, false)
})

test('avisa si las reservas superan el saldo sin ocultar la inconsistencia', () => {
  const value = valid()
  value.memberships[0].remainingClasses = 0
  assert.equal(validateOpeningSnapshot(value).ok, false)
})

test('acepta reservas del mismo día cuando son posteriores a un corte horario explícito', () => {
  const value = valid()
  value.cutoffAt = '2026-12-31T12:00:00-05:00'
  value.bookings[0].date = '2026-12-31'
  value.bookings[0].startsAt = '2026-12-31T18:00:00-05:00'
  assert.equal(validateOpeningSnapshot(value).ok, true)
  value.bookings[0].startsAt = '2026-12-31T11:00:00-05:00'
  assert.equal(validateOpeningSnapshot(value).ok, false)
})


test('propone saldo por alumno, aparta reservas y reporta clases vencidas',()=>{const value=valid();value.memberships.push({id:'old',studentId:'alumno-1',startDate:'2026-10-01',endDate:'2026-11-01',remainingClasses:5});value.students.push({id:'empty',name:'Sin membresía'});const result=planOpeningAccounts(value);assert.equal(result.ok,true);assert.deepEqual(result.accounts[0],{studentId:'alumno-1',balance:3,expiresOn:'2027-01-18',committed:1,available:2,sourceMembershipId:'m-1'});assert.deepEqual(result.accounts[1],{studentId:'empty',balance:0,expiresOn:null,committed:0,available:0,sourceMembershipId:null});assert.equal(result.totals.expiredClasses,5)})
test('detiene la propuesta si hay membresías simultáneas o futuras',()=>{const value=valid();value.memberships.push({id:'overlap',studentId:'alumno-1',startDate:'2026-12-15',endDate:'2027-02-01',remainingClasses:4});let result=planOpeningAccounts(value);assert.equal(result.ok,false);assert.match(result.errors.join(' '),/membresías vigentes/);value.memberships[1].startDate='2027-01-19';value.memberships[1].endDate='2027-02-18';result=planOpeningAccounts(value);assert.equal(result.ok,false);assert.match(result.errors.join(' '),/futuras requieren revisión/)})


test('una revisión explícita combina solo los valores revisados y falla si cambian',()=>{const value=valid();value.memberships.push({id:'future',studentId:'alumno-1',startDate:'2027-01-19',endDate:'2027-02-18',remainingClasses:4});value.reviews=[{studentId:'alumno-1',membershipIds:['m-1','future'],balance:7,expiresOn:'2027-02-18',confirmed:true,reason:'Revisión individual ficticia'}];let result=planOpeningAccounts(value);assert.equal(result.ok,true);assert.equal(result.accounts[0].balance,7);assert.equal(result.accounts[0].available,6);assert.equal(result.accounts[0].expiresOn,'2027-02-18');value.memberships[1].remainingClasses=3;result=planOpeningAccounts(value);assert.equal(result.ok,false);assert.match(result.errors.join(' '),/no coincide/);value.memberships[1].remainingClasses=4;value.reviews[0].confirmed=false;assert.equal(planOpeningAccounts(value).ok,false)})


test('detiene reservas asociadas a membresías no activas en el origen',()=>{const value=valid();value.memberships[0].sourceStatus='expired';const result=planOpeningAccounts(value);assert.equal(result.ok,false);assert.match(result.errors.join(' '),/estado de origen requiere revisión/)})

test('aplica un ajuste individual explícito y conserva su motivo',()=>{const v=valid();v.memberships.push({id:'future',studentId:'alumno-1',startDate:'2027-01-19',endDate:'2027-02-18',remainingClasses:4});v.reviews=[{studentId:'alumno-1',membershipIds:['m-1','future'],balance:2,balanceAdjustment:-5,expiresOn:'2027-02-18',confirmed:true,reason:'Saldo corregido tras revisión'}];const r=planOpeningAccounts(v);assert.equal(r.ok,true);assert.equal(r.accounts[0].balance,2);assert.equal(r.accounts[0].balanceAdjustment,-5);assert.equal(r.accounts[0].available,1);v.reviews[0].balanceAdjustment=-6;assert.equal(planOpeningAccounts(v).ok,false);v.reviews[0].balanceAdjustment=-5;v.reviews[0].reason='';assert.equal(planOpeningAccounts(v).ok,false)})
