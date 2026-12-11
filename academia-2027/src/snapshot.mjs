const validDate = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value)) ? Date.parse(value) : null
const limaDate = timestamp => {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(timestamp)
  const get = type => parts.find(part => part.type === type)?.value
  return `${get('year')}-${get('month')}-${get('day')}`
}

export function validateOpeningSnapshot(snapshot) {
  const errors = []
  const report = message => errors.push(message)
  if (!snapshot || typeof snapshot !== 'object' || snapshot.version !== 1 || !validDate(snapshot.cutoffDate)) {
    return { ok: false, errors: ['Formato o fecha de corte inválidos'] }
  }
  if (!['students', 'memberships', 'bookings'].every(key => Array.isArray(snapshot[key]))) {
    return { ok: false, errors: ['Faltan listas de alumnos, membresías o reservas'] }
  }
  const cutoffAt = snapshot.cutoffAt === undefined ? null : instant(snapshot.cutoffAt)
  if (snapshot.cutoffAt !== undefined && (cutoffAt === null || limaDate(cutoffAt) !== snapshot.cutoffDate)) report('Hora de corte inválida o distinta de la fecha en Lima')

  const index = (entries, label) => {
    const map = new Map()
    entries.forEach((entry, i) => {
      if (!entry || typeof entry.id !== 'string' || !entry.id.trim()) return report(`${label} ${i + 1}: identificador inválido`)
      if (map.has(entry.id)) report(`${label}: identificador duplicado ${entry.id}`)
      else map.set(entry.id, entry)
    })
    return map
  }
  const students = index(snapshot.students, 'Alumno')
  const memberships = index(snapshot.memberships, 'Membresía')
  index(snapshot.bookings, 'Reserva')
  for (const student of students.values()) {
    if (typeof student.name !== 'string' || !student.name.trim()) report(`Alumno ${student.id}: nombre inválido`)
  }
  for (const membership of memberships.values()) {
    if (!students.has(membership.studentId)) report(`Membresía ${membership.id}: alumno no encontrado`)
    if (membership.sourceStatus !== undefined && membership.sourceStatus !== 'active') report(`Membresía ${membership.id}: estado de origen requiere revisión`)
    if (!validDate(membership.startDate) || !validDate(membership.endDate) || membership.endDate < membership.startDate) report(`Membresía ${membership.id}: vigencia inválida`)
    if (!Number.isSafeInteger(membership.remainingClasses) || membership.remainingClasses < 0) report(`Membresía ${membership.id}: saldo inválido`)
  }
  const committed = new Map()
  for (const booking of snapshot.bookings) {
    if (!booking || typeof booking !== 'object') continue
    const membership = memberships.get(booking.membershipId)
    if (!membership || !students.has(booking.studentId) || membership.studentId !== booking.studentId) report(`Reserva ${booking.id}: membresía o alumno inválido`)
    const startsAt = booking.startsAt === undefined ? null : instant(booking.startsAt)
    const sameDayFuture = booking.date === snapshot.cutoffDate && cutoffAt !== null && startsAt !== null && startsAt > cutoffAt && limaDate(startsAt) === booking.date
    if (!validDate(booking.date) || booking.date < snapshot.cutoffDate || (booking.date === snapshot.cutoffDate && !sameDayFuture) || (booking.startsAt !== undefined && (startsAt === null || limaDate(startsAt) !== booking.date || (cutoffAt !== null && startsAt <= cutoffAt))) || (membership && (booking.date < membership.startDate || booking.date > membership.endDate))) report(`Reserva ${booking.id}: fecha inválida`)
    if (membership) committed.set(membership.id, (committed.get(membership.id) || 0) + 1)
  }
  const membershipBalances = [...memberships.values()].map(m => {
    const committedClasses = committed.get(m.id) || 0
    if (Number.isSafeInteger(m.remainingClasses) && committedClasses > m.remainingClasses) report(`Membresía ${m.id}: reservas superan el saldo`)
    return { membershipId: m.id, remainingClasses: m.remainingClasses, committedClasses, availableClasses: m.remainingClasses - committedClasses }
  })
  if (errors.length) return { ok: false, errors }
  return { ok: true, errors: [], membershipBalances, totals: { students: students.size, memberships: memberships.size, remainingClasses: membershipBalances.reduce((sum, m) => sum + m.remainingClasses, 0), committedClasses: membershipBalances.reduce((sum, m) => sum + m.committedClasses, 0), availableClasses: membershipBalances.reduce((sum, m) => sum + m.availableClasses, 0), bookings: snapshot.bookings.length } }
}


// Construye una propuesta, sin escribir datos ni resolver ambigüedades del sistema anterior.
export function planOpeningAccounts(snapshot) {
 const validated=validateOpeningSnapshot(snapshot);if(!validated.ok)return {ok:false,errors:validated.errors}
 const errors=[],accounts=[],expired=[],future=[],byStudent=new Map(snapshot.students.map(s=>[s.id,[]])),reviews=new Map()
 for(const membership of snapshot.memberships)byStudent.get(membership.studentId).push(membership)
 if(snapshot.reviews!==undefined&&!Array.isArray(snapshot.reviews))return {ok:false,errors:['Las revisiones deben ser una lista']}
 for(const review of snapshot.reviews||[]){if(!review||typeof review.studentId!=='string'||!byStudent.has(review.studentId)||reviews.has(review.studentId)){errors.push('Revisión con alumno inválido o duplicado');continue}reviews.set(review.studentId,review)}
 for(const student of snapshot.students){
  const memberships=byStudent.get(student.id),active=memberships.filter(m=>m.startDate<=snapshot.cutoffDate&&m.endDate>=snapshot.cutoffDate),upcoming=memberships.filter(m=>m.startDate>snapshot.cutoffDate),past=memberships.filter(m=>m.endDate<snapshot.cutoffDate),candidates=[...active,...upcoming]
  expired.push(...past.map(m=>({studentId:student.id,membershipId:m.id,remainingClasses:m.remainingClasses})))
  future.push(...upcoming.map(m=>({studentId:student.id,membershipId:m.id,startDate:m.startDate,remainingClasses:m.remainingClasses})))
  const needsReview=active.length>1||upcoming.length>0,review=reviews.get(student.id)
  if(needsReview&&!review){errors.push(`Alumno ${student.id}: ${active.length} membresías vigentes y ${upcoming.length} futuras requieren revisión`);continue}
  if(review){
   const expectedIds=candidates.map(m=>m.id).sort(),selected=Array.isArray(review.membershipIds)?[...review.membershipIds].sort():[],sum=candidates.reduce((n,m)=>n+m.remainingClasses,0),latest=candidates.map(m=>m.endDate).sort().at(-1)
   const adjustment=review.balanceAdjustment??0,approvedBalance=sum+adjustment
   if(!needsReview||review.confirmed!==true||typeof review.reason!=='string'||!review.reason.trim()||review.reason.length>500||selected.some(id=>typeof id!=='string')||new Set(selected).size!==selected.length||selected.length!==expectedIds.length||selected.some((id,i)=>id!==expectedIds[i])||!Number.isSafeInteger(adjustment)||approvedBalance<0||review.balance!==approvedBalance||review.expiresOn!==latest){errors.push(`Alumno ${student.id}: la revisión no coincide con las membresías, el saldo o el vencimiento actuales`);continue}
   const ids=new Set(selected),committed=snapshot.bookings.filter(b=>b.studentId===student.id&&ids.has(b.membershipId)).length
   if(committed>approvedBalance){errors.push(`Alumno ${student.id}: las reservas superan el saldo aprobado`);continue}
   accounts.push({studentId:student.id,balance:approvedBalance,expiresOn:latest,committed,available:approvedBalance-committed,sourceMembershipIds:selected,balanceAdjustment:adjustment,reviewReason:review.reason.trim()});continue
  }
  if(active.length===0){accounts.push({studentId:student.id,balance:0,expiresOn:null,committed:0,available:0,sourceMembershipId:null});continue}
  const current=active[0],committed=snapshot.bookings.filter(b=>b.studentId===student.id&&b.membershipId===current.id).length
  accounts.push({studentId:student.id,balance:current.remainingClasses,expiresOn:current.endDate,committed,available:current.remainingClasses-committed,sourceMembershipId:current.id})
 }
 if(errors.length)return {ok:false,errors,expired,future}
 return {ok:true,errors:[],accounts,expired,future,totals:{students:accounts.length,balance:accounts.reduce((n,x)=>n+x.balance,0),committed:accounts.reduce((n,x)=>n+x.committed,0),available:accounts.reduce((n,x)=>n+x.available,0),expiredClasses:expired.reduce((n,x)=>n+x.remainingClasses,0)}}
}
