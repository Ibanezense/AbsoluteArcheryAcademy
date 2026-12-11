const encoder = new TextEncoder()
const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 5
const SESSION_MS = 12 * 60 * 60 * 1000
const hex = bytes => Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')
const sha256 = async value => hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)))
function validateSecret(secret) { if (typeof secret !== 'string' || encoder.encode(secret).length < 32) throw new Error('Configuración de acceso inválida') }
async function keyedDigest(value,secret) {
  validateSecret(secret)
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(value)))
}
function normalizedCode(code) {return typeof code==='string'?code.trim().toUpperCase():''}
export async function codeDigest(code,secret) {
  const normalized=normalizedCode(code)
  if (!/^[A-Z0-9]{6,8}$/.test(normalized)) throw new Error('Acceso no válido')
  return keyedDigest(`code:${normalized}`,secret)
}
function validTime(now) {const n=now instanceof Date?now.getTime():NaN;if (!Number.isFinite(n)) throw new Error('Fecha inválida');return n}
export async function login(db,{code,ip,secret,now=new Date()}) {
  validateSecret(secret)
  const timestamp=validTime(now)
  if (typeof ip!=='string'||!ip.trim()||ip.length>128) throw new Error('Acceso no disponible')
  const normalized=normalizedCode(code)
  if (!/^[A-Z0-9]{6,8}$/.test(normalized)) throw new Error('Acceso no válido')
  const [codeHash,ipHash]=await Promise.all([codeDigest(normalized,secret),keyedDigest(`ip:${ip}`,secret)])
  const bucketSql=`INSERT INTO auth_limits(bucket_key,window_start,attempts) VALUES (?,?,1)
    ON CONFLICT(bucket_key) DO UPDATE SET
    attempts=CASE WHEN excluded.window_start >= auth_limits.window_start + ? THEN 1 ELSE auth_limits.attempts+1 END,
    window_start=CASE WHEN excluded.window_start >= auth_limits.window_start + ? THEN excluded.window_start ELSE auth_limits.window_start END
    RETURNING attempts`
  const result=await db.batch([`ip:${ipHash}`,`code:${codeHash}`,'global:login'].map(key=>db.prepare(bucketSql).bind(key,timestamp,WINDOW_MS,WINDOW_MS)))
  if (result.some((item,index)=>!item.results?.[0]||item.results[0].attempts>(index===2?30:MAX_ATTEMPTS))) throw new Error('Demasiados intentos')
  const account=await db.prepare("SELECT a.id,a.role,a.student_id FROM access_accounts a WHERE a.code_digest=? AND a.active=1 AND (a.role='admin' OR EXISTS(SELECT 1 FROM students s WHERE s.id=a.student_id AND s.account_access_blocked=0))").bind(codeHash).first()
  if (!account) throw new Error('Acceso no válido')
  const token=hex(crypto.getRandomValues(new Uint8Array(32))), hash=await sha256(token)
  const created=await db.prepare("INSERT INTO auth_sessions(token_hash,account_id,created_at,expires_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM access_accounts a WHERE a.id=? AND a.active=1 AND a.code_digest=? AND (a.role='admin' OR EXISTS(SELECT 1 FROM students s WHERE s.id=a.student_id AND s.account_access_blocked=0)))").bind(hash,account.id,timestamp,timestamp+SESSION_MS,account.id,codeHash).run();if(created.meta.changes!==1)throw new Error('Acceso no válido')
  return {role:account.role,cookie:`academy_session=${token}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_MS/1000}`}
}
function sessionToken(cookieHeader) {
  if (typeof cookieHeader!=='string' || cookieHeader.length>4096) return null
  const matches=cookieHeader.split(';').map(part=>part.trim()).filter(part=>part.startsWith('academy_session='))
  if(matches.length!==1)return null
  const token=matches[0].slice('academy_session='.length)
  return /^[a-f0-9]{64}$/.test(token)?token:null
}
export async function authenticate(db,cookieHeader,now=new Date()) {
  const token=sessionToken(cookieHeader);if(!token)return null
  const timestamp=validTime(now), hash=await sha256(token)
  const account=await db.prepare(`SELECT a.id,a.role,a.student_id FROM auth_sessions s
    JOIN access_accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.revoked_at IS NULL
    AND s.expires_at>? AND s.created_at<=? AND a.active=1 AND (a.role='admin' OR EXISTS(SELECT 1 FROM students st WHERE st.id=a.student_id AND st.account_access_blocked=0))`).bind(hash,timestamp,timestamp).first()
  return account ? {id:account.id,role:account.role,studentId:account.student_id}:null
}
export async function logout(db,cookieHeader,now=new Date()) {
  const token=sessionToken(cookieHeader)
  if(token) await db.prepare('UPDATE auth_sessions SET revoked_at=? WHERE token_hash=? AND revoked_at IS NULL').bind(validTime(now),await sha256(token)).run()
  return 'academy_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0'
}

export async function setStudentAccessBlocked(db,studentId,blocked,adminId,now=new Date()){
 const timestamp=validTime(now)
 const results=await db.batch([
  db.prepare('UPDATE students SET account_access_blocked=? WHERE id=? RETURNING id').bind(blocked?1:0,studentId),
  db.prepare("UPDATE auth_sessions SET revoked_at=? WHERE ?=1 AND revoked_at IS NULL AND account_id IN (SELECT id FROM access_accounts WHERE student_id=? AND role='student')").bind(timestamp,blocked?1:0,studentId),
  db.prepare('INSERT INTO student_access_audit(id,student_id,admin_account_id,blocked,changed_at) SELECT ?,id,?,?,? FROM students WHERE id=?').bind(crypto.randomUUID(),adminId,blocked?1:0,timestamp,studentId)
 ])
 return !!results[0].results?.length
}


export async function provisionStudentAccess(db,studentId,secret){
 validateSecret(secret);if(typeof studentId!=='string'||!studentId.trim()||studentId.length>128)throw new Error('Alumno inválido')
 const student=await db.prepare('SELECT id FROM students WHERE id=?').bind(studentId).first();if(!student)throw new Error('Alumno no encontrado')
 const existing=await db.prepare('SELECT id FROM access_accounts WHERE student_id=?').bind(studentId).first();if(existing)throw new Error('El alumno ya tiene una cuenta')
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';for(let attempt=0;attempt<5;attempt++){const bytes=crypto.getRandomValues(new Uint8Array(8)),code=Array.from(bytes,x=>alphabet[x&31]).join(''),digest=await codeDigest(code,secret);try{await db.prepare("INSERT INTO access_accounts(id,role,student_id,code_digest) VALUES (?,'student',?,?)").bind(crypto.randomUUID(),studentId,digest).run();return code}catch(error){if(/UNIQUE constraint failed: access_accounts.student_id/.test(String(error)))throw new Error('El alumno ya tiene una cuenta');if(!/UNIQUE constraint failed: access_accounts.code_digest/.test(String(error)))throw error}}
 throw new Error('No se pudo crear el acceso')
}


export async function resetStudentAccess(db,studentId,secret,now=new Date()){
 validateSecret(secret);const timestamp=validTime(now)
 if(typeof studentId!=='string'||!studentId.trim()||studentId.length>128)throw new Error('Alumno inválido')
 const account=await db.prepare("SELECT id,code_digest FROM access_accounts WHERE student_id=? AND role='student' AND active=1").bind(studentId).first();if(!account)throw new Error('No hay un acceso activo')
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
 for(let attempt=0;attempt<5;attempt++){
  const bytes=crypto.getRandomValues(new Uint8Array(8)),code=Array.from(bytes,x=>alphabet[x&31]).join(''),digest=await codeDigest(code,secret);if(digest===account.code_digest)continue
  try{const [updated]=await db.batch([
   db.prepare("UPDATE access_accounts SET code_digest=? WHERE id=? AND student_id=? AND active=1 AND code_digest=? RETURNING id").bind(digest,account.id,studentId,account.code_digest),
   db.prepare("UPDATE auth_sessions SET revoked_at=? WHERE account_id=? AND revoked_at IS NULL AND EXISTS(SELECT 1 FROM access_accounts WHERE id=? AND code_digest=?)").bind(timestamp,account.id,account.id,digest)
  ]);if(!updated.results?.length)throw new Error('El acceso cambió; actualiza la ficha');return code
  }catch(error){if(!/UNIQUE constraint failed: access_accounts.code_digest/.test(String(error)))throw error}
 }
 throw new Error('No se pudo crear el acceso')
}
