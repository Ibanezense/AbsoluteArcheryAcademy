import test from 'node:test'
import assert from 'node:assert/strict'
import {loadProgressCache,saveProgressCache} from '../web/progress-cache.mjs'
function storage(){const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}}
test('caché conserva resultados por alumno y versión sin guardar observaciones privadas',()=>{
 const store=storage(),original={cacheKey:'a',revision:1,summaries:[{count:1,average:300}],controls:[{id:'c',score:300,notes:'observación privada',series:[50,50,50,50,50,50]}]};saveProgressCache(store,original)
 const cached=loadProgressCache(store,'a',1);assert.equal(cached.controls[0].score,300);assert.equal(cached.controls[0].notes,null);assert.equal(loadProgressCache(store,'a',2),null);assert.equal(loadProgressCache(store,'b',1),null)
})
test('caché corrupta o inaccesible no impide cargar la aplicación',()=>{
 const store={getItem(){throw new Error('blocked')},setItem(){throw new Error('blocked')}};assert.equal(loadProgressCache(store,'a',1),null);assert.doesNotThrow(()=>saveProgressCache(store,{cacheKey:'a',revision:1,controls:[],summaries:[]}))
})
