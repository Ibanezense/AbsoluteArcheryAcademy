import test from 'node:test'
import assert from 'node:assert/strict'
import { createControl, equivalentControls, summarizeControls } from '../src/sport-controls.mjs'
const input = {date:'2026-12-07',location:'Tiabaya',distance:18,bow:'Recurvo',series:[56,58,57,56,57,58],notes:'Progreso'}
test('calcula el total de las series sin aceptar puntuaciones imposibles', () => {
  const control = createControl(input)
  assert.equal(control.score,342)
  assert.throws(() => createControl({...input, series:[56,58,57,56,57,61]}))
  assert.throws(() => createControl({...input, date:'2026-02-30'}))
})
test('compara solo controles de la misma distancia, modalidad y cantidad de flechas', () => {
  const base = createControl(input)
  assert.equal(equivalentControls([base, {...base,distance:30}, {...base,bow:'Compuesto'}, {...base,arrows:72}],base).length,1)
})

test('acepta 72 flechas, rechaza otros formatos y agrupa resúmenes', () => {
 const a = createControl(input), b = createControl({...input, series:Array(12).fill(50)})
 assert.equal(b.arrows,72); assert.equal(b.score,600)
 assert.throws(() => createControl({...input,series:Array(5).fill(50)}))
 const summaries=summarizeControls([a,b]); assert.equal(summaries['18|36|Recurvo'].count,1); assert.equal(summaries['18|72|Recurvo'].average,600)
})
