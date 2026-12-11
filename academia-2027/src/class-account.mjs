// Modelo puro para pruebas. La persistencia, autorización y concurrencia se
// implementarán en el servidor y deben ser atómicas antes de usarlo en la app.
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function addDays(date, days) {
  const result = new Date(`${date}T00:00:00Z`)
  result.setUTCDate(result.getUTCDate() + days)
  return result.toISOString().slice(0, 10)
}

function requireAccount(account) {
  if (!account || !Number.isSafeInteger(account.balance) || account.balance < 0 || !Array.isArray(account.bookings) || (account.expiresOn !== null && !validDate(account.expiresOn))) throw new Error('Cuenta inválida')
}

export function balanceOn(account, date) {
  requireAccount(account)
  if (!validDate(date)) throw new Error('Fecha inválida')
  return account.expiresOn && date <= account.expiresOn ? account.balance : 0
}

export function purchase(account, { classes, days, date }) {
  requireAccount(account)
  if (!validDate(date) || !Number.isSafeInteger(classes) || classes <= 0 || !Number.isSafeInteger(days) || days <= 0) throw new Error('Compra inválida')
  const active = account.expiresOn !== null && date <= account.expiresOn
  return { ...account, balance: (active ? account.balance : 0) + classes, expiresOn: addDays(active ? account.expiresOn : date, active ? days : days - 1) }
}

export function reserve(account, booking) {
  requireAccount(account)
  if (!booking || typeof booking.id !== 'string' || !booking.id.trim() || !validDate(booking.date) || !account.expiresOn || booking.date > account.expiresOn || account.bookings.some(b => b.id === booking.id)) throw new Error('Reserva inválida')
  const pending = account.bookings.filter(b => b.status === 'reserved').length
  if (pending >= account.balance) throw new Error('No hay clases disponibles para reservar')
  return { ...account, bookings: [...account.bookings, { ...booking, status: 'reserved' }] }
}

function changeBooking(account, id, status) {
  requireAccount(account)
  const booking = account.bookings.find(b => b.id === id)
  if (!booking || booking.status !== 'reserved' || (status === 'attended' && account.balance < 1)) throw new Error('Reserva no disponible')
  return { ...account, balance: account.balance - (status === 'attended' ? 1 : 0), bookings: account.bookings.map(b => b.id === id ? { ...b, status } : b) }
}

export const attend = (account, id) => changeBooking(account, id, 'attended')
export const cancel = (account, id) => changeBooking(account, id, 'cancelled')
