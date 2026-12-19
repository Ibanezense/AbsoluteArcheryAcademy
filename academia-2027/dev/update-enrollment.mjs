// Apply to the current Cloudflare module bundle, which includes the five-step wizard's predecessor.
export function updateEnrollment(modules) {
  function classifyEnrollment(v, today) {
    const age = Number(today.slice(0,4)) - Number(v.birthDate?.slice(0,4))
    const category = !v.birthDate || v.birthDate > today || !Number.isInteger(age) || age < 0 ? ''
      : age < 10 ? 'U10' : age < 13 ? 'U13' : age < 15 ? 'U15' : age < 18 ? 'U18'
      : age < 21 ? 'U21' : age < 50 ? 'Mayores' : 'Senior'
    const division = category && v.bowType && v.gender ? [v.bowType, category, v.gender].join(' ') : ''
    return { category, division }
  }
  const staging = modules['staging.mjs']
  const raw = staging.split('const files=')[1].split(';\nexport default')[0]
  const files = JSON.parse(raw)
  const app = files['/web/app.mjs']
  const start = app.indexOf('const enrollmentSteps=')
  const end = app.indexOf('function studentsPanel()', start)
  if (start < 0 || end < start) throw Error('Enrollment wizard missing')
  let part = app.slice(start, end)
  function cut(source, from, until, replacement='') {
    const i=source.indexOf(from), j=source.indexOf(until,i+from.length)
    if(i<0 || j<0) throw Error('Missing section '+from)
    return source.slice(0,i)+replacement+source.slice(j)
  }
  part = part.replace("'Membresía','Pago',",'').replace(/const enrollmentMethods=.*\n/,'')
    .replace('plans:[],plansUnavailable:false,','').replace('const d=state.enrollmentDraft;state.enrollmentOpen','state.enrollmentOpen')
  part = cut(part," try{const {plans}=", "\n}\nfunction focusEnrollment")
  part = cut(part,'function enrollmentSelection','function enrollmentPayload')
  part = part.replace(/,\{p,confirmed,expiration\}=enrollmentSelection\(d\)/g,'')
    .replace(',max=plusDays(today,3649)','')
  part = cut(part,'planId:p?.id','createAccess:v.createAccess')
  part = cut(part,' const cash=', ' const title=')
  part = cut(part,"'Membresía inicial'","'Acceso PWA")
  part = cut(part,"'El tipo de arco permite","'Cada alumno", "'La categoría depende de la edad que cumple este año. Para obtener la división indica fecha de nacimiento, modalidad y género.',")
  part = part.replace("const input=(k,label", "Object.assign(v,classifyEnrollment(v,today));\n const input=(k,label")
  part = cut(part,"${input('bowType'", "${input('distanceM'",
    "${select('bowType','Modalidad o tipo de arco',[['','Sin indicar'],['Recurvo','Recurvo'],['Compuesto','Compuesto'],['Raso','Raso']])}${select('gender','Género',[['','Sin indicar'],['damas','Damas'],['varones','Varones']])}${input('category','Categoría','readonly placeholder=\"Falta fecha de nacimiento\"')}${input('division','División','readonly placeholder=\"Por completar\"')}")
  part = cut(part,"${input('category','Categoría','maxlength", "${select('dominantHand'")
  part = cut(part,' if(step===4)fields=', ' if(step===6)fields=').replace('step===6','step===4').replaceAll('step<6','step<4')
  part = cut(part,'<div><dt>Membresía','</dl>', '<div><dt>Categoría</dt><dd>${E(v.category||"Sin indicar")}</dd></div><div><dt>División</dt><dd>${E(v.division||"Sin indicar")}</dd></div>')
  part = cut(part,"<p>${r.membershipStatus","\n  ${r.accessCode")
  part = cut(part," if(e.name==='planId'", "\n})",`
 Object.assign(d.values,classifyEnrollment(d.values,limaToday()))
 for(const key of ['category','division']){
   const field=e.form.elements.namedItem(key)
   if(field)field.value=d.values[key]
 }`)
  part = cut(part," if(d.values.paymentStatus", " state.busy=true;")
  if(/planId|paymentStatus|membershipStatus|enrollmentSelection|step<6|Membresía/.test(part))throw Error('Unexpected enrollment references')
  const helper = classifyEnrollment.toString()+'\n'
  files['/web/app.mjs'] = app.slice(0,start)+helper+part+app.slice(end)
  files['/web/app.css']=files['/web/app.css'].replace('.onboard-steps{display:grid;grid-template-columns:repeat(7,','.onboard-steps{display:grid;grid-template-columns:repeat(5,')
  let api=modules['api.mjs']
  api = cut(api,'      if(enrollment!==undefined&&(!enrollment', "      const required=['birthDate','bowUse'",`      if(enrollment!==undefined&&(!enrollment||Object.keys(enrollment).sort().join(',')!=='createAccess,operationId'||typeof enrollment.operationId!=='string'||!uuid.test(enrollment.operationId)||typeof enrollment.createAccess!=='boolean'))
       return json({error:'Actualiza la página y registra la membresía desde Membresías.'},400)
`)
  api=api.replace('      const id=enrollment?.operationId',`      Object.assign(b,classifyEnrollment({...b,birthDate},today))
      const id=enrollment?.operationId`)
  api=cut(api,'      const plan=enrollment?.planId','      for(let attempt=')
  const mark=api.indexOf('if(b.trialId)operations.push')
  if(mark<0)throw Error('Trial conversion missing')
  api=api.slice(0,mark)+cut(api.slice(mark),'      if(plan){','      const accessCode=enrollment')
  api=api.replace("membershipStatus:plan?(enrollment.method?'approved':'pending'):null,",'')
  modules['api.mjs']=helper+api
  modules['staging.mjs']=staging.replace(raw,()=>JSON.stringify(files))
  return modules
}
