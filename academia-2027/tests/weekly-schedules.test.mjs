import test from 'node:test'
import assert from 'node:assert/strict'
import {planWeeklySchedules,plannedSessions} from '../src/weekly-schedules.mjs'

test('conserva los horarios activos por sede y convierte el domingo a cero',()=>{
 const schedules=planWeeklySchedules([{id:'a',location_id:'tiabaya',weekday:7,start_time:'10:00:00',end_time:'11:30:00',is_active:true,physical_capacity:null},{id:'b',location_id:'umacollo',weekday:3,start_time:'18:00:00',end_time:'19:00:00',is_active:true,physical_capacity:4},{id:'c',is_active:false}],{tiabaya:'total_targets'})
 assert.deepEqual(schedules.map(x=>[x.locationId,x.weekday,x.capacity]),[['tiabaya',0,500],['umacollo',3,4]])
})
test('genera solo horarios futuros en Lima y no crea turnos fuera de la configuración',()=>{
 const schedules=planWeeklySchedules([{id:'a',location_id:'t',weekday:4,start_time:'10:00:00',end_time:'11:30:00',is_active:true,physical_capacity:null}],{t:'total_targets'})
 const rows=plannedSessions(schedules,new Date('2026-12-17T15:00:00Z'),14)
 assert.deepEqual(rows.map(x=>x.date),['2026-12-24','2026-12-31'])
})
test('rechaza horas inválidas y horarios activos duplicados',()=>{
 const row={id:'a',location_id:'t',weekday:4,start_time:'10:00:00',end_time:'11:30:00',is_active:true,physical_capacity:null}
 assert.throws(()=>planWeeklySchedules([row,{...row,id:'b'}],{t:'total_targets'}),/duplicado/)
 assert.throws(()=>planWeeklySchedules([{...row,end_time:'09:00:00'}]),/inválido/)
 assert.throws(()=>planWeeklySchedules([row]),/aforo/)
})
