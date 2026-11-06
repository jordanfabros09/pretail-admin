import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn(), insert: vi.fn(), data: {} }))
vi.mock('../lib/supabaseClient', () => {
  const chain = (table) => {
    const c = {}
    for (const m of ['select', 'eq', 'neq', 'gt', 'or', 'order', 'limit', 'contains', 'in', 'range']) c[m] = () => c
    c.then = (res) => res({ data: h.data[table] ?? [], error: null })
    c.insert = (...a) => { h.insert(table, ...a); const r = { select: () => ({ single: async () => ({ data: { id: 'new-c', full_name: a[0].full_name, customer_code: 'CUS-1' }, error: null }) }), then: (res) => res({ error: null }) }; return r }
    return c
  }
  return { isSupabaseConfigured: true, supabase: { from: chain, rpc: (...a) => h.rpc(...a), functions: { invoke: (...a) => h.invoke(...a) } } }
})

import RecordSaleModal from '../components/RecordSaleModal'
import StaffFormModal from '../components/StaffFormModal'
import AssignRoleModal from '../components/AssignRoleModal'
import CustomerFormModal from '../components/CustomerFormModal'
import TransactionDetail from '../components/TransactionDetail'
import { callStaffAdmin } from '../lib/staffApi'
import { ToastProvider } from '../components/ui/Toast'

const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>)
beforeEach(() => {
  h.rpc.mockReset().mockResolvedValue({ data: { txn_code: 'TXN-1' }, error: null }); h.invoke.mockReset(); h.insert.mockReset()
  h.data = {
    organizations: [{ id: 'o1', name: 'Electronics' }],
    v_products: [{ id: 'p1', name: 'MacBook Air', sku: 'EL-1', price: 1199, stock_quantity: 3 }],
    transaction_items: [{ id: 'i1', product_name: 'MacBook Air', sku: 'EL-1', quantity: 2, unit_price: 1199, line_total: 2398 }],
  }
})

describe('RecordSaleModal', () => {
  const open = () => wrap(<RecordSaleModal open defaultOrg="o1" onClose={() => {}} onSaved={() => {}} />)
  it('refuses an empty sale', async () => {
    open(); await userEvent.click(screen.getByRole('button', { name: /^record sale/i }))
    expect(await screen.findByText(/add at least one product/i)).toBeInTheDocument(); expect(h.rpc).not.toHaveBeenCalled()
  })
  it('totals the sale, never sends prices, and sends only product ids + quantities', async () => {
    const user = userEvent.setup(); open()
    await user.click(await screen.findByRole('button', { name: /macbook air/i }))
    await user.clear(screen.getByLabelText(/quantity of macbook air/i)); await user.type(screen.getByLabelText(/quantity of macbook air/i), '2')
    await user.clear(screen.getByLabelText(/discount/i)); await user.type(screen.getByLabelText(/discount/i), '48')
    expect(screen.getByText('Total', { selector: 'dt' }).nextSibling).toHaveTextContent('$2,350.00')       // 2 × 1,199 − 48
    await user.click(screen.getByRole('button', { name: /^record sale/i }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalled())
    const [name, args] = h.rpc.mock.calls[0]
    expect(name).toBe('record_sale')
    expect(args.p_items).toEqual([{ product_id: 'p1', quantity: 2 }])
    expect(JSON.stringify(args)).not.toMatch(/1199|price/i)
    expect(args).toMatchObject({ p_organization_id: 'o1', p_customer_id: null, p_discount: 48, p_payment_method: 'cash', p_status: 'completed' })
  })
  it('blocks a quantity above the stock on hand', async () => {
    const user = userEvent.setup(); open()
    await user.click(await screen.findByRole('button', { name: /macbook air/i }))
    await user.clear(screen.getByLabelText(/quantity of macbook air/i)); await user.type(screen.getByLabelText(/quantity of macbook air/i), '9')
    await user.click(screen.getByRole('button', { name: /^record sale/i }))
    expect(await screen.findByText(/only 3 of macbook air in stock/i)).toBeInTheDocument(); expect(h.rpc).not.toHaveBeenCalled()
  })
  it('rejects a discount larger than the subtotal', async () => {
    const user = userEvent.setup(); open()
    await user.click(await screen.findByRole('button', { name: /macbook air/i }))
    await user.clear(screen.getByLabelText(/discount/i)); await user.type(screen.getByLabelText(/discount/i), '5000')
    await user.click(screen.getByRole('button', { name: /^record sale/i }))
    expect(await screen.findByText(/between 0 and the subtotal/i)).toBeInTheDocument(); expect(h.rpc).not.toHaveBeenCalled()
  })
  it('shows the database’s refusal (e.g. someone else bought the stock first)', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'Not enough stock for MacBook Air (available: 1, requested: 2)' } })
    const user = userEvent.setup(); open()
    await user.click(await screen.findByRole('button', { name: /macbook air/i }))
    await user.click(screen.getByRole('button', { name: /^record sale/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent(/Not enough stock for MacBook Air/)
  })
})

describe('StaffFormModal + staff API', () => {
  it('validates, then calls the secure function (never a Super Admin role)', async () => {
    h.invoke.mockResolvedValue({ data: { ok: true }, error: null })
    const user = userEvent.setup(); wrap(<StaffFormModal open onClose={() => {}} onSaved={() => {}} />)
    await user.click(screen.getByRole('button', { name: /send invitation/i }))
    expect(await screen.findByText(/full name/i, { selector: 'p' })).toBeInTheDocument(); expect(h.invoke).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText(/full name/i), 'Sam Rivera'); await user.type(screen.getByLabelText(/email/i), 'sam@pretail.co')
    expect(within(screen.getByLabelText(/^role/i)).queryByText(/super/i)).toBeNull()
    await user.click(screen.getByRole('button', { name: /send invitation/i }))
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith('staff-admin', { body: { action: 'create', full_name: 'Sam Rivera', email: 'sam@pretail.co', role: 'staff', organization_id: null } }))
  })
  it('requires an organization for managers', async () => {
    const user = userEvent.setup(); wrap(<StaffFormModal open onClose={() => {}} />)
    await user.type(screen.getByLabelText(/full name/i), 'Sam Rivera'); await user.type(screen.getByLabelText(/email/i), 'sam@pretail.co')
    await user.selectOptions(screen.getByLabelText(/^role/i), 'org_manager')
    await user.click(screen.getByRole('button', { name: /send invitation/i }))
    expect(await screen.findByText(/manager must belong to an organization/i)).toBeInTheDocument(); expect(h.invoke).not.toHaveBeenCalled()
  })
  it('shows the function’s own error message', async () => {
    h.invoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ error: 'A user with that email already exists.' }) } } })
    await expect(callStaffAdmin({ action: 'create' })).rejects.toThrow('A user with that email already exists.')
  })
  it('explains what to do when the function is not deployed', async () => {
    h.invoke.mockResolvedValue({ data: null, error: { context: { json: async () => ({ code: 'NOT_FOUND' }) } } })
    await expect(callStaffAdmin({})).rejects.toThrow(/Edge Function is deployed/)
  })
})

describe('AssignRoleModal', () => {
  it('assigns through the atomic database function', async () => {
    const user = userEvent.setup(); const onSaved = vi.fn()
    wrap(<AssignRoleModal person={{ id: 'u1', full_name: 'Nora Okafor', role: 'staff', organization_id: 'o1' }} onClose={() => {}} onSaved={onSaved} />)
    await user.selectOptions(screen.getByLabelText(/^role/i), 'org_manager')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('assign_staff', { p_user: 'u1', p_role: 'org_manager', p_org: 'o1' }))
    expect(onSaved).toHaveBeenCalled()
  })
})

describe('CustomerFormModal', () => {
  it('validates email and phone, then saves', async () => {
    const user = userEvent.setup(); const onSaved = vi.fn()
    wrap(<CustomerFormModal open onClose={() => {}} onSaved={onSaved} />)
    await user.type(screen.getByLabelText(/full name/i), 'Ava Stone'); await user.type(screen.getByLabelText(/email/i), 'not-an-email'); await user.type(screen.getByLabelText(/phone/i), 'abc')
    await user.click(screen.getByRole('button', { name: /add customer/i }))
    expect(await screen.findByText(/valid email/i)).toBeInTheDocument(); expect(screen.getByText(/valid phone/i)).toBeInTheDocument(); expect(h.insert).not.toHaveBeenCalled()
    await user.clear(screen.getByLabelText(/email/i)); await user.type(screen.getByLabelText(/email/i), 'ava@x.co'); await user.clear(screen.getByLabelText(/phone/i))
    await user.click(screen.getByRole('button', { name: /add customer/i }))
    await waitFor(() => expect(h.insert).toHaveBeenCalledWith('customers', { full_name: 'Ava Stone', email: 'ava@x.co', phone: null, status: 'active', notes: null }))
    expect(onSaved).toHaveBeenCalled()
  })
})

describe('TransactionDetail status actions', () => {
  const base = { id: 't1', txn_code: 'TXN-1', occurred_at: '2026-09-29T09:36:00Z', subtotal: 2398, discount: 48, total: 2350, payment_method: 'visa', payment_reference: 'Visa ending 4012', organization_name: 'Electronics' }
  it('pending: offers Mark completed and Cancel', () => {
    wrap(<TransactionDetail txn={{ ...base, status: 'pending' }} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: /mark completed/i })).toBeInTheDocument(); expect(screen.getByRole('button', { name: /^cancel$/i })).toBeInTheDocument()
  })
  it('completed: offers only Refund', () => {
    wrap(<TransactionDetail txn={{ ...base, status: 'completed' }} onClose={() => {}} />)
    expect(screen.getByRole('button', { name: /refund/i })).toBeInTheDocument(); expect(screen.queryByRole('button', { name: /mark completed/i })).toBeNull()
  })
  it.each(['refunded', 'cancelled'])('%s: history is locked — no status buttons', (status) => {
    wrap(<TransactionDetail txn={{ ...base, status }} onClose={() => {}} />)
    expect(screen.queryByRole('button', { name: /refund|cancel$|mark completed/i })).toBeNull()
    expect(screen.getByRole('button', { name: /print receipt/i })).toBeInTheDocument()
  })
  it('asks for confirmation, then calls set_transaction_status', async () => {
    const user = userEvent.setup(); const onChanged = vi.fn()
    wrap(<TransactionDetail txn={{ ...base, status: 'completed' }} onClose={() => {}} onChanged={onChanged} />)
    await user.click(screen.getByRole('button', { name: /refund/i }))
    expect(h.rpc).not.toHaveBeenCalled()
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^refund$/i }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('set_transaction_status', { p_txn_id: 't1', p_new_status: 'refunded' }))
    expect(onChanged).toHaveBeenCalled()
  })
  it('shows the line items and totals', async () => {
    wrap(<TransactionDetail txn={{ ...base, status: 'completed' }} onClose={() => {}} />)
    expect(await screen.findByText(/macbook air/i)).toBeInTheDocument(); expect(screen.getByText('−$48.00')).toBeInTheDocument(); expect(screen.getByText('$2,350.00')).toBeInTheDocument()
  })
})
