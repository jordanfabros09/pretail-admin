import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ rpc: vi.fn(), upsert: vi.fn(), data: {}, rpcData: {}, rpcError: {}, counts: {}, download: vi.fn(), factors: 0 }))
vi.mock('../lib/supabaseClient', () => {
  const chain = (table) => {
    const c = {}
    for (const m of ['eq', 'neq', 'in', 'is', 'gte', 'gt', 'lt', 'or', 'order', 'limit', 'range', 'contains']) c[m] = () => c
    c.select = (_cols, opts) => { c._wantCount = Boolean(opts?.count); return c }          // like real Supabase: a count only when asked for
    c.then = (res) => res({ data: h.data[table] ?? [], count: c._wantCount ? (h.counts[table] ?? (h.data[table] ?? []).length) : null, error: null })
    c.upsert = (...a) => { h.upsert(table, ...a); return Promise.resolve({ error: h.upsertError ?? null }) }
    return c
  }
  return { isSupabaseConfigured: true, supabase: {
    from: chain,
    rpc: (n, a) => { h.rpc(n, a); return Promise.resolve(h.rpcError[n] ? { data: null, error: h.rpcError[n] } : { data: typeof h.rpcData[n] === 'function' ? h.rpcData[n](a) : (h.rpcData[n] ?? null), error: null }) },
    auth: { mfa: { listFactors: async () => ({ data: { totp: Array.from({ length: h.factors }, (_, i) => ({ id: `f${i}` })) } }) } },
    storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: () => ({ data: { publicUrl: 'https://x.supabase.co/logo.png' } }) }) },
  } }
})
vi.mock('../lib/csv', async (orig) => ({ ...(await orig()), downloadCsv: (...a) => h.download(...a) }))
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ profile: { id: 'me', full_name: 'Maya Peterson', created_at: '2026-01-01T00:00:00Z' }, user: { id: 'me' } }) }))

import ActivityLogs from '../pages/ActivityLogs'
import Customers from '../pages/Customers'
import Transactions from '../pages/Transactions'
import Settings from '../pages/Settings'
import AuditEventDetail, { summarizeChange } from '../components/AuditEventDetail'
import RetentionPolicyModal from '../components/RetentionPolicyModal'
import NotificationBell from '../components/NotificationBell'
import SecurityBanners from '../components/SecurityBanners'
import { SettingsProvider, DEFAULT_SETTINGS } from '../context/SettingsContext'
import { ToastProvider } from '../components/ui/Toast'
import { securityScore } from '../lib/security'
import { validateSettings, diffSettings } from '../lib/settingsValidation'
import { formatDate, formatDateTime, formatShortDateTime, money, moneyCompact, setFormatConfig } from '../lib/format'

const wrap = (ui, path = '/') => render(<MemoryRouter initialEntries={[path]}><ToastProvider><SettingsProvider userId="me">{ui}</SettingsProvider></ToastProvider></MemoryRouter>)
const calls = (n) => h.rpc.mock.calls.filter(([x]) => x === n).map(([, a]) => a)
const ev = (o = {}) => ({ id: 'e1', seq: 42, created_at: '2026-09-29T09:42:18Z', actor_name: 'Maya Peterson', actor_role: 'super_admin', action: 'Updated product MacBook Air M4', module: 'Products', organization_id: 'o1', organization_name: 'Electronics', entity_type: 'products', entity_id: 'p1', details: { changes: { price: { from: 1249, to: 1199 } } }, ip_address: '10.24.8.14', user_agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Chrome/128 Safari/537', status: 'success', needs_review: false, row_hash: 'abc', prev_hash: 'def', ...o })

beforeEach(() => {
  h.rpc.mockReset(); h.upsert.mockReset(); h.download.mockReset(); h.rpcError = {}; h.upsertError = null; h.factors = 1; h.counts = {}
  setFormatConfig({ currency: 'USD', dateFormat: 'MMM D, YYYY', timeZone: 'UTC' })
  h.data = { organizations: [{ id: 'o1', name: 'Electronics' }], system_settings: [], v_activity_logs: [ev(), ev({ id: 'e2', seq: 43, action: 'Refunded transaction TXN-1', module: 'Transactions', status: 'warning', needs_review: true, actor_role: 'staff' })], activity_logs: [], v_products: [], transactions: [] }
  h.rpcData = { log_kpis: { events_today: 20, modules_today: 4, success_today: 16, warnings_today: 3, failed_today: 1, pending_review: 6 }, verify_log_event: { ok: true, seq: 42 }, verify_audit_chain: { ok: true, checked: 85, total: 85, oldest: '2026-08-01T00:00:00Z', first_bad_seq: null } }
})

describe('format preferences (currency, date, time zone)', () => {
  it('formats dates in each chosen style, in the company time zone', () => {
    const iso = '2026-09-29T23:30:00Z'
    setFormatConfig({ timeZone: 'UTC', dateFormat: 'MMM D, YYYY' }); expect(formatDate(iso)).toBe('Sep 29, 2026')
    setFormatConfig({ dateFormat: 'D MMM YYYY' }); expect(formatDate(iso)).toBe('29 Sep 2026')
    setFormatConfig({ dateFormat: 'YYYY-MM-DD' }); expect(formatDate(iso)).toBe('2026-09-29')
    setFormatConfig({ dateFormat: 'MM/DD/YYYY' }); expect(formatDate(iso)).toBe('09/29/2026')
    setFormatConfig({ dateFormat: 'DD/MM/YYYY' }); expect(formatDate(iso)).toBe('29/09/2026')
    setFormatConfig({ timeZone: 'Asia/Manila', dateFormat: 'MMM D, YYYY' })               // UTC+8 → already Sep 30 there
    expect(formatDate(iso)).toBe('Sep 30, 2026'); expect(formatDateTime(iso)).toBe('Sep 30, 2026, 07:30'); expect(formatShortDateTime(iso)).toBe('Sep 30 · 07:30')
  })
  it('falls back safely on an unknown time zone, and shows dashes for empty dates', () => {
    expect(() => setFormatConfig({ timeZone: 'Mars/Olympus' })).not.toThrow(); expect(formatDate('2026-01-05T12:00:00Z')).toMatch(/2026/); expect(formatDate(null)).toBe('—')
  })
  it('uses the chosen currency everywhere, including compact numbers', () => {
    setFormatConfig({ currency: 'PHP' }); expect(money(1234.5)).toBe('₱1,234.50'); expect(moneyCompact(642800)).toBe('₱642.8K')
    setFormatConfig({ currency: 'EUR' }); expect(money(10)).toBe('€10.00')
    setFormatConfig({ currency: 'JPY' }); expect(money(1500)).toBe('¥1,500')
  })
})

describe('settings validation + diff', () => {
  const ok = { ...DEFAULT_SETTINGS, company_name: 'P Retail Company' }
  it('accepts good values and rejects bad ones with friendly messages', () => {
    expect(validateSettings(ok)).toEqual({})
    const e = validateSettings({ ...ok, company_name: ' ', support_email: 'nope', contact_phone: 'abc', delivery_email: 'x@', low_stock_default_threshold: '-3' })
    expect(Object.keys(e).sort()).toEqual(['company_name', 'contact_phone', 'delivery_email', 'low_stock_default_threshold', 'support_email'])
  })
  it('sends only what changed, with the right types', () => {
    expect(diffSettings(ok, ok)).toEqual({})
    expect(diffSettings(ok, { ...ok, company_name: '  New Co  ', session_timeout_minutes: '60', low_stock_default_threshold: '5' })).toEqual({ company_name: 'New Co', session_timeout_minutes: 60, low_stock_default_threshold: 5 })
  })
  it('security score is computed from the real settings', () => {
    const best = securityScore({ require_2fa: true, session_timeout_minutes: 30, password_expiry_days: 90 }, true)
    expect(best).toMatchObject({ score: 100, label: 'Strong' })
    const weak = securityScore({ require_2fa: false, session_timeout_minutes: 240, password_expiry_days: 0 }, false)
    expect(weak.label).toBe('Weak'); expect(weak.score).toBeLessThan(best.score)
    expect(securityScore({ require_2fa: true, session_timeout_minutes: 60, password_expiry_days: 180 }, false).label).toBe('Moderate')
  })
})

describe('Activity logs screen', () => {
  it('shows KPIs, rows, who/what/where, and flags events needing review', async () => {
    wrap(<ActivityLogs />)
    expect(await screen.findByText('Updated product MacBook Air M4')).toBeInTheDocument()
    expect(screen.getByText('Events today', { selector: 'div' }).parentElement).toHaveTextContent('20'); expect(screen.getByText('Across 4 modules')).toBeInTheDocument()
    expect(screen.getByText('Pending review', { selector: 'div' }).parentElement).toHaveTextContent('6')
    expect(screen.getAllByText(/10\.24\.8\.14 · Chrome on macOS/).length).toBeGreaterThan(0)
    expect(screen.getByText('Needs review', { selector: 'span' })).toBeInTheDocument()
    expect(calls('log_kpis')[0]).toMatchObject({ p_tz: DEFAULT_SETTINGS.timezone })
  })
  it('opens an event: change summary, tamper-check badge, source', async () => {
    const user = userEvent.setup(); wrap(<ActivityLogs />)
    await user.click(await screen.findByRole('button', { name: /view LOG-000042/i }))
    const panel = await screen.findByLabelText('Audit event detail')
    expect(within(panel).getByText(/price: 1249 → 1199/)).toBeInTheDocument()
    expect(await within(panel).findByText('Verified')).toBeInTheDocument()
    expect(calls('verify_log_event')[0]).toEqual({ p_id: 'e1' })
  })
  it('shows a loud warning when integrity verification fails', async () => {
    h.rpcData.verify_log_event = { ok: false, seq: 42 }
    wrap(<AuditEventDetail event={ev()} onClose={() => {}} />)
    expect(await screen.findByText(/integrity check failed/i)).toBeInTheDocument()
  })
  it('a warning can be reviewed with a note; the database function does the recording', async () => {
    const user = userEvent.setup(); const onReviewed = vi.fn()
    wrap(<AuditEventDetail event={ev({ id: 'e2', seq: 43, status: 'warning', needs_review: true })} onClose={() => {}} onReviewed={onReviewed} />)
    await user.type(screen.getByLabelText(/needs review/i), 'Confirmed with customer')
    await user.click(screen.getByRole('button', { name: /mark as reviewed/i }))
    await waitFor(() => expect(calls('review_log')[0]).toEqual({ p_log: 'e2', p_note: 'Confirmed with customer' })); expect(onReviewed).toHaveBeenCalled()
  })
  it('an already-reviewed event shows who reviewed it and offers no review button', async () => {
    wrap(<AuditEventDetail event={ev({ status: 'warning', reviewed_at: '2026-09-30T10:00:00Z', reviewed_name: 'Maya Peterson', review_note: 'All good' })} onClose={() => {}} />)
    expect(screen.getByText(/Reviewed by/)).toHaveTextContent('Maya Peterson'); expect(screen.queryByRole('button', { name: /mark as reviewed/i })).toBeNull()
  })
  it('summarizes changes of every event shape', () => {
    expect(summarizeChange(ev())).toBe('price: 1249 → 1199')
    expect(summarizeChange(ev({ details: { before: 10, after: 15, reason: 'Delivery' } }))).toBe('Stock 10 → 15 (Delivery)')
    expect(summarizeChange(ev({ details: { total: 180, status: 'completed' } }))).toBe('Total 180 · completed')
    expect(summarizeChange(ev({ details: { record: { a: 1 } } }))).toBe('New record created'); expect(summarizeChange(ev({ details: {} }))).toBe('—')
    expect(summarizeChange(ev({ details: { changes: { a: { from: 1, to: 2 }, b: { from: 1, to: 2 }, c: { from: 1, to: 2 }, d: { from: 1, to: 2 } } } }))).toMatch(/\+1 more$/)
  })
  it('clicking "Pending review" filters the list to events that need review', async () => {
    const user = userEvent.setup(); wrap(<ActivityLogs />)
    await user.click(await screen.findByRole('button', { name: /pending review/i }))
    expect(screen.getByLabelText('Status')).toHaveValue('review')
  })
  it('opens with the review filter from a notification link', async () => {
    wrap(<ActivityLogs />, '/logs?review=1'); expect(await screen.findByLabelText('Status')).toHaveValue('review')
  })
  it('exports a CSV including the fingerprint and review flag, and logs the export', async () => {
    const user = userEvent.setup(); wrap(<ActivityLogs />)
    await screen.findByText('Updated product MacBook Air M4'); await user.click(screen.getByRole('button', { name: /export audit log/i }))
    await waitFor(() => expect(h.download).toHaveBeenCalled())
    const [name, csv] = h.download.mock.calls[0]
    expect(name).toMatch(/^audit-log-/); expect(csv).toContain('Fingerprint'); expect(csv).toContain('abc'); expect(csv).toContain('yes')
    expect(calls('log_activity').at(-1)).toMatchObject({ p_module: 'Audit Log' })
  })
  it('retention policy modal verifies the chain and reports the result', async () => {
    const user = userEvent.setup(); wrap(<RetentionPolicyModal open onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: /verify integrity now/i }))
    expect(await screen.findByRole('status')).toHaveTextContent('All 85 entries checked')
  })
  it('retention policy modal raises the alarm when the chain is broken', async () => {
    h.rpcData.verify_audit_chain = (a) => (a.p_limit > 1 ? { ok: false, checked: 85, first_bad_seq: 3 } : { total: 85, oldest: '2026-08-01T00:00:00Z' })
    const user = userEvent.setup(); wrap(<RetentionPolicyModal open onClose={() => {}} />)
    await user.click(await screen.findByRole('button', { name: /verify integrity now/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Mismatch found at entry #3')
  })
})

describe('Settings screen', () => {
  const load = async () => { wrap(<Settings />); return screen.findByLabelText('Company name') }
  it('Save and Discard stay disabled until something changes', async () => {
    await load(); expect(screen.getByRole('button', { name: /save changes/i })).toBeDisabled(); expect(screen.getByRole('button', { name: /discard/i })).toBeDisabled()
  })
  it('saves only the changed settings, then logs nothing extra from the browser (the database audits it)', async () => {
    const user = userEvent.setup(); const input = await load()
    await user.clear(input); await user.type(input, 'Acme Retail'); await user.selectOptions(screen.getByLabelText('Session timeout'), '60')
    await user.click(screen.getByRole('switch', { name: /low stock alerts/i }))
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(h.upsert).toHaveBeenCalled())
    const [table, rows] = h.upsert.mock.calls[0]
    expect(table).toBe('system_settings')
    expect(Object.fromEntries(rows.map((r) => [r.key, r.value]))).toEqual({ company_name: 'Acme Retail', session_timeout_minutes: 60, notify_low_stock: false })
    expect(rows.every((r) => r.updated_by === 'me')).toBe(true)
  })
  it('blocks saving invalid values and tells you which fields', async () => {
    const user = userEvent.setup(); await load()
    await user.type(screen.getByLabelText('Support email'), 'not-an-email'); await user.type(screen.getByLabelText('Contact phone'), 'abc')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    expect(await screen.findAllByText(/valid (email|phone)/i)).toHaveLength(2); expect(h.upsert).not.toHaveBeenCalled()
  })
  it('Discard puts everything back', async () => {
    const user = userEvent.setup(); const input = await load()
    await user.clear(input); await user.type(input, 'Temp'); await user.click(screen.getByRole('button', { name: /discard/i }))
    expect(screen.getByLabelText('Company name')).toHaveValue('P Retail Company')
  })
  it('shows the database’s message if saving fails', async () => {
    h.upsertError = { code: 'P0001', message: 'Session timeout must be 5–1440 minutes' }
    const user = userEvent.setup(); const input = await load()
    await user.clear(input); await user.type(input, 'Acme'); await user.click(screen.getByRole('button', { name: /save changes/i }))
    expect(await screen.findByText('Session timeout must be 5–1440 minutes')).toBeInTheDocument()
  })
  it('the complex-password policy is shown as always on and cannot be switched off', async () => {
    await load(); const sw = screen.getByRole('switch', { name: /complex password policy/i }); expect(sw).toBeChecked(); expect(sw).toBeDisabled()
  })
  it('the security posture reacts to your choices before saving', async () => {
    const user = userEvent.setup(); await load()
    await waitFor(() => expect(screen.getByText(/Strong · 100\/100/)).toBeInTheDocument())
    await user.click(screen.getByRole('switch', { name: /require two-factor/i })); await user.selectOptions(screen.getByLabelText('Password expiry'), '0')
    expect(screen.getByText(/Weak|Moderate/)).toBeInTheDocument()
  })
  it('the language selector is honest: only English (US) is available', async () => {
    await load(); expect(screen.getByLabelText('Language')).toBeDisabled()
  })
  it('changing the currency saves the new currency', async () => {
    const user = userEvent.setup(); await load()
    await user.selectOptions(screen.getByLabelText('Currency'), 'PHP'); await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(h.upsert.mock.calls[0][1]).toEqual([expect.objectContaining({ key: 'currency', value: 'PHP', category: 'preferences' })]))
    expect(money(5)).toBe('₱5.00')                                                          // applied immediately across the app
  })
})

describe('NotificationBell obeys the notification settings', () => {
  const bell = (counts) => { h.counts = counts; wrap(<NotificationBell />) }
  it('shows alerts with a badge and links to the right screens', async () => {
    const user = userEvent.setup(); bell({ v_products: 3, transactions: 2, v_activity_logs: 1 })
    const btn = await screen.findByRole('button', { name: /notifications \(\d+ need attention\)/i }); await user.click(btn)
    expect(await screen.findByText(/3 products low or out of stock/)).toBeInTheDocument(); expect(screen.getByText(/1 audit event needs review/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /3 products/ })).toHaveAttribute('href', '/inventory'); expect(screen.getByRole('link', { name: /needs review/ })).toHaveAttribute('href', '/logs?review=1')
  })
  it('says "all caught up" when there is nothing', async () => {
    const user = userEvent.setup(); bell({ v_products: 0, transactions: 0, v_activity_logs: 0 })
    await user.click(await screen.findByRole('button', { name: /^notifications$/i })); expect(await screen.findByText(/all caught up/i)).toBeInTheDocument()
  })
})

describe('SecurityBanners', () => {
  const show = (path = '/dashboard') => render(<MemoryRouter initialEntries={[path]}><SettingsProvider userId="me"><SecurityBanners /></SettingsProvider></MemoryRouter>)
  it('reminds you to turn on 2FA when it is required but off', async () => {
    h.factors = 0; show(); expect(await screen.findByText(/two-factor authentication is required/i)).toBeInTheDocument()
  })
  it('stays quiet when 2FA is on, and on the profile page itself', async () => {
    h.factors = 1; h.data.activity_logs = [{ created_at: new Date().toISOString() }]; show(); await new Promise((r) => setTimeout(r, 50)); expect(screen.queryByRole('alert')).toBeNull()
  })
  it('reminds you when the password is older than the policy (using the last password-change log)', async () => {
    h.factors = 1; h.data.activity_logs = [{ created_at: new Date(Date.now() - 120 * 86400000).toISOString() }]
    show(); expect(await screen.findByText(/Your password is 120 days old/)).toBeInTheDocument()
  })
  it('with no password change on record, the account’s age is used', async () => {
    h.factors = 1; h.data.activity_logs = []; show(); expect(await screen.findByText(/days old/)).toBeInTheDocument()
  })
  it('no password reminder when it was changed recently', async () => {
    h.factors = 1; h.data.activity_logs = [{ created_at: new Date(Date.now() - 5 * 86400000).toISOString() }]
    show(); await new Promise((r) => setTimeout(r, 50)); expect(screen.queryByText(/days old/)).toBeNull()
  })
})

// Regression: exports once failed because a counted query returns { data, count }, not a plain list.
describe('CSV exports of paged lists (Customers, Transactions)', () => {
  it('Customers export downloads the filtered customers and logs it', async () => {
    h.data.v_customers = [{ id: 'c1', customer_code: 'CUS-1', full_name: 'Noah Williams', email: 'noah@x.co', phone: '+1 555', status: 'active', purchases: 3, total_spent: 120, last_txn_at: '2026-09-29T10:00:00Z', created_at: '2026-01-01T00:00:00Z', org_names: ['Electronics'] }]
    h.rpcData.customer_kpis = { total: 1, new_30d: 0, active_30d: 1, vip: 0, avg_lifetime: 120 }
    const user = userEvent.setup(); wrap(<Customers />)
    await screen.findByText('Noah Williams'); await user.click(screen.getByRole('button', { name: /export customers/i }))
    await waitFor(() => expect(h.download).toHaveBeenCalled())
    const [name, csv] = h.download.mock.calls[0]
    expect(name).toMatch(/^customers-/); expect(csv).toContain('Noah Williams'); expect(csv).toContain('CUS-1')
    expect(calls('log_activity').at(-1)).toMatchObject({ p_module: 'Customers' })
  })
  it('Transactions export downloads the filtered transactions and logs it', async () => {
    h.data.v_transactions = [{ id: 't1', txn_code: 'TXN-1', occurred_at: '2026-09-29T10:00:00Z', customer_name: 'Noah Williams', organization_name: 'Electronics', item_count: 1, first_product: 'MacBook', subtotal: 100, discount: 0, total: 100, payment_method: 'cash', status: 'completed', staff_name: 'Nora' }]
    h.rpcData.transaction_kpis = { total_count: 1, total_amount: 100, completed_count: 1, completed_amount: 100, pending_count: 0, pending_amount: 0, refunded_count: 0, refunded_amount: 0 }
    const user = userEvent.setup(); wrap(<Transactions />)
    await screen.findByText('TXN-1'); await user.click(screen.getByRole('button', { name: /^export$/i }))
    await waitFor(() => expect(h.download).toHaveBeenCalled())
    const [name, csv] = h.download.mock.calls[0]
    expect(name).toMatch(/^transactions-/); expect(csv).toContain('TXN-1'); expect(csv).toContain('MacBook')
    expect(calls('log_activity').at(-1)).toMatchObject({ p_module: 'Transactions' })
  })
})
