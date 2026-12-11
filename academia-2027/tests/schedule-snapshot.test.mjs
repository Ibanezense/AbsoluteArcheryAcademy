import test from 'node:test'
import assert from 'node:assert/strict'
import {reviewScheduleSnapshot} from '../src/schedule-snapshot.mjs'
const fixture=()=>({locations:[{id:'l',name:'Sede',timezone:'America/Lima'}],sessions:[{id:'s',locationId:'l',status:'scheduled',startAt:'2027-01-01T15:00:00Z',endAt:'2027-01-01T16:00:00Z',capacity:6}],distanceAllocations:[{sessionId:'s',distanceM:18,targets:2,slotCapacity:8}],bookings:[{id:'b',sessionId:'s',distanceM:18,bowUsage:'shared_inventory'}],academyBows:[]})
test('acepta una sesión coherente con distancia y reserva',()=>assert.equal(reviewScheduleSnapshot(fixture()).ok,true))
test('detiene capacidades no representables y cambios por sesión',()=>{const x=fixture();x.distanceAllocations[0].slotCapacity=4;let r=reviewScheduleSnapshot(x);assert.equal(r.ok,false);assert.match(r.errors.join(' '),/cuatro por paca/);x.distanceAllocations[0].slotCapacity=8;x.sessions.push({...x.sessions[0],id:'s2'});x.distanceAllocations.push({sessionId:'s2',distanceM:18,targets:1,slotCapacity:4});r=reviewScheduleSnapshot(x);assert.equal(r.ok,false);assert.match(r.errors.join(' '),/cambia entre sesiones/)})
test('avisa que arcos compartidos globales no determinan sede',()=>{const x=fixture();x.academyBows.push({poolType:'shared',status:'active'});assert.match(reviewScheduleSnapshot(x).warnings.join(' '),/no tienen sede/)})
