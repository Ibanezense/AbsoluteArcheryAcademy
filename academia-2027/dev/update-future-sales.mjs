// Credit a funded sale now. The lot's starts_on still controls session eligibility.
export function updateFutureSales(m){
 const staging=m['staging.mjs']
 const raw=staging.split('const files=')[1].split(';\nexport default')[0]
 const files=JSON.parse(raw)
 function change(name,from,to){
  const target=name==='app'?files:m,key=name==='app'?'/web/app.mjs':name+'.mjs'
  if(!target[key].includes(from))throw Error('Missing '+from)
  target[key]=target[key].replace(from,()=>to)
 }
 change('admin-membership-sales','SET activated_on=? WHERE id=? AND activated_on IS NULL AND ? BETWEEN starts_on AND expires_on','SET activated_on=max(?,starts_on) WHERE id=? AND activated_on IS NULL AND ?<=expires_on')
 const freeLot=`l.granted-l.used>(SELECT count(*) FROM booking_membership_lots link JOIN bookings held ON held.id=link.booking_id WHERE link.lot_no=l.lot_no AND held.status='reserved')`
 change('d1-operations','SELECT a.balance, a.expires_on, a.revision,',`SELECT a.balance, a.expires_on, a.revision,
    (SELECT min(coalesce(l.starts_on,'0001-01-01')) FROM membership_credit_lots l
      WHERE l.student_id=a.student_id AND l.effective_until>=? AND ${freeLot}) AS first_day,`)
 change('d1-operations','.bind(limaDate(now),studentId).first()', '.bind(limaDate(now),limaDate(now),studentId).first()')
 change('d1-operations','return { balance, expiresOn:', 'return { balance, firstDay:row.first_day>limaDate(now)?row.first_day:null, expiresOn:')
 change('student-read','AND s.session_date<=ca.expires_on',`AND s.session_date<=ca.expires_on
    AND (EXISTS(SELECT 1 FROM bookings own WHERE own.student_id=a.student_id AND own.session_id=s.id AND own.status='reserved')
      OR EXISTS(SELECT 1 FROM membership_credit_lots l WHERE l.student_id=a.student_id AND l.effective_until>=s.session_date
       AND (l.starts_on IS NULL OR l.starts_on<=s.session_date) AND ${freeLot}))`)
 change('api',"AND (?='' OR NOT EXISTS(SELECT 1 FROM bookings b WHERE b.student_id=st.id AND b.session_id=?",`AND (?='' OR EXISTS(SELECT 1 FROM membership_credit_lots l WHERE l.student_id=st.id
       AND coalesce(l.starts_on,'0001-01-01')<=? AND l.effective_until>=? AND ${freeLot}))
       AND (?='' OR NOT EXISTS(SELECT 1 FROM bookings b WHERE b.student_id=st.id AND b.session_id=?`)
 change('api',"picked?.location_id||'',sessionId,sessionId).all()", "picked?.location_id||'',sessionId,picked?.session_date||today,picked?.session_date||today,sessionId,sessionId).all()")
 change('api','return account?json({account,sessions:await readSessions(env.DB,id,from,to,now)})',`const start=account?.firstDay>from?account.firstDay:from
      const end=start===from?to:new Date(Date.parse(start)+Date.parse(to)-Date.parse(from)).toISOString().slice(0,10)
      return account?json({account,sessions:await readSessions(env.DB,id,start,end,now)})`)
 change('app','loadStudentMembership(studentId),loadFinance(),loadDashboard()', 'loadStudentMembership(studentId),loadStudentPayments(studentId),loadStudentBookings(studentId),loadDashboard()')
 change('app',"if(d.profile)await loadStudentMembership(d.mode==='expiry'?d.row.studentId:d.sale.studentId,state.studentMembership?.page||1);else",`if(d.profile){
    const id=d.mode==='expiry'?d.row.studentId:d.sale.studentId
    const [profile]=await Promise.all([request('/api/admin/student-profile?id='+encodeURIComponent(id)),loadStudentMembership(id,state.studentMembership?.page||1),loadStudentPayments(id),loadStudentBookings(id)])
    state.studentProfile=profile
  }else`)
 change('app','Las clases se habilitan desde el inicio indicado. Un abono deja el resto por cobrar.', 'Con el primer abono ya puedes reservar turnos dentro de la vigencia. El resto queda por cobrar.')
 change('app','<h2>Membresía y saldo</h2><p>', '<h2>Membresía y saldo</h2><p>${h.account.firstDay?"Puedes reservar desde ahora para turnos a partir del "+formatDate(h.account.firstDay)+". ":""}')
 change('app','${data.account.available} clases libres.', '${data.account.available} clases libres${data.account.firstDay?" para turnos desde el "+formatDate(data.account.firstDay):""}.')
 change('app','if(!state.week){const today=limaToday(),weekday=', 'if(!state.week||state.account?.firstDay&&plusDays(state.week,6)<state.account.firstDay){const today=state.account?.firstDay||limaToday(),weekday=')
 change('app','Libres hoy','Libres para reservar')
 change('api',"COALESCE(r.plan_name,sale.plan_name,'Ingreso') AS description FROM payments p LEFT JOIN", "sale.received_cents,sale.price_cents-sale.discount_cents AS total_cents,COALESCE(r.plan_name,sale.plan_name,'Ingreso') AS description FROM payments p LEFT JOIN")
 change('api','description:x.description})),renewals:', 'description:x.description,totalCents:x.total_cents,receivedCents:x.received_cents})),renewals:')
 change('app','${escapeText(p.description)} · S/ ${(p.amountCents/100).toFixed(2)}</strong><p>${p.paidOn?', '${escapeText(p.description)} · ${p.totalCents>p.amountCents?"Abono de ":""}S/ ${(p.amountCents/100).toFixed(2)}</strong>${p.totalCents>p.receivedCents?"<p>Por cobrar de la membresía: S/ "+((p.totalCents-p.receivedCents)/100).toFixed(2)+"</p>":""}<p>${p.paidOn?')
 change('app',"r.activated?(r.debtCents?", "r.activated&&r.startedOn>limaToday()?'Activa · Reservas para turnos desde el '+formatDate(r.startedOn):r.activated?(r.debtCents?")
 m['staging.mjs']=staging.replace(raw,()=>JSON.stringify(files))
 return m
}
