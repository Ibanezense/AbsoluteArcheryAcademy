import { purchase } from './class-account.mjs'

// Modelo de la vista local: el servidor deberá validar y registrar cada decisión de forma atómica.
export function processRenewal(account, request, decision, date) {
  if (!request || request.status !== 'pending') throw new Error('La solicitud ya fue procesada')
  if (decision === 'reject') return { account, request: { ...request, status: 'rejected' } }
  if (decision !== 'approve') throw new Error('Decisión inválida')
  return { account: purchase(account, { classes: request.classes, days: request.days, date }), request: { ...request, status: 'approved' } }
}
