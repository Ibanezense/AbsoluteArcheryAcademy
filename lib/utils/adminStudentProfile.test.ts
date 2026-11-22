import { describe, expect, it } from 'vitest'
import {
  buildPaymentDocumentRows,
  filterAttendance,
  getBowFlags,
  getMembershipDisplayFields,
  getMembershipPaymentStatus,
  getStudentBowUsage,
  selectPendingBookings,
  summarizeAttendance,
} from '@/lib/utils/adminStudentProfile'

const bookings = [
  { id: 'attended', status: 'attended', start_at: '2026-07-10T15:00:00-05:00' },
  { id: 'no-show', status: 'no_show', start_at: '2026-07-09T15:00:00-05:00' },
  { id: 'cancelled', status: 'cancelled', start_at: '2026-06-20T15:00:00-05:00' },
  { id: 'reserved', status: 'reserved', start_at: '2026-07-20T15:00:00-05:00' },
] as any[]

describe('student profile selectors', () => {
  it('sorts pending classes by session date after rescheduling without mutating history', () => {
    const rows = [
      { id: 'later', status: 'reserved', start_at: '2026-10-25T10:00:00-05:00' },
      { id: 'unknown', status: 'reserved', start_at: null },
      { id: 'earlier', status: 'reserved', start_at: '2026-10-20T10:00:00-05:00' },
      { id: 'past', status: 'attended', start_at: '2026-10-01T10:00:00-05:00' },
    ] as any[]
    expect(selectPendingBookings(rows).map(row => row.id)).toEqual(['earlier', 'later', 'unknown'])
    expect(rows[0].id).toBe('later')
  })
  it('includes expired non-recoverable classes in history without counting them as attended', () => {
    const expired = { id: 'expired', status: 'expired_unattended', start_at: '2026-10-31T23:59:59-05:00' } as any
    expect(filterAttendance([...bookings, expired], 'all').map((row) => row.id)).toContain('expired')
    expect(filterAttendance([expired], 'expired_unattended')).toEqual([expired])
    expect(summarizeAttendance([expired]).attended).toBe(0)
  })
  it('summarizes attendance outcomes', () => {
    expect(summarizeAttendance(bookings)).toEqual({ attended: 1, noShow: 1, cancelled: 1 })
  })

  it('filters attendance by outcome and inclusive dates', () => {
    expect(filterAttendance(bookings, 'all', '2026-07-01', '2026-07-31').map((row) => row.id)).toEqual(['attended', 'no-show'])
    expect(filterAttendance(bookings, 'no_show').map((row) => row.id)).toEqual(['no-show'])
  })

  it('returns only pending reservations', () => {
    expect(selectPendingBookings(bookings).map((row) => row.id)).toEqual(['reserved'])
  })

  it('derives internal payment records without inventing fiscal numbers', () => {
    const rows = buildPaymentDocumentRows([{ id: 'abcdef12-0000', paid_at: '2026-07-10T15:00:00-05:00', payment_status: 'paid' }] as any)
    expect(rows).toEqual([{ id: 'abcdef12-0000', reference: 'Pago ABCDEF12', date: '2026-07-10T15:00:00-05:00', status: 'paid' }])
  })

  it('treats an unassigned academy bow as academy equipment even when poundage exists', () => {
    expect(getStudentBowUsage({ hasOwnBow: false, assignedBow: false, bowPoundage: 20 })).toEqual({
      type: 'academy',
      label: 'Arco de academia · 20 lb',
    })
  })

  it('keeps own, assigned and academy bow flags mutually exclusive', () => {
    expect(getBowFlags('own')).toEqual({ hasOwnBow: true, assignedBow: false })
    expect(getBowFlags('assigned')).toEqual({ hasOwnBow: false, assignedBow: true })
    expect(getBowFlags('academy')).toEqual({ hasOwnBow: false, assignedBow: false })
  })

  it('provides safe membership operation values for historical records', () => {
    expect(getMembershipDisplayFields({
      id: 'abcdef12-0000-0000-0000-000000000000',
      document_number: null,
      payment_type: null,
      billing_date: null,
      discount_type: null,
      discount_value: null,
      frozen_at: null,
    })).toEqual({
      documentNumber: 'MEM-ABCDEF12',
      paymentType: 'Manual',
      billingDate: null,
      discountLabel: 'Sin descuento',
      frozen: false,
    })
  })
})


describe('membership payment status', () => {
  const sale = { id: 'm1', membership_origin: 'paid' as const }
  it('shows the actual payment state independently of the membership origin', () => {
    expect(getMembershipPaymentStatus(sale, [{ student_membership_id: 'm1', payment_status: 'pending' }])).toEqual({ label: 'Pendiente de pago', tone: 'warning' })
    expect(getMembershipPaymentStatus(sale, [{ student_membership_id: 'm1', payment_status: 'paid' }])).toEqual({ label: 'Pagada', tone: 'success' })
    expect(getMembershipPaymentStatus(sale, [{ student_membership_id: 'm1', payment_status: 'late' }])).toEqual({ label: 'Pago vencido', tone: 'danger' })
  })
  it('does not assume payment when there is no matching record', () => {
    expect(getMembershipPaymentStatus(sale, [{ student_membership_id: 'm2', payment_status: 'paid' }])).toEqual({ label: 'Sin registro', tone: 'neutral' })
    expect(getMembershipPaymentStatus({ id: 'm1', membership_origin: 'gift' }, [])).toEqual({ label: 'No aplica', tone: 'neutral' })
  })
})
