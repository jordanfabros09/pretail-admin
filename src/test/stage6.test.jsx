import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ rpc: vi.fn(), data: {}, rpcData: {}, rpcError: {}, download: vi.fn() }))
vi.mock('../lib/supabaseClient', () => {
  const chain = (table) => {
    const c = {}
    for (const m of ['select', 'eq', 'in', 'order', 'limit']) c[m] = () => c
    c.then = (res) => res({ data: h.data[table] ?? [], error: null })
    return c
  }
  return { isSupabaseConfigured: true, supabase: { from: chain, rpc: (name, args) => { h.rpc(name, args); return Promise.resolve(h.rpcError[name] ? { data: null, error: h.rpcError[name] } : { data: typeof h.rpcData[name] === 'function' ? h.rpcData[name](args) : (h.rpcData[name] ?? null), error: null }) } } }
})
vi.mock('../lib/csv', async (orig) => ({ ...(await orig()), downloadCsv: (...a) => h.download(...a) }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ profile: { full_name: 'Maya Peterson' } }) }))

import Dashboard from '../pages/Dashboard'
import Reports from '../pages/Reports'
import DateRangePicker from '../components/DateRangePicker'
import { ToastProvider } from '../components/ui/Toast'
import { presetRange, formatRange, previousRange, addDays, dayCount, isValidRange, localISO } from '../lib/dates'
import { bucketHours, fastestGrowth, withShares, greeting } from '../lib/dashboardData'
import { pctChange, timeAgo } from '../lib/format'

const wrap = (ui) => render(<MemoryRouter><ToastProvider>{ui}</ToastProvider></MemoryRouter>)
const ORGS = [{ id: 'o1', name: 'Electronics', is_active: true }, { id: 'o2', name: 'Clothing', is_active: true }]
const BYORG = [
  { organization_id: 'o1', organization_name: 'Electronics', net_sales: 600000, txn_count: 40, product_count: 7, staff_count: 3, inventory_units: 900, customer_count: 8 },
  { organization_id: 'o2', organization_name: 'Clothing', net_sales: 400000, txn_count: 30, product_count: 5, staff_count: 2, inventory_units: 700, customer_count: 6 },
]
beforeEach(() => {
  h.rpc.mockReset(); h.download.mockReset(); h.rpcError = {}
  h.data = { organizations: ORGS, activity_logs: [{ id: 'l1', action: 'Adjusted inventory: MacBook Air M4 +42 units', module: 'Inventory', organization_id: 'o1', created_at: new Date(Date.now() - 120000).toISOString() }], v_products: [] }
  h.rpcData = {
    dashboard_summary: { organizations: 3, active_organizations: 3, products: 17, staff: 6, customers: 12, transactions: 70, transactions_prev: 50, net_sales: 1000000, net_sales_prev: 800000, inventory_units: 1600, healthy_units: 1400, low_stock_products: 3, low_stock_units: 150, out_of_stock_products: 1 },
    dashboard_extras: { new_products: 2, new_staff: 1, new_customers: 0 },
    monthly_sales: [{ month: '2026-08-01', net_sales: 900000, txn_count: 10 }, { month: '2026-09-01', net_sales: 1046000, txn_count: 12 }],
    sales_by_organization: BYORG,
    activity_by_hour: Array.from({ length: 24 }, (_, hour) => ({ hour, txn_count: hour === 9 ? 5 : 0, net_sales: 0 })),
    top_products: [{ product_id: 'p1', product_name: 'MacBook Air M4', organization_name: 'Electronics', units_sold: 70, revenue: 84200 }],
    transaction_kpis: { total_count: 70, total_amount: 1100000, completed_count: 60, completed_amount: 1000000, pending_count: 6, pending_amount: 60000, refunded_count: 4, refunded_amount: 40000 },
    payment_breakdown: [{ payment_method: 'visa', txn_count: 30, net_sales: 500000 }],
    inventory_by_organization: [{ organization_id: 'o1', organization_name: 'Electronics', total_units: 900, product_count: 7, low_stock_products: 2, out_of_stock_products: 1, healthy_pct: 91 }],
    stock_by_category: [{ organization_name: 'Electronics', category_name: 'Laptops', product_count: 2, units: 90, low_stock_products: 0, out_of_stock_products: 0 }],
  }
})

describe('date helpers', () => {
  const t = new Date(2026, 8, 29)   // 29 Sep 2026
  it('builds presets from the local calendar', () => {
    expect(presetRange('month', t)).toEqual({ from: '2026-09-01', to: '2026-09-29' })
    expect(presetRange('last7', t)).toEqual({ from: '2026-09-23', to: '2026-09-29' })
    expect(presetRange('lastMonth', t)).toEqual({ from: '2026-08-01', to: '2026-08-31' })
    expect(presetRange('ytd', t)).toEqual({ from: '2026-01-01', to: '2026-09-29' })
  })
  it('formats ranges the way Figma shows them', () => {
    expect(formatRange({ from: '2026-09-01', to: '2026-09-29' })).toBe('Sep 1–29, 2026')
    expect(formatRange({ from: '2026-09-29', to: '2026-09-29' })).toBe('Sep 29, 2026')
    expect(formatRange({ from: '2026-01-03', to: '2026-09-29' })).toBe('Jan 3 – Sep 29, 2026')
    expect(formatRange({ from: '2025-12-30', to: '2026-01-02' })).toBe('Dec 30, 2025 – Jan 2, 2026')
  })
  it('previous period has the same length and ends the day before', () => {
    const r = { from: '2026-09-01', to: '2026-09-29' }; const p = previousRange(r)
    expect(p).toEqual({ from: '2026-08-03', to: '2026-08-31' }); expect(dayCount(p)).toBe(dayCount(r))
  })
  it('handles month and year boundaries and validates ranges', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28'); expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(isValidRange({ from: '2026-09-30', to: '2026-09-01' })).toBe(false); expect(isValidRange({ from: '', to: '' })).toBe(false)
    expect(localISO(new Date(2026, 0, 5))).toBe('2026-01-05')
  })
})

describe('dashboard data helpers', () => {
  it('groups hours into 2-hour buckets from 8a to 10p and marks the current one', () => {
    const rows = Array.from({ length: 24 }, (_, hour) => ({ hour, txn_count: hour === 9 ? 5 : hour === 10 ? 2 : hour === 3 ? 9 : 0 }))
    const b = bucketHours(rows, 10)
    expect(b.map((x) => x.label)).toEqual(['8a', '10a', '12p', '2p', '4p', '6p', '8p', '10p'])
    expect(b[0].count).toBe(5); expect(b[1].count).toBe(2); expect(b[1].current).toBe(true); expect(b.filter((x) => x.current)).toHaveLength(1)
    expect(b.reduce((s, x) => s + x.count, 0)).toBe(7)          // the 3am sale is outside the chart window
  })
  it('finds the fastest-growing organization, ignoring ones with no previous sales', () => {
    const cur = [{ organization_id: 'a', organization_name: 'A', net_sales: 150 }, { organization_id: 'b', organization_name: 'B', net_sales: 300 }, { organization_id: 'c', organization_name: 'C', net_sales: 50 }]
    const prev = [{ organization_id: 'a', net_sales: 100 }, { organization_id: 'b', net_sales: 290 }, { organization_id: 'c', net_sales: 0 }]
    expect(fastestGrowth(cur, prev)).toMatchObject({ name: 'A', pct: 50 })
    expect(fastestGrowth([{ organization_id: 'a', organization_name: 'A', net_sales: 5 }], [{ organization_id: 'a', net_sales: 10 }])).toBeNull()
  })
  it('computes shares that add up to 100 and survives zero sales', () => {
    expect(withShares(BYORG).map((r) => r.share)).toEqual([60, 40])
    expect(withShares([{ net_sales: 0 }, { net_sales: 0 }]).map((r) => r.share)).toEqual([0, 0])
  })
  it('formats changes and times', () => {
    expect(pctChange(1114, 1000)).toBe('+11.4%'); expect(pctChange(900, 1000)).toBe('−10.0%'); expect(pctChange(5, 0)).toBeNull()
    const now = Date.now(); expect(timeAgo(new Date(now - 120000).toISOString(), now)).toBe('2 min'); expect(timeAgo(new Date(now - 3 * 3600000).toISOString(), now)).toBe('3 h')
    expect(greeting(8)).toBe('Good morning'); expect(greeting(14)).toBe('Good afternoon'); expect(greeting(21)).toBe('Good evening')
  })
})

describe('DateRangePicker', () => {
  it('applies a preset and warns about an impossible range', async () => {
    const user = userEvent.setup(); const onChange = vi.fn()
    const { rerender } = render(<DateRangePicker value={{ from: '2026-09-01', to: '2026-09-29' }} onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: /date range/i }))
    await user.click(screen.getByRole('button', { name: 'Last 7 days' }))
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ to: localISO() }))
    rerender(<DateRangePicker value={{ from: '2026-09-30', to: '2026-09-01' }} onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: /date range/i }))
    expect(screen.getByRole('alert')).toHaveTextContent(/on or before/i)
  })
})

const kpi = (label) => screen.getByText(label, { selector: 'p' }).parentElement
const calls = (name) => h.rpc.mock.calls.filter(([n]) => n === name).map(([, a]) => a)

describe('Dashboard', () => {
  it('shows the greeting, real KPI values and change badges', async () => {
    wrap(<Dashboard />)
    expect(await screen.findByRole('heading', { name: /good (morning|afternoon|evening), maya/i })).toBeInTheDocument()
    await waitFor(() => expect(kpi('Transactions')).toHaveTextContent('70'))
    expect(kpi('Transactions')).toHaveTextContent('+40.0%')          // 70 vs 50
    expect(kpi('Net sales')).toHaveTextContent('$1M'); expect(kpi('Net sales')).toHaveTextContent('+25.0%')   // 1,000,000 vs 800,000
    expect(kpi('Products')).toHaveTextContent('17'); expect(kpi('Products')).toHaveTextContent('+2 new')
    expect(kpi('Staff')).toHaveTextContent('+1 new'); expect(kpi('Customers')).not.toHaveTextContent('new')
    expect(kpi('Organizations')).toHaveTextContent('All active')
    expect(kpi('Inventory items')).toHaveTextContent('87.5% healthy')   // 1400 / 1600
    expect(screen.getByText('Needs attention')).toBeInTheDocument(); expect(screen.getByText(/3 low · 1 out of stock/)).toBeInTheDocument()
  })
  it('compares this month with last month', async () => {
    wrap(<Dashboard />)
    expect(await screen.findByText(/\+\$146K vs Aug/)).toBeInTheDocument()
    expect(screen.getByText('$1,046,000.00')).toBeInTheDocument(); expect(screen.getByText('September total')).toBeInTheDocument()
  })
  it('lists top products and recent activity with organization and age', async () => {
    wrap(<Dashboard />)
    expect(await screen.findByText('MacBook Air M4')).toBeInTheDocument()
    expect(await screen.findByText(/Adjusted inventory: MacBook Air M4 \+42 units/)).toBeInTheDocument()
    expect(screen.getByText('Electronics · 2 min')).toBeInTheDocument()
  })
  it('sends the organization filter to every organization-aware query, plus the viewer’s time zone', async () => {
    const user = userEvent.setup(); wrap(<Dashboard />)
    await screen.findByText('MacBook Air M4'); h.rpc.mockClear()
    await user.selectOptions(screen.getByLabelText('Organization'), 'o1')
    await waitFor(() => expect(calls('dashboard_summary').at(-1).p_org).toBe('o1'))
    expect(calls('dashboard_extras').at(-1).p_org).toBe('o1'); expect(calls('monthly_sales').at(-1).p_org).toBe('o1')
    expect(calls('top_products').at(-1).p_org).toBe('o1'); expect(calls('activity_by_hour').at(-1)).toMatchObject({ p_org: 'o1', p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
    expect(await screen.findByText('Electronics', { selector: 'h3' })).toBeInTheDocument()
    expect(screen.queryByText('Clothing', { selector: 'h3' })).toBeNull()        // only the chosen organization’s card
  })
  it('one failing card shows its own error while everything else still works', async () => {
    h.rpcError.top_products = { code: 'XX', message: 'boom internal detail' }
    wrap(<Dashboard />)
    expect(await screen.findByText(/couldn.t load data/i)).toBeInTheDocument()
    expect(screen.queryByText(/boom internal detail/)).toBeNull()                // internals never shown
    await waitFor(() => expect(kpi('Transactions')).toHaveTextContent('70'))
  })
  it('exports a CSV summary with the period and scope, and logs it', async () => {
    const user = userEvent.setup(); wrap(<Dashboard />)
    await waitFor(() => expect(kpi('Transactions')).toHaveTextContent('70'))
    await user.click(screen.getByRole('button', { name: /export summary/i }))
    expect(h.download).toHaveBeenCalledTimes(1)
    const [name, csv] = h.download.mock.calls[0]
    expect(name).toMatch(/^dashboard-summary-\d{4}-\d{2}-\d{2}-to-/); expect(csv).toContain('Net sales,1000000'); expect(csv).toContain('P Retail Company'); expect(csv).toContain('Electronics')
    expect(calls('log_activity').at(-1)).toMatchObject({ p_module: 'Reports' })
  })
})

describe('Reports', () => {
  const rows = (n) => calls(n)
  it('consolidated: loads current and previous period, and only the queries it needs', async () => {
    wrap(<Reports />)
    expect(await screen.findByText('Organization reports')).toBeInTheDocument()
    await waitFor(() => expect(rows('sales_by_organization')).toHaveLength(2))
    const [cur, prev] = rows('sales_by_organization')
    expect(prev.p_to < cur.p_from).toBe(true)                                   // previous period ends before this one starts
    expect(rows('top_products')[0].p_limit).toBe(4); expect(rows('inventory_by_organization')).toHaveLength(0); expect(rows('payment_breakdown')).toHaveLength(0)
  })
  it('shows the fastest-growing organization from real period-over-period data', async () => {
    h.rpcData.sales_by_organization = (a) => (a.p_to < localISO(new Date(new Date().getFullYear(), new Date().getMonth(), 1)) ? [{ ...BYORG[0], net_sales: 500000 }, { ...BYORG[1], net_sales: 390000 }] : BYORG)
    wrap(<Reports />)
    expect(await screen.findByText(/Electronics grew fastest, up 20\.0% compared with the previous period/)).toBeInTheDocument()
  })
  it('sales report: payment methods, KPIs and top 10', async () => {
    const user = userEvent.setup(); wrap(<Reports />); await screen.findByText('Organization reports'); h.rpc.mockClear()
    await user.selectOptions(screen.getByLabelText(/report type/i), 'sales')
    expect(await screen.findByText('Sales by payment method')).toBeInTheDocument(); expect(await screen.findByText('Visa')).toBeInTheDocument()
    await waitFor(() => expect(rows('transaction_kpis')).toHaveLength(1)); expect(rows('top_products').at(-1).p_limit).toBe(10)
    expect(kpi('Refunded / cancelled')).toHaveTextContent('4')
  })
  it('inventory report: stock by organization, category and items needing attention', async () => {
    const user = userEvent.setup(); wrap(<Reports />); await screen.findByText('Organization reports'); h.rpc.mockClear()
    await user.selectOptions(screen.getByLabelText(/report type/i), 'inventory')
    expect(await screen.findByText('Stock by category')).toBeInTheDocument(); expect(await screen.findByText('Laptops')).toBeInTheDocument()
    expect(rows('inventory_by_organization')).toHaveLength(1); expect(rows('sales_by_organization')).toHaveLength(0)
  })
  it('scope filter narrows the report and is sent to the database', async () => {
    const user = userEvent.setup(); wrap(<Reports />); await screen.findByText('Organization reports'); h.rpc.mockClear()
    await user.selectOptions(screen.getByLabelText(/scope/i), 'o2')
    await waitFor(() => expect(rows('dashboard_summary').at(-1).p_org).toBe('o2'))
    expect(await screen.findByText('Clothing', { selector: 'h3' })).toBeInTheDocument(); expect(screen.queryByText('Electronics', { selector: 'h3' })).toBeNull()
  })
  it('Generate report refreshes the data and writes to the audit log', async () => {
    const user = userEvent.setup(); wrap(<Reports />); await screen.findByText('Organization reports'); h.rpc.mockClear()
    await user.click(screen.getByRole('button', { name: /generate report/i }))
    await waitFor(() => expect(rows('dashboard_summary').length).toBeGreaterThan(0))
    expect(rows('log_activity').at(-1)).toMatchObject({ p_module: 'Reports' }); expect(rows('log_activity').at(-1).p_action).toMatch(/consolidated performance/i)
  })
  it('CSV export contains the report details and every section on screen', async () => {
    const user = userEvent.setup(); wrap(<Reports />); await screen.findByText('Organization reports')
    await waitFor(() => expect(rows('top_products')).toHaveLength(1)); await new Promise((r) => setTimeout(r, 50))
    await user.click(screen.getByRole('button', { name: /excel \(csv\)/i }))
    const csv = h.download.mock.calls[0][1]
    expect(csv).toContain('Report,Consolidated performance'); expect(csv).toContain('Sales by organization'); expect(csv).toContain('Monthly sales'); expect(csv).toContain('Top products'); expect(csv).toContain('MacBook Air M4')
  })
})
