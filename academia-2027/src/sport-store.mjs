import {createControl} from './sport-controls.mjs'
export async function addSportControl(db,studentId,input) {
 const control=createControl(input)
 const student=await db.prepare('SELECT id FROM students WHERE id=?').bind(studentId).first()
 if(!student)return null
 await db.prepare('INSERT INTO sport_controls(id,student_id,control_date,location,distance,bow,arrows,series_json,score,notes) VALUES (?,?,?,?,?,?,?,?,?,?)').bind(control.id,studentId,control.date,control.location,control.distance,control.bow,control.arrows,JSON.stringify(control.series),control.score,control.notes).run()
 return control
}
export async function readSportControls(db,studentId) {
 const [controls,summaries,version]=await db.batch([
  db.prepare('SELECT id,control_date,location,distance,bow,arrows,series_json,score,notes FROM sport_controls WHERE student_id=? ORDER BY control_date DESC,id DESC LIMIT 100').bind(studentId),
  db.prepare('SELECT distance,bow,arrows,control_count,total_score,best_score FROM sport_summaries WHERE student_id=? ORDER BY distance,bow,arrows').bind(studentId),
  db.prepare('SELECT COALESCE((SELECT revision FROM sport_revisions WHERE student_id=?),0) AS revision').bind(studentId)
 ])
 return {cacheKey:studentId,revision:version.results[0].revision,controls:controls.results.map(r=>({id:r.id,date:r.control_date,location:r.location,distance:r.distance,bow:r.bow,arrows:r.arrows,series:JSON.parse(r.series_json),score:r.score,notes:r.notes})),summaries:summaries.results.map(r=>({distance:r.distance,bow:r.bow,arrows:r.arrows,count:r.control_count,average:r.total_score/r.control_count,best:r.best_score}))}
}

export async function readSportRevision(db,studentId){const row=await db.prepare('SELECT COALESCE((SELECT revision FROM sport_revisions WHERE student_id=?),0) AS revision').bind(studentId).first();return {cacheKey:studentId,revision:row.revision}}
