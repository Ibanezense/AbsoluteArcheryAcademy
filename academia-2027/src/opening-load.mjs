import {limaDate} from './d1-operations.mjs'

// Solo construye filas de apertura. No crea cuentas, credenciales ni pagos.
export function openingRows(plan){
 const rows=[]
 const add=(table,keys,data)=>rows.push({table,keys,data})
 for(const x of plan.locations)add('locations',['id'],{id:x.id,name:x.name})
 for(const x of plan.students)add('students',['id'],{id:x.id,full_name:x.fullName,dni:x.dni,phone:x.phone,email:x.email,birth_date:x.birthDate,home_location_id:x.homeLocationId,bow_use:x.bowUse,is_active:x.isActive,account_access_blocked:x.accessBlocked,operational_status:x.operationalStatus,operational_status_reason:x.operationalStatusReason,operational_status_updated_at:x.operationalStatusUpdatedAt,is_country_club_member:x.countryClub,avatar_url:x.avatarUrl,medical_notes:x.medicalNotes})
 for(const x of plan.avatarAssets){add('student_avatar_assets',['student_id'],{student_id:x.studentId,content_type:x.contentType,text_length:x.textLength,sha256:x.sha256,chunk_count:x.chunks.length});x.chunks.forEach((content,index)=>add('student_avatar_chunks',['student_id','chunk_index'],{student_id:x.studentId,chunk_index:index,content}))}
 for(const x of plan.profiles)add('student_profile_details',['student_id'],{student_id:x.studentId,gender:x.gender,division:x.division,category:x.category,level:x.level,dominant_hand:x.dominantHand,distance_m:x.distanceM,bow_poundage:x.bowPoundage,guardian_name:x.guardianName,guardian_phone:x.guardianPhone,guardian_email:x.guardianEmail,guardian_dni:x.guardianDni})
 for(const x of plan.allowedLocations)add('student_allowed_locations',['student_id','location_id'],{student_id:x.studentId,location_id:x.locationId})
 for(const x of plan.accounts)add('class_accounts',['student_id'],{student_id:x.studentId,balance:x.balance,expires_on:x.expiresOn})
 for(const x of plan.accounts.filter(x=>x.reviewReason))add('opening_membership_reviews',['student_id'],{student_id:x.studentId,source_membership_ids:JSON.stringify(x.sourceMembershipIds),approved_balance:x.balance,adjustment:x.balanceAdjustment,expires_on:x.expiresOn,reason:x.reviewReason})
 for(const x of plan.plans)add('plans',['id'],{id:x.id,name:x.name,classes:x.classes,duration_days:x.durationDays,price_cents:x.priceCents,currency:x.currency,description:x.description,club_price_cents:x.clubPriceCents,weekly_class_target:x.weeklyClassTarget,active:x.active})
 for(const x of plan.distances)add('distance_capacity',['location_id','distance_m'],{location_id:x.locationId,distance_m:x.distanceM,target_count:x.targetCount})
 for(const x of plan.siteSettings){add('location_equipment_limits',['location_id'],{location_id:x.locationId,shared_bows:x.sharedBows,physical_limit:x.physicalLimit,capacity_mode:x.capacityMode});for(const d of x.weekdayBows)add('location_weekday_bows',['location_id','weekday'],{location_id:x.locationId,weekday:d.weekday,shared_bows:d.sharedBows})}
 for(const x of plan.sessions)add('class_sessions',['id'],{id:x.id,location_id:x.locationId,session_date:x.date,starts_at:x.startsAt,ends_at:x.endsAt,capacity:x.capacity,status:'open'})
 for(const x of plan.bookings)add('bookings',['id'],{id:x.id,student_id:x.studentId,session_id:x.sessionId,distance_m:x.distanceM,equipment_use:x.equipmentUse,status:'reserved'})
 return rows
}
function lookup(db,row){const cols=Object.keys(row.data),match=cols.map(c=>`${c} IS ?`).join(' AND '),where=row.keys.map(c=>`${c} IS ?`).join(' AND ');return db.prepare(`SELECT CASE WHEN ${match} THEN 1 ELSE 0 END AS same FROM ${row.table} WHERE ${where}`).bind(...cols.map(c=>row.data[c]??null),...row.keys.map(c=>row.data[c]))}
function insertion(db,row){const cols=Object.keys(row.data);return db.prepare(`INSERT INTO ${row.table} (${cols.join(',')}) VALUES (${cols.map(()=>'?').join(',')})`).bind(...cols.map(c=>row.data[c]??null))}

// La base debe estar aislada y sin otro escritor. Comprueba todos los conflictos
// antes de escribir; los lotes individuales son atómicos y se pueden reanudar.
export async function importOpeningPlan(db,plan,now=new Date()){
 if(!(now instanceof Date)||!Number.isFinite(now.getTime())||limaDate(now)!==plan.cutoffDate||plan.earliestBookingAt&&Date.parse(plan.earliestBookingAt)<=now.getTime())throw new Error('El corte o una reserva pasó; recalcular antes de cargar')
 const rows=openingRows(plan),missing=[]
 for(let i=0;i<rows.length;i+=50){const batch=rows.slice(i,i+50),results=await db.batch(batch.map(r=>lookup(db,r)));for(let j=0;j<batch.length;j++){const found=results[j].results;if(found.length&&found[0].same!==1)throw new Error(`Existe un conflicto en ${batch[j].table}`);if(!found.length)missing.push(batch[j])}}
 for(let i=0;i<missing.length;i+=50)await db.batch(missing.slice(i,i+50).map(r=>insertion(db,r)))
 for(let i=0;i<rows.length;i+=50){const batch=rows.slice(i,i+50),results=await db.batch(batch.map(r=>lookup(db,r)));if(results.some(r=>r.results.length!==1||r.results[0].same!==1))throw new Error('Conciliación de carga incompleta')}
 return {rows:rows.length,inserted:missing.length}
}
