import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn(), update: vi.fn() }))
vi.mock('../lib/supabaseClient', () => {
  const chain = (rows = []) => { const c = { select: () => c, eq: () => c, neq: () => c, order: () => c, then: (r) => r({ data: rows, error: null }) }; return c }
  return {
    isSupabaseConfigured: true,
    supabase: {
      rpc: (...a) => h.rpc(...a),
      from: (table) => ({
        ...chain(table === 'organizations' ? [{ id: 'o1', name: 'Electronics' }] : table === 'v_staff' ? [{ id: 's1', full_name: 'Jordan Lee', email: 'j@x.co', role: 'org_manager' }] : []),
        insert: (...a) => { h.insert(table, ...a); return Promise.resolve({ error: null }) },
        update: (...a) => ({ eq: () => { h.update(table, ...a); return Promise.resolve({ error: null }) } }),
      }),
    },
  }
})

import StockModal from '../components/StockModal'
import OrgFormModal from '../components/OrgFormModal'
import ProductFormModal from '../components/ProductFormModal'
import { ToastProvider } from '../components/ui/Toast'

const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>)
const product = { id: 'p1', name: 'MacBook Air M4', stock_quantity: 10 }
beforeEach(() => { h.rpc.mockReset().mockResolvedValue({ data: {}, error: null }); h.insert.mockReset(); h.update.mockReset() })

describe('StockModal', () => {
  it('shows a live preview of the new stock level', async () => {
    wrap(<StockModal product={product} defaultType="restock" onClose={() => {}} />)
    await userEvent.type(screen.getByLabelText(/^quantity/i), '5')
    expect(screen.getByText(/new stock level/i).parentElement).toHaveTextContent('10 → new stock level 15')
  })
  it('requires a reason and blocks removing more than is in stock', async () => {
    const user = userEvent.setup()
    wrap(<StockModal product={product} defaultType="damage" onClose={() => {}} />)
    await user.type(screen.getByLabelText(/^quantity/i), '99')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    expect(await screen.findByText(/can’t go below zero/i)).toBeInTheDocument()
    expect(screen.getByText(/explain why/i)).toBeInTheDocument()
    expect(h.rpc).not.toHaveBeenCalled()
  })
  it('rejects zero and decimals', async () => {
    const user = userEvent.setup()
    wrap(<StockModal product={product} defaultType="restock" onClose={() => {}} />)
    await user.type(screen.getByLabelText(/^quantity/i), '2.5')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    expect(await screen.findByText(/whole number other than zero/i)).toBeInTheDocument()
  })
  it('sends the right values to adjust_stock (signed correction)', async () => {
    const user = userEvent.setup(); const onSaved = vi.fn(); const onClose = vi.fn()
    wrap(<StockModal product={product} defaultType="adjustment" onClose={onClose} onSaved={onSaved} />)
    await user.type(screen.getByLabelText(/^quantity/i), '-3')
    await user.type(screen.getByLabelText(/^reason/i), 'Recount')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('adjust_stock', { p_product_id: 'p1', p_type: 'adjustment', p_quantity: -3, p_reason: 'Recount', p_reference: null }))
    expect(onSaved).toHaveBeenCalled(); expect(onClose).toHaveBeenCalled()
  })
  it('sends a positive number for "damaged" (the database applies the minus sign)', async () => {
    const user = userEvent.setup()
    wrap(<StockModal product={product} defaultType="damage" onClose={() => {}} />)
    await user.type(screen.getByLabelText(/^quantity/i), '4')
    await user.type(screen.getByLabelText(/^reason/i), 'Water damage')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('adjust_stock', expect.objectContaining({ p_type: 'damage', p_quantity: 4 })))
  })
  it('shows the database’s own message when it refuses', async () => {
    h.rpc.mockResolvedValue({ data: null, error: { code: 'P0001', message: 'Stock cannot go below zero (current stock: 2)' } })
    const user = userEvent.setup()
    wrap(<StockModal product={product} defaultType="restock" onClose={() => {}} />)
    await user.type(screen.getByLabelText(/^quantity/i), '1')
    await user.type(screen.getByLabelText(/^reason/i), 'Delivery')
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Stock cannot go below zero (current stock: 2)')
  })
})

describe('OrgFormModal', () => {
  it('suggests a code from the name, validates, and creates the organization', async () => {
    const user = userEvent.setup(); const onSaved = vi.fn()
    wrap(<OrgFormModal open onClose={() => {}} onSaved={onSaved} />)
    await user.click(screen.getByRole('button', { name: /create organization/i }))
    expect(await screen.findByText(/enter the organization name/i)).toBeInTheDocument()
    await user.type(screen.getByLabelText(/organization name/i), 'Toys')
    expect(screen.getByLabelText(/^code/i)).toHaveValue('TO')
    await user.click(screen.getByRole('button', { name: /create organization/i }))
    await waitFor(() => expect(h.insert).toHaveBeenCalledWith('organizations', { name: 'Toys', description: null, manager_id: null, short_code: 'TO' }))
    expect(onSaved).toHaveBeenCalled()
  })
  it('does not let the code be changed when editing', () => {
    wrap(<OrgFormModal open org={{ id: 'o1', name: 'Electronics', short_code: 'EL', description: '', manager_id: null }} onClose={() => {}} />)
    expect(screen.getByLabelText(/^code/i)).toBeDisabled()
  })
})

describe('ProductFormModal', () => {
  it('validates price, SKU and organization before saving', async () => {
    const user = userEvent.setup()
    wrap(<ProductFormModal open onClose={() => {}} />)
    await user.type(screen.getByLabelText(/product name/i), 'Widget')
    await user.type(screen.getByLabelText(/^price/i), '12.999')
    await user.click(screen.getByRole('button', { name: /create product/i }))
    expect(await screen.findByText(/enter a sku/i)).toBeInTheDocument()
    expect(screen.getByText(/choose an organization/i)).toBeInTheDocument()
    expect(screen.getByText(/price like 49.99/i)).toBeInTheDocument()
    expect(h.insert).not.toHaveBeenCalled()
  })
  it('locks stock and organization when editing (stock is changed in Inventory)', () => {
    const p = { id: 'p1', name: 'Thing', sku: 'T-1', organization_id: 'o1', category_id: null, price: 9.5, stock_quantity: 4, reorder_threshold: 2, description: '' }
    wrap(<ProductFormModal open product={p} onClose={() => {}} />)
    expect(screen.getByLabelText(/current stock/i)).toBeDisabled()
    expect(screen.getByLabelText(/^organization/i)).toBeDisabled()
  })
  it('never sends stock when editing', async () => {
    const user = userEvent.setup()
    const p = { id: 'p1', name: 'Thing', sku: 'T-1', organization_id: 'o1', category_id: null, price: 9.5, stock_quantity: 4, reorder_threshold: 2, description: '' }
    wrap(<ProductFormModal open product={p} onClose={() => {}} />)
    await user.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(h.update).toHaveBeenCalled())
    expect(h.update.mock.calls[0][1]).not.toHaveProperty('stock_quantity')
    expect(h.update.mock.calls[0][1]).toMatchObject({ price: 9.5, sku: 'T-1' })
  })
})
