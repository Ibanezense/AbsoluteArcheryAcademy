// Applied to the live module bundle after payment-voids.sql.
export function updatePayments(m) {
 const staging=m['staging.mjs']
 const raw=staging.split('const files=')[1].split(';\nexport default')[0]
 const files=JSON.parse(raw)
 const replace=(source,from,to)=>{
   if(!source.includes(from))throw Error('Missing '+from)
   return source.replace(from,()=>to)
 }
 let api=m['api.mjs']
 api=replace(api,"    if(path==='/api/admin/finance/overview'",`    if(path==='/api/admin/finance/void' && request.method==='POST'){
      if(principal.role!=='admin')return json({error:'Acceso denegado'},403)
      let b;try{b=await bodyJson(request)}catch{return json({error:'Solicitud inválida'},400)}
      if(!b||typeof b.paymentId!=='string'||!b.paymentId||b.paymentId.length>150||typeof b.reason!=='string'||!b.reason.trim()||b.reason.length>180||!Number.isSafeInteger(b.amountCents)||b.amountCents<=0)return json({error:'Revisa el pago y el motivo.'},400)
      try{
        await env.DB.prepare('INSERT INTO payment_voids(payment_id,actor,reason,amount_cents) VALUES(?,?,?,?)').bind(b.paymentId,principal.id,b.reason.trim(),b.amountCents).run()
        return json({voided:true})
      }catch(e){
        const message=String(e)
        if(message.includes('void_used'))return json({error:'Ya se usaron clases de esta membresía. Se conservó el pago.'},409)
        if(message.includes('void_dependencies'))return json({error:'Revisa las reservas, los cambios de saldo y las renovaciones posteriores antes de revertir esta membresía.'},409)
        if(/void_invalid|UNIQUE constraint/.test(message))return json({error:'El pago cambió, ya se anuló o tiene comprobante. Actualiza la lista.'},409)
        throw e
      }
    }
    if(path==='/api/admin/finance/overview'`)
 api=replace(api,'return json(await readFinanceOverview(env.DB,b,limaDate(now)))',`const incomePage=Number(url.searchParams.get('incomePage')||1)
      if(!Number.isSafeInteger(incomePage)||incomePage<1||incomePage>99999)return json({error:'Página inválida'},400)
      const [overview,income]=await Promise.all([readFinanceOverview(env.DB,b,limaDate(now)),readReceipts(env.DB,{from:b.from,to:new Date(Date.parse(b.until)-86400000).toISOString().slice(0,10),site:b.site,q:'',page:incomePage,view:'all'})])
      return json({...overview,income})`)
 m['api.mjs']=api
 m['receipt-board.mjs']=replace(m['receipt-board.mjs'],"OR site_id=?)","OR coalesce(site_id,'__general')=?)")
 m['finance-store.mjs']=replace(m['finance-store.mjs'],"FROM trial_classes t`","FROM trial_classes t WHERE t.amount_cents>0`").replace('receipt_number=? WHERE id=?"','receipt_number=? WHERE id=? AND amount_cents>0"')
 let app=files['/web/app.mjs']
 app=replace(app,"'rbView','rbPage','rbEdit','rbClose'","'rbView','rbPage','rbEdit','rbClose','rbVoid'")
 app=replace(app,' const r=state.receiptBoard?.rows.find(x=>x.id===b.dataset.rbEdit)',` if(b.dataset.rbVoid){
  const row=state.receiptBoard?.rows.find(x=>x.id===b.dataset.rbVoid)
  if(!row||row.fiscalNumber)return
  const info=row.id.startsWith('trial:')?'La reserva y su asistencia se mantienen.':'Si es el último pago se revierte la membresía sin uso. Si quedan abonos, aumenta el saldo por cobrar.'
  const reason=window.prompt('¿Anular '+rbMoney(row.amountCents)+' de '+row.name+'?\\n'+row.concept+' · '+formatDate(row.day)+' · '+row.method+'\\n'+info+' No se devuelve dinero automáticamente.\\nMotivo de anulación (máximo 180 caracteres)')
  if(reason===null)return
  if(!reason.trim()||reason.length>180){state.error='Indica un motivo de 1 a 180 caracteres.';render();return}
  state.busy=true
  try{
   await post('/api/admin/finance/void',{paymentId:row.id,amountCents:row.amountCents,reason})
   state.financeOverview=null
   state.error='Pago anulado.'
   try{await loadReceiptBoard()}catch{state.receiptBoard=null;state.error='Pago anulado. Recarga para actualizar la lista.'}
  }catch(err){state.error=err.message}
  finally{state.busy=false;if(adminCurrentView()==='payments')render()}
  return
 }
 const r=state.receiptBoard?.rows.find(x=>x.id===b.dataset.rbEdit)`)
 app=replace(app,"'Registrar número'}</button></td>","'Registrar número'}</button>\${r.fiscalNumber?'<small>Comprobante registrado</small>':'<button class=\"pb-btn rb-void\" type=\"button\" data-rb-void=\"'+E(r.id)+'\">Anular pago</button>'}</td>")
 app=replace(app,"['Cobrado efectivo',tot?.collected,'Membresías y clases de prueba'","['Total cobrado',tot?.collected,'Membresías '+finMoney(tot?.membership)+' · Pruebas '+finMoney(tot?.trial)")
 app=replace(app,' <div class="fin-grid"><article class="fin-card"><h2>Resumen por sede',` <article class="fin-card"><h2>Ingresos del mes</h2>
 <div class="fin-scroll"><table><thead><tr><th>Fecha de pago</th><th>Alumno o participante</th><th>Concepto</th><th>Sede</th><th>Medio</th><th>Importe</th></tr></thead>
 <tbody>\${d?.income?.rows.map(r=>\`<tr><td>\${formatDate(r.day)}</td><th scope="row">\${escapeText(r.name)}</th><td>\${escapeText(r.concept)}\${r.detail==='Pago'?'':' · '+escapeText(r.detail)}</td><td>\${escapeText(r.site||'General')}</td><td>\${escapeText(r.method)}</td><td>\${finMoney(r.amountCents)}</td></tr>\`).join('')||'<tr><td colspan="6">Sin ingresos para este período y sede.</td></tr>'}</tbody></table></div>
 \${d?.income?.pages>1?\`<div class="fin-pager"><button type="button" data-income-page="\${d.income.page-1}" \${d.income.page<=1?'disabled':''}>Anterior</button><span>Página \${d.income.page} de \${d.income.pages}</span><button type="button" data-income-page="\${d.income.page+1}" \${d.income.page>=d.income.pages?'disabled':''}>Siguiente</button></div>\`:''}</article>
 <div class="fin-grid"><article class="fin-card"><h2>Resumen por sede`)
 app=replace(app,"site=state.finSite||'',page=1){","site=state.finSite||'',page=1,incomePage=1){")
 app=replace(app,'new URLSearchParams({month,site,page})','new URLSearchParams({month,site,page,incomePage})')
 app=replace(app,'[data-fin-close],[data-fin-page]','[data-fin-close],[data-fin-page],[data-income-page]')
 app=replace(app,'loadFinanceOverview(undefined,undefined,Number(b.dataset.finPage))','loadFinanceOverview(undefined,undefined,Number(b.dataset.finPage||state.financeOverview.page),Number(b.dataset.incomePage||state.financeOverview.income.page))')
 files['/web/app.mjs']=app
 files['/web/app.css']+='\n.pb-page .rb-void{color:#ad2431;border-color:#f2b8bc;background:white;margin:4px 0 4px 4px}.pb-page .rb-void:hover{background:#fff1f2}'
 m['staging.mjs']=staging.replace(raw,()=>JSON.stringify(files))
 return m
}
