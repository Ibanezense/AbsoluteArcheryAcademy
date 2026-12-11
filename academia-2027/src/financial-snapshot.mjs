// Revisión de pagos de origen; no escribe ni transforma estados a pagos confirmados.
export function reviewFinancialSnapshot(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.payments) || !Array.isArray(snapshot.receipts)) return {ok:false,errors:['Faltan listas de pagos o comprobantes']}
  const errors=[],warnings=[],payments=new Map(),receiptKeys=new Set(),counts={membership:{paid:0,pending:0,waived:0},intro:{paid:0,pending:0,not_applicable:0}},totals={paidPenCents:0,paidCurrencyUnspecifiedCents:0}
  const amountCents=value=>{if(typeof value!=='string'||!/^\d+(?:\.\d{1,2})?$/.test(value))return null;const [whole,fraction='']=value.split('.');const cents=Number(whole)*100+Number(fraction.padEnd(2,'0'));return Number.isSafeInteger(cents)?cents:null}
  const isTime=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value))
  for(const p of snapshot.payments){
    if(!p||!['membership','intro'].includes(p.kind)||typeof p.id!=='string'||!p.id.trim()){errors.push('Pago con identificador o tipo inválido');continue}
    const key=`${p.kind}:${p.id}`;if(payments.has(key)){errors.push(`Pago duplicado ${key}`);continue}payments.set(key,p)
    const cents=amountCents(p.amount),validStatuses=p.kind==='membership'?['paid','pending','waived']:['paid','pending','not_applicable']
    if(cents===null)errors.push(`Pago ${key}: importe inválido`)
    if(!validStatuses.includes(p.status)){errors.push(`Pago ${key}: estado desconocido`);continue}
    counts[p.kind][p.status]++
    if(p.kind==='membership'&&(typeof p.studentId!=='string'||!p.studentId.trim()))errors.push(`Pago ${key}: alumno ausente`)
    if(p.kind==='intro'&&(typeof p.introClientId!=='string'||!p.introClientId.trim()))errors.push(`Pago ${key}: interesado ausente`)
    if(p.paidAt!==null&&p.paidAt!==undefined&&!isTime(p.paidAt))errors.push(`Pago ${key}: fecha inválida`)
    if(p.status==='paid'&&!isTime(p.paidAt))errors.push(`Pago ${key}: falta fecha de pago`)
    if(p.status==='pending'&&p.paidAt)warnings.push(`Pago ${key}: fecha registrada con estado pendiente; verificar`)
    if(p.currency!==null&&p.currency!==undefined&&p.currency!=='PEN')errors.push(`Pago ${key}: moneda requiere revisión`)
    if(p.status==='paid'&&cents!==null){if(p.currency==='PEN')totals.paidPenCents+=cents;else{totals.paidCurrencyUnspecifiedCents+=cents;warnings.push(`Pago ${key}: moneda no registrada`)}}
  }
  for(const receipt of snapshot.receipts){
    if(!receipt||!['membership','intro'].includes(receipt.kind)||typeof receipt.paymentId!=='string'||!receipt.paymentId.trim()){errors.push('Comprobante con referencia inválida');continue}
    const key=`${receipt.kind}:${receipt.paymentId}`;if(receiptKeys.has(key))errors.push(`Comprobante duplicado ${key}`);receiptKeys.add(key)
    if(!payments.has(key))errors.push(`Comprobante ${key}: pago no encontrado`)
    if(!['boleta','factura'].includes(receipt.type)||typeof receipt.number!=='string'||!receipt.number.trim()||receipt.number.trim().length>80)errors.push(`Comprobante ${key}: tipo o número inválido`)
  }
  return {ok:errors.length===0,errors,warnings,counts,totals,receiptCount:receiptKeys.size}
}
