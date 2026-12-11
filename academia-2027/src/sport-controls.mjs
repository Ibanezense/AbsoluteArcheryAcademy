export function createControl({date, location, distance, bow, series, notes}) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0,10) !== date) throw new Error('Indica una fecha válida.')
  if (!['Tiabaya','Umacollo'].includes(location) || !['Recurvo','Compuesto','Tradicional'].includes(bow)) throw new Error('Selecciona sede y modalidad.')
  if (!Number.isInteger(distance) || distance < 1 || distance > 100) throw new Error('Indica una distancia válida.')
  if (!Array.isArray(series) || ![6,12].includes(series.length) || series.some(n => !Number.isInteger(n) || n < 0 || n > 60)) throw new Error('Indica 6 o 12 tandas de 6 flechas, cada una entre 0 y 60 puntos.')
  return { id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`, date, location, distance, bow, arrows: series.length * 6, series: [...series], score: series.reduce((a,b) => a+b, 0), notes: String(notes || '').trim().slice(0,1000) }
}
export const equivalentControls = (controls, selected) => controls.filter(c => c.distance === selected.distance && c.arrows === selected.arrows && c.bow === selected.bow).sort((a,b) => b.date.localeCompare(a.date))

// Resumen agrupado por formato; se actualiza solo cuando cambian los controles.
export function summarizeControls(controls) {
  const groups = {}
  for (const c of controls) { const key = `${c.distance}|${c.arrows}|${c.bow}`; const g = groups[key] ||= { count:0, total:0, best:null, latest:null }; g.count++; g.total += c.score; if (!g.best || c.score > g.best.score) g.best = {score:c.score,date:c.date}; if (!g.latest || c.date > g.latest.date) g.latest = {score:c.score,date:c.date} }
  for (const [key, g] of Object.entries(groups)) { g.average = g.total / g.count; g.arrowAverage = g.average / Number(key.split('|')[1]) }
  return groups
}
