// Shared month-window and completed-sales aggregation for Super Admin charts.
// Uses the Asia/Manila calendar so UTC timestamp offsets do not move a sale
// into the wrong reporting month for this Philippine retail workspace.
export function firstDayOfMonthOffset(offset, today = new Date()) {
  const date = new Date(today.getFullYear(), today.getMonth() - Math.max(0, Number(offset) || 0), 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-01`
}

export function isCompletedTransaction(status) {
  return String(status ?? '').trim().toLowerCase() === 'completed'
}

function transactionMonthKey(value) {
  const raw = String(value ?? '')
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw.slice(0, 7)
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw)
  const date = new Date(hasZone ? raw : `${raw}+08:00`)
  if (Number.isNaN(date.getTime())) return raw.slice(0, 7)
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit',
  }).formatToParts(date)
  const year = parts.find((part) => part.type === 'year')?.value
  const month = parts.find((part) => part.type === 'month')?.value
  return year && month ? `${year}-${month}` : raw.slice(0, 7)
}

export function buildMonthlySalesRows(transactions, months = 60, today = new Date()) {
  const count = Math.max(1, Math.min(120, Math.floor(Number(months) || 60)))
  const totals = new Map()
  for (const transaction of Array.isArray(transactions) ? transactions : []) {
    if (!isCompletedTransaction(transaction?.status)) continue
    const monthKey = transactionMonthKey(transaction?.transaction_date)
    if (!/^\d{4}-\d{2}$/.test(monthKey)) continue
    const amount = Number(transaction?.total_amount ?? transaction?.total ?? 0)
    if (!Number.isFinite(amount)) continue
    totals.set(monthKey, (totals.get(monthKey) || 0) + amount)
  }
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(today.getFullYear(), today.getMonth() - (count - 1 - index), 1)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    return { month: `${key}-01`, net_sales: totals.get(key) || 0 }
  })
}
