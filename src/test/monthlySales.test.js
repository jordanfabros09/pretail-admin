import { describe, expect, it } from 'vitest'
import { buildMonthlySalesRows, firstDayOfMonthOffset, isCompletedTransaction } from '../lib/monthlySales'
import { selectAggregatedRows } from '../lib/companyRows'

describe('monthly sales history', () => {
  const anchor = new Date(2026, 11, 12, 12, 0, 0)

  it('builds a complete 60-month window including earlier years', () => {
    expect(firstDayOfMonthOffset(59, anchor)).toBe('2022-01-01')
    const rows = buildMonthlySalesRows([], 60, anchor)
    expect(rows).toHaveLength(60)
    expect(rows[0].month).toBe('2022-01-01')
    expect(rows.at(-1).month).toBe('2026-12-01')
  })

  it('aggregates completed transactions by month and keeps empty months at zero', () => {
    const rows = buildMonthlySalesRows([
      { transaction_date: '2022-03-03T12:00:00Z', status: 'completed', total_amount: 100 },
      { transaction_date: '2022-03-18T12:00:00Z', status: 'COMPLETED', total_amount: 250 },
      { transaction_date: '2022-03-20T12:00:00Z', status: 'pending', total_amount: 500 },
      { transaction_date: '2024-08-20T12:00:00Z', status: 'completed', total_amount: 50 },
      { transaction_date: '2022-12-31T16:30:00Z', status: 'completed', total_amount: 25 },
    ], 60, anchor)

    expect(rows.find((row) => row.month === '2022-03-01').net_sales).toBe(350)
    expect(rows.find((row) => row.month === '2023-01-01').net_sales).toBe(25)
    expect(rows.find((row) => row.month === '2024-08-01').net_sales).toBe(50)
    expect(rows.find((row) => row.month === '2023-02-01').net_sales).toBe(0)
  })

  it('recognizes completed status regardless of capitalization or surrounding spaces', () => {
    expect(isCompletedTransaction(' Completed ')).toBe(true)
    expect(isCompletedTransaction('pending')).toBe(false)
  })
})

describe('company dashboard transaction aggregation', () => {
  it('keeps the full date-filtered history when no page or limit is requested', () => {
    const rows = Array.from({ length: 275 }, (_, index) => ({ id: index + 1 }))
    expect(selectAggregatedRows('dashboard-transactions', { from: '2022-01-01', to: '2026-12-12' }, rows, 1, 10)).toHaveLength(275)
  })

  it('honors explicit pages when pagination is requested', () => {
    const rows = Array.from({ length: 275 }, (_, index) => ({ id: index + 1 }))
    expect(selectAggregatedRows('dashboard-transactions', { from: '2022-01-01', to: '2026-12-12', page: 2, limit: 100 }, rows, 2, 100)).toHaveLength(100)
    expect(selectAggregatedRows('dashboard-transactions', { from: '2022-01-01', to: '2026-12-12', page: 3, limit: 100 }, rows, 3, 100)).toHaveLength(75)
  })
})
