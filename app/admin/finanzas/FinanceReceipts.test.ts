// @vitest-environment jsdom
import { createElement } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/supabaseClient', () => ({ supabase: { rpc: mocks.rpc } }))
vi.mock('@/components/ui/Modal', () => ({ Modal: ({ children }: { children: unknown }) => children }))
import { FinanceReceipt, FinanceReceiptsProvider } from './FinanceReceipts'

afterEach(() => { cleanup(); mocks.rpc.mockReset() })

it('saves a type and number and shows the saved receipt', async () => {
  mocks.rpc.mockImplementation((name: string) => name === 'admin_list_finance_receipts'
    ? { range: async () => ({ data: [], error: null }) }
    : Promise.resolve({ error: null }))
  render(createElement(FinanceReceiptsProvider, null, createElement(FinanceReceipt, { paymentId: 'p1', paymentKind: 'intro', name: 'Alumno' })))
  fireEvent.click(await screen.findByRole('button', { name: 'Registrar comprobante de Alumno' }))
  fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'factura' } })
  fireEvent.change(screen.getByLabelText('Número de comprobante'), { target: { value: 'F001-123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar comprobante' }))
  await screen.findByText('Factura F001-123')
  expect(mocks.rpc).toHaveBeenCalledWith('admin_save_finance_receipt', { p_payment_kind: 'intro', p_payment_id: 'p1', p_receipt_type: 'factura', p_receipt_number: 'F001-123' })
})

it('does not label records unregistered when receipt loading fails', async () => {
  mocks.rpc.mockReturnValue({ range: async () => ({ data: null, error: { message: 'Sin conexión' } }) })
  render(createElement(FinanceReceiptsProvider, null, createElement(FinanceReceipt, { paymentId: 'p1', paymentKind: 'membership', name: 'Alumno' })))
  await waitFor(() => expect(screen.getByText('No disponible · Reintentar')).toBeTruthy())
  expect(screen.queryByText('Sin registrar · Agregar')).toBeNull()
})
