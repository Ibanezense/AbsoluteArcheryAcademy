export function profilePayments(m){
 const staging=m['staging.mjs'],raw=staging.split('const files=')[1].split(';\nexport default')[0],files=JSON.parse(raw)
 let app=files['/web/app.mjs']
 const start=app.indexOf('function studentPaymentsPanel()'),end=app.indexOf('async function loadStudentMembership',start)
 const original=app.slice(start,end)
 const requests=original.slice(original.indexOf('<section'),original.indexOf('</section>')+10)
 const pending=original.match(/<form class="pending-payment-form".*?<\/form>/)?.[0]
 if(start<0||end<start||!pending||!requests.includes('data-renew-approve'))throw Error('Unexpected payment form')
 const panel="function studentPaymentsPanel(){\n const data=state.studentPayments,profile=state.studentProfile.profile,E=escapeText\n if(!data)return '<p role=\"status\">Cargando pagos…</p>'\n const rows=data.payments, pending=data.renewals\n const received=rows.filter(p=>p.state==='confirmed'&&p.amountCents>0)\n const missing=received.filter(p=>!p.receiptNumber).length\n const debts=(state.studentMembership?.sales||[]).filter(s=>s.debtCents>0)\n const tabs=[['all','Todos',rows],['confirmed','Confirmados',received],['missing','Sin comprobante',received.filter(p=>!p.receiptNumber)],['pending','Pendientes',rows.filter(p=>p.state==='pending')],['rejected','Anulados y rechazados',rows.filter(p=>p.state==='rejected')]]\n const selected=tabs.find(t=>t[0]===data.filter)||tabs[0], list=selected[2]\n const pages=Math.max(1,Math.ceil(list.length/10)), page=Math.min(data.page||1,pages)\n return `<div class=\"pb-page sp-pay\">\n <div class=\"rb-summary\"><div><span>Total recibido</span><strong>${rbMoney(received.reduce((n,p)=>n+p.amountCents,0))}</strong></div><div><span>Por cobrar</span><strong>${rbMoney(debts.reduce((n,s)=>n+s.debtCents,0))}</strong></div><div><span>Sin comprobante</span><strong>${missing} ${missing===1?'pago':'pagos'}</strong></div></div>\n ${debts.map(s=>`<article class=\"sp-debt\"><div><strong>${E(s.plan)}</strong><small>${rbMoney(s.paidCents)} recibido de ${rbMoney(s.totalCents)} · Faltan ${rbMoney(s.debtCents)}</small></div><button type=\"button\" class=\"pb-btn pb-primary\" data-sale-profile=\"${E(s.id)}\">Registrar abono</button></article>`).join('')}\n ${pending.length?REQUESTS:''}\n <div class=\"sp-title\"><h2>Pagos y comprobantes</h2>${rows.length===100?'<small>Últimos 100 movimientos</small>':''}</div>\n <nav class=\"pb-tabs\" aria-label=\"Filtrar pagos del alumno\">${tabs.filter(([key,,items])=>items.length||key==='all'||key==='missing').map(([key,label,items])=>`<button type=\"button\" class=\"pb-btn\" data-sp-filter=\"${key}\" aria-pressed=\"${key===selected[0]}\">${label}<small>${items.length}</small></button>`).join('')}</nav>\n <div class=\"pb-table\" role=\"region\" aria-label=\"Pagos del alumno\" tabindex=\"0\"><table><thead><tr><th>Concepto</th><th>Fecha</th><th>Medio</th><th>Importe</th><th>Comprobante</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>\n ${list.slice((page-1)*10,page*10).map(p=>{\n const paid=p.state==='confirmed'&&p.amountCents>0,part=p.totalCents>p.amountCents\n return `<tr><td><strong>${E(p.description)}</strong><small>${part?'Abono':p.amountCents?'Pago':'Sin costo'}</small></td>\n <td data-pb-label=\"Fecha\">${p.paidOn?formatDate(p.paidOn):'—'}</td>\n <td data-pb-label=\"Medio\">${E(p.method||'—')}</td>\n <td data-pb-label=\"Importe\"><strong>${rbMoney(p.amountCents)}</strong></td>\n <td data-pb-label=\"Comprobante\">${p.receiptNumber?(p.receiptType==='boleta'?'Boleta ':'Factura ')+E(p.receiptNumber):paid?'<span class=\"pb-tag pb-tag-pending\">Sin comprobante</span>':'—'}</td>\n <td data-pb-label=\"Estado\"><span class=\"pb-tag pb-tag-${p.state==='confirmed'?'confirmed':'pending'}\">${p.state==='confirmed'?'Confirmado':p.state==='pending'?'Pendiente':p.voided?'Anulado':'Rechazado'}</span></td>\n <td data-pb-label=\"Acciones\">${paid?`<div class=\"pb-actions\"><button class=\"pb-btn ${p.receiptNumber?'':'pb-primary'}\" type=\"button\" data-sp-edit=\"${E(p.id)}\">${p.receiptNumber?'Editar número':'Registrar número'}</button>${p.receiptNumber?'':`<button type=\"button\" class=\"pb-btn rb-void\" data-sp-void=\"${E(p.id)}\">Anular pago</button>`}</div>`:p.state==='pending'?PENDING:'—'}</td></tr>`\n }).join('')||'<tr><td colspan=\"7\" class=\"pb-empty\">No hay pagos en esta vista.</td></tr>'}\n </tbody></table></div>\n ${pages>1?`<div class=\"pb-foot\"><button type=\"button\" class=\"pb-btn\" data-sp-page=\"${page-1}\" ${page===1?'disabled':''}>Anterior</button><span>${page} de ${pages}</span><button type=\"button\" class=\"pb-btn\" data-sp-page=\"${page+1}\" ${page===pages?'disabled':''}>Siguiente</button></div>`:''}\n ${state.rbDialog?.profileId===profile.id?rbDialog():''}</div>`\n}\nfunction profileReceipt(id){\n const p=state.studentPayments?.payments.find(x=>x.id===id)\n if(!p||p.state!=='confirmed'||!state.studentProfile)return\n const student=state.studentProfile.profile\n return {id,profileId:student.id,name:student.fullName,concept:p.description,day:p.paidOn,method:p.method,amountCents:p.amountCents,fiscalNumber:p.receiptNumber,fiscalType:p.receiptType}\n}\nroot.addEventListener('click',e=>{\n const b=e.target.closest('[data-sp-filter],[data-sp-page],[data-sp-edit]')\n if(!b||state.busy)return\n const d=state.studentPayments\n if(b.dataset.spEdit){\n  state.rbDialog=profileReceipt(b.dataset.spEdit)\n  render();root.querySelector('#rb-dialog')?.showModal();return\n }\n if(b.dataset.spFilter)d.filter=b.dataset.spFilter\n d.page=Number(b.dataset.spPage||1);render()\n})\n"
 app=app.slice(0,start)+panel.replace('REQUESTS',()=>'`'+requests+'`').replace('PENDING',()=>'`'+pending+'`')+app.slice(end)
 function change(a,b){
  if(!app.includes(a))throw Error(a)
  app=app.replace(a,()=>b)
 }
 change("'rbClose','rbVoid'","'rbClose','rbVoid','spVoid'")
 change('if(b.dataset.rbVoid){','if(b.dataset.rbVoid||b.dataset.spVoid){')
 change('const row=state.receiptBoard?.rows.find(x=>x.id===b.dataset.rbVoid)','const row=b.dataset.spVoid?profileReceipt(b.dataset.spVoid):state.receiptBoard?.rows.find(x=>x.id===b.dataset.rbVoid)')
 change("   try{await loadReceiptBoard()}catch{state.receiptBoard=null;",`   if(row.profileId){
    const id=row.profileId
    try{
     const [profile]=await Promise.all([request('/api/admin/student-profile?id='+encodeURIComponent(id)),loadStudentPayments(id),loadStudentMembership(id),loadStudentBookings(id)])
     if(state.studentProfile?.profile.id===id)state.studentProfile=profile
    }catch{state.error='Pago anulado. Vuelve a abrir la ficha para actualizarla.'}
   }else try{await loadReceiptBoard()}catch{state.receiptBoard=null;`)
 change("finally{state.busy=false;if(adminCurrentView()==='payments')render()}\n  return","finally{state.busy=false;if(row.profileId||adminCurrentView()==='payments')render()}\n  return")
 change("  if(adminCurrentView()==='payments'){try{await loadReceiptBoard()}",`  if(r.profileId&&state.studentProfile?.profile.id===r.profileId){
    try{await Promise.all([loadStudentPayments(r.profileId),loadStudentMembership(r.profileId,state.studentMembership?.page||1)])}
    catch{message+=' Recarga la ficha para ver el cambio.'}
    state.error=message;render()
  }else if(adminCurrentView()==='payments'){try{await loadReceiptBoard()}`)
 files['/web/app.mjs']=app
 files['/web/app.css']+=`
.sp-pay{container-type:inline-size;max-width:100%;min-width:0}
.sp-pay .rb-summary{margin-top:0;gap:12px}
.sp-pay .rb-summary div{padding:16px;border-radius:14px}
.sp-pay .rb-summary strong{font-size:1.3rem;margin-top:5px;font-variant-numeric:tabular-nums}
.sp-pay .rb-summary div:first-child strong{color:#087444}
.sp-pay .sp-title,.sp-pay .sp-debt{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px}
.sp-pay .sp-title h2{font:700 1.08rem Inter,system-ui;color:#142743;margin:20px 0 12px}
.sp-pay .sp-debt{background:#fff;border:1px solid #dbe5ef;border-left:4px solid #ff760c;border-radius:12px;padding:14px 16px;margin-bottom:10px;font-size:.9rem}
.sp-pay .sp-debt small{display:block;margin-top:5px;color:#536781;font-size:.8rem}
.sp-pay .pb-tabs{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}
.sp-pay .pb-actions{display:flex;flex-wrap:wrap;gap:5px}
.sp-pay .pb-actions .pb-btn{margin:0}
.sp-pay .pb-table td:first-child{max-width:230px;overflow-wrap:anywhere}
.sp-pay .pb-table td:nth-child(4){white-space:nowrap}
@container(max-width:850px){
.sp-pay .pb-table table{min-width:0}
.sp-pay .pb-table thead{display:none}
.sp-pay .pb-table :is(table,tbody,tr,td){display:block}
.sp-pay .pb-table tr{padding:12px;border-bottom:1px solid #dbe5ef}
.sp-pay .pb-table td{border:0;padding:5px 0}
.sp-pay .pb-table td:first-child{max-width:none}
.sp-pay .pb-table td[data-pb-label]{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.sp-pay .pb-table td[data-pb-label]:before{content:attr(data-pb-label);color:#536781;font-weight:600}
.sp-pay .pb-table td[data-pb-label="Acciones"]:before{display:none}
.sp-pay .rb-summary{gap:6px}
.sp-pay .rb-summary div{padding:10px 7px}
.sp-pay .rb-summary strong{font-size:1rem}
}
@container(max-width:480px){.sp-pay .rb-summary{grid-template-columns:1fr 1fr}.sp-pay .rb-summary div:last-child{grid-column:1/-1;display:flex;align-items:center;justify-content:space-between}.sp-pay .rb-summary div:last-child strong{margin:0}}
`
 m['api.mjs']=m['api.mjs'].replace('sale.received_cents,sale.price_cents-sale.discount_cents AS total_cents','EXISTS(SELECT 1 FROM payment_voids v WHERE v.payment_id=p.id) AS voided,sale.received_cents,sale.price_cents-sale.discount_cents AS total_cents').replace('description:x.description,totalCents:x.total_cents','description:x.description,voided:!!x.voided,totalCents:x.total_cents')
 m['staging.mjs']=staging.replace(raw,()=>JSON.stringify(files))
 return m
}
