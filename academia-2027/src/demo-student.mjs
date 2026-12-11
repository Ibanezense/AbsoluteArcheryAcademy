import { reserve, cancel } from './class-account.mjs'

// Datos ficticios en memoria, usados exclusivamente en la vista local.
export const demoSessions = [
  { id: 'turno-1', date: '2027-01-09', time: '10:00 – 11:30', location: 'Tiabaya' },
  { id: 'turno-2', date: '2027-01-10', time: '10:00 – 11:30', location: 'Tiabaya' },
  { id: 'turno-3', date: '2027-01-11', time: '18:00 – 19:30', location: 'Umacollo' },
  { id: 'turno-4', date: '2027-01-09', time: '16:00 – 17:30', location: 'Tiabaya', places: 2 },
  { id: 'turno-5', date: '2027-01-09', time: '18:00 – 19:30', location: 'Tiabaya', places: 5 },
  { id: 'turno-6', date: '2027-01-09', time: '19:30 – 21:00', location: 'Tiabaya', places: 0 },
  { id: 'turno-7', date: '2027-01-11', time: '16:00 – 17:30', location: 'Tiabaya', places: 4 },
  { id: 'turno-8', date: '2027-01-12', time: '18:00 – 19:30', location: 'Tiabaya', places: 3 },
]
export function createDemoStudent() {
  return { name: 'Alumno de prueba', location: 'Tiabaya', account: { balance: 4, expiresOn: '2027-01-30', bookings: [{ id: 'turno-1', date: '2027-01-09', status: 'reserved' }] } }
}
export function summarizeStudent(student) {
  const committed = student.account.bookings.filter(booking => booking.status === 'reserved').length
  return { balance: student.account.balance, committed, available: Math.max(0, student.account.balance - committed) }
}
export function reserveDemo(student, booking) {
  const matches = student.account.bookings.filter(b => (b.sessionId || b.id) === booking.id)
  if (matches.some(b => b.status === 'reserved' || b.status === 'attended')) throw new Error('Turno ya reservado')
  const id = matches.length ? `${booking.id}:${matches.length + 1}` : booking.id
  return { ...student, account: reserve(student.account, { ...booking, id, sessionId: booking.id }) }
}
export function cancelDemo(student, sessionId) {
  const booking = student.account.bookings.find(b => (b.sessionId || b.id) === sessionId && b.status === 'reserved')
  if (!booking) throw new Error('Reserva no encontrada')
  return { ...student, account: cancel(student.account, booking.id) }
}
