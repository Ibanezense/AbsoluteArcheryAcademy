'use client'

import { createContext, useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { supabase } from '@/lib/supabaseClient'
import { Modal } from '@/components/ui/Modal'

type Kind = 'membership' | 'intro'
type Receipt = { payment_kind: Kind; payment_id: string; receipt_type: 'boleta' | 'factura'; receipt_number: string }
type ReceiptContext = { receipts: Record<string, Receipt>; loading: boolean; error: string; refresh: () => Promise<void>; update: (receipt: Receipt) => void }
const Context = createContext<ReceiptContext | null>(null)
const key = (kind: Kind, id: string) => `${kind}:${id}`

export function FinanceReceiptsProvider({ children }: { children: ReactNode }) {
  const [receipts, setReceipts] = useState<Record<string, Receipt>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    setLoading(true); setError('')
    const result: Record<string, Receipt> = {}
    try {
      for (let offset = 0; ; offset += 500) {
        const { data, error: failure } = await supabase.rpc('admin_list_finance_receipts').range(offset, offset + 499)
        if (failure || !Array.isArray(data)) throw new Error(failure?.message || 'No se pudieron cargar los comprobantes.')
        for (const receipt of data as Receipt[]) result[key(receipt.payment_kind, receipt.payment_id)] = receipt
        if (data.length < 500) break
      }
      setReceipts(result)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'No se pudieron cargar los comprobantes.') }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  const update = (receipt: Receipt) => setReceipts(current => ({ ...current, [key(receipt.payment_kind, receipt.payment_id)]: receipt }))
  return <Context.Provider value={{ receipts, loading, error, refresh, update }}>{children}</Context.Provider>
}

export function FinanceReceipt({ paymentId, paymentKind, name }: { paymentId: string; paymentKind: Kind; name: string }) {
  const context = useContext(Context)
  const [open, setOpen] = useState(false)
  const [type, setType] = useState<'boleta' | 'factura'>('boleta')
  const [number, setNumber] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  if (!context) return null
  const receipt = context.receipts[key(paymentKind, paymentId)]
  function edit() { setType(receipt?.receipt_type || 'boleta'); setNumber(receipt?.receipt_number || ''); setError(''); setOpen(true) }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (saving || !number.trim()) return
    setSaving(true); setError('')
    try {
      const { error: failure } = await supabase.rpc('admin_save_finance_receipt', { p_payment_kind: paymentKind, p_payment_id: paymentId, p_receipt_type: type, p_receipt_number: number.trim() })
      if (failure) throw new Error(failure.message)
      context!.update({ payment_kind: paymentKind, payment_id: paymentId, receipt_type: type, receipt_number: number.trim() })
      setOpen(false)
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'No se pudo guardar el comprobante.') }
    finally { setSaving(false) }
  }
  if (context.loading) return <span className="text-xs text-slate-500">Cargando…</span>
  if (context.error) return <button type="button" onClick={() => void context.refresh()} className="text-xs text-rose-700 underline">No disponible · Reintentar</button>
  return <>
    <button type="button" onClick={edit} aria-label={`${receipt ? 'Editar' : 'Registrar'} comprobante de ${name}`} className={`min-h-11 text-left text-sm font-semibold underline ${receipt ? 'text-emerald-700' : 'text-amber-700'}`}>
      {receipt ? `${receipt.receipt_type === 'boleta' ? 'Boleta' : 'Factura'} ${receipt.receipt_number}` : 'Sin registrar · Agregar'}
    </button>
    {open && <Modal isOpen title={receipt ? 'Editar comprobante' : 'Registrar comprobante'} onClose={() => { if (!saving) setOpen(false) }}>
      <form onSubmit={save} className="space-y-4">
        <p className="text-sm text-slate-600">{name}</p>
        <label className="block text-sm font-semibold">Tipo<select className="input mt-1 w-full" value={type} onChange={event => setType(event.target.value as 'boleta' | 'factura')}><option value="boleta">Boleta</option><option value="factura">Factura</option></select></label>
        <label className="block text-sm font-semibold">Número de comprobante<input required maxLength={80} className="input mt-1 w-full" placeholder="Ej. B001-123" value={number} onChange={event => setNumber(event.target.value)} /></label>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <button type="submit" disabled={saving || !number.trim()} className="btn min-h-11">{saving ? 'Guardando…' : 'Guardar comprobante'}</button>
      </form>
    </Modal>}
  </>
}
