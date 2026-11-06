import { useEffect, useMemo, useState } from 'react'
import { ShoppingCart, Trash2, Plus, UserPlus } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import SearchBar from './ui/SearchBar'
import { Field, Input, Select } from './ui/Field'
import { Spinner } from './ui/States'
import CustomerFormModal from './CustomerFormModal'
import { useToast } from './ui/Toast'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { supabase } from '../lib/supabaseClient'
import { cleanSearch, dbMessage, unwrap } from '../lib/db'
import { money, PAYMENT_LABELS } from '../lib/format'

const EMPTY = { orgId: '', customer: null, lines: [], discount: '0', method: 'cash', reference: '', status: 'completed', notes: '' }

/**
 * Record a sale. Prices shown here are only a preview: the database function record_sale()
 * re-reads every price and checks stock itself, so the browser can never set a price.
 */
export default function RecordSaleModal({ open, onClose, onSaved, defaultOrg = '' }) {
  const toast = useToast()
  const [f, setF] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const [pSearch, setPSearch] = useState('')
  const [cSearch, setCSearch] = useState('')
  const [newCustomer, setNewCustomer] = useState(false)
  const pq = useDebounce(cleanSearch(pSearch)); const cq = useDebounce(cleanSearch(cSearch))

  useEffect(() => { if (open) { setF({ ...EMPTY, orgId: defaultOrg !== 'all' ? defaultOrg : '' }); setErrors({}); setPSearch(''); setCSearch('') } }, [open, defaultOrg])

  const orgs = useQuery(async () => open ? unwrap(await supabase.from('organizations').select('id,name').eq('is_active', true).order('name')) : [], [open])
  const products = useQuery(async () => {
    if (!open || !f.orgId) return []
    let q = supabase.from('v_products').select('id,name,sku,price,stock_quantity').eq('organization_id', f.orgId).eq('is_active', true).gt('stock_quantity', 0)
    if (pq) q = q.or(`name.ilike.%${pq}%,sku.ilike.%${pq}%`)
    return unwrap(await q.order('name').limit(6))
  }, [open, f.orgId, pq])
  const customers = useQuery(async () => {
    if (!open || cq.length < 2) return []
    return unwrap(await supabase.from('customers').select('id,full_name,customer_code,email').or(`full_name.ilike.%${cq}%,email.ilike.%${cq}%,customer_code.ilike.%${cq}%`).limit(5))
  }, [open, cq])

  const subtotal = useMemo(() => f.lines.reduce((s, l) => s + l.product.price * l.qty, 0), [f.lines])
  const discount = Number(f.discount) || 0
  const total = subtotal - discount

  const addLine = (p) => setF((s) => {
    const existing = s.lines.find((l) => l.product.id === p.id)
    return { ...s, lines: existing ? s.lines.map((l) => l.product.id === p.id ? { ...l, qty: Math.min(l.qty + 1, p.stock_quantity) } : l) : [...s.lines, { product: p, qty: 1 }] }
  })
  const setQty = (id, v) => setF((s) => ({ ...s, lines: s.lines.map((l) => l.product.id === id ? { ...l, qty: v } : l) }))

  const submit = async () => {
    const er = {}
    if (!f.orgId) er.org = 'Choose an organization.'
    if (f.lines.length === 0) er.lines = 'Add at least one product.'
    f.lines.forEach((l) => {
      if (!Number.isInteger(Number(l.qty)) || Number(l.qty) < 1) er.lines = 'Every quantity must be a whole number of 1 or more.'
      else if (Number(l.qty) > l.product.stock_quantity) er.lines = `Only ${l.product.stock_quantity} of ${l.product.name} in stock.`
    })
    if (!/^\d+(\.\d{1,2})?$/.test(f.discount) || discount > subtotal) er.discount = 'Enter a discount between 0 and the subtotal.'
    setErrors(er)
    if (Object.keys(er).length) return
    setSaving(true)
    try {
      const txn = unwrap(await supabase.rpc('record_sale', {
        p_organization_id: f.orgId, p_customer_id: f.customer?.id ?? null,
        p_items: f.lines.map((l) => ({ product_id: l.product.id, quantity: Number(l.qty) })),   // no prices are sent
        p_payment_method: f.method, p_payment_reference: f.reference.trim() || null, p_discount: discount, p_status: f.status, p_notes: f.notes.trim() || null,
      }))
      toast.success('Sale recorded', `${txn?.txn_code ?? 'Transaction'} · ${money(total)}. Stock was updated.`)
      onSaved?.(); onClose()
    } catch (err) { setErrors({ form: dbMessage(err) }) }
    finally { setSaving(false) }
  }

  return (
    <>
      <Modal open={open} onClose={onClose} icon={ShoppingCart} width="max-w-3xl" title="Record sale" description="Saves the sale and updates stock in one step."
        footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>Record sale · {money(Math.max(total, 0))}</Button></>}>
        <div className="grid gap-4 md:grid-cols-2">
          {errors.form && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger md:col-span-2">{errors.form}</p>}
          <Field label="Organization" htmlFor="rs-org" error={errors.org}>
            <Select id="rs-org" value={f.orgId} error={errors.org} onChange={(e) => setF({ ...f, orgId: e.target.value, lines: [] })}>
              <option value="">Select…</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>

          <div>
            <span className="field-label">Customer</span>
            {f.customer ? (
              <div className="flex h-10 items-center justify-between rounded-lg border border-line bg-surface px-3 text-[12px]"><span>{f.customer.full_name} <span className="text-ink-faint">{f.customer.customer_code}</span></span>
                <button onClick={() => setF({ ...f, customer: null })} className="text-brand hover:underline">Change</button></div>
            ) : (
              <div className="flex flex-col gap-1.5">
                <div className="flex gap-2"><SearchBar value={cSearch} onChange={setCSearch} placeholder="Search customer (blank = walk-in)…" />
                  <Button icon={UserPlus} onClick={() => setNewCustomer(true)} aria-label="New customer" className="h-10 px-3" /></div>
                {cq.length >= 2 && !customers.loading && (
                  <ul className="rounded-lg border border-line">{customers.data?.length === 0 ? <li className="px-3 py-2 text-[11px] text-ink-muted">No customers found.</li> : customers.data?.map((c) => (
                    <li key={c.id}><button onClick={() => { setF({ ...f, customer: c }); setCSearch('') }} className="w-full px-3 py-2 text-left text-[12px] hover:bg-surface">{c.full_name} <span className="text-ink-faint">{c.customer_code}</span></button></li>))}</ul>)}
              </div>)}
          </div>

          <div className="md:col-span-2">
            <span className="field-label">Products</span>
            <SearchBar value={pSearch} onChange={setPSearch} placeholder={f.orgId ? 'Search products in stock…' : 'Choose an organization first'} />
            {f.orgId && (products.loading ? <Spinner /> : (
              <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">{products.data?.map((p) => (
                <li key={p.id}><button onClick={() => addLine(p)} className="flex w-full items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-left text-[12px] hover:bg-surface">
                  <span className="min-w-0 truncate">{p.name}<span className="block text-[10px] text-ink-muted">{money(p.price)} · {p.stock_quantity} in stock</span></span><Plus size={14} className="shrink-0 text-brand" /></button></li>))}</ul>))}
            {errors.lines && <p role="alert" className="mt-1 text-[11px] text-danger">{errors.lines}</p>}
          </div>

          {f.lines.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-line md:col-span-2">
              <table className="w-full min-w-[420px] text-[12px]"><thead className="bg-surface"><tr><th className="th">Item</th><th className="th">Price</th><th className="th w-24">Qty</th><th className="th">Total</th><th className="th" /></tr></thead>
                <tbody>{f.lines.map((l) => (<tr key={l.product.id} className="border-t border-line"><td className="td">{l.product.name}</td><td className="td">{money(l.product.price)}</td>
                  <td className="td"><Input aria-label={`Quantity of ${l.product.name}`} inputMode="numeric" value={l.qty} onChange={(e) => setQty(l.product.id, e.target.value.replace(/\D/g, ''))} className="h-8 w-20" /></td>
                  <td className="td font-bold text-ink">{money(l.product.price * (Number(l.qty) || 0))}</td>
                  <td className="td"><button aria-label={`Remove ${l.product.name}`} onClick={() => setF((s) => ({ ...s, lines: s.lines.filter((x) => x.product.id !== l.product.id) }))} className="text-ink-faint hover:text-danger"><Trash2 size={14} /></button></td></tr>))}</tbody></table>
            </div>)}

          <Field label="Payment method" htmlFor="rs-method"><Select id="rs-method" value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{Object.entries(PAYMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Payment reference (optional)" htmlFor="rs-ref"><Input id="rs-ref" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder="e.g. Visa ending 4012" /></Field>
          <Field label="Discount (USD)" htmlFor="rs-disc" error={errors.discount}><Input id="rs-disc" inputMode="decimal" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} error={errors.discount} /></Field>
          <Field label="Status" htmlFor="rs-status"><Select id="rs-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="completed">Completed (paid)</option><option value="pending">Pending (payment not yet received)</option></Select></Field>
          <div className="md:col-span-2"><Field label="Notes (optional)" htmlFor="rs-notes"><Input id="rs-notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field></div>

          <dl className="space-y-1 rounded-lg bg-surface p-3 text-[12px] md:col-span-2" aria-live="polite">
            <div className="flex justify-between"><dt className="text-ink-muted">Subtotal</dt><dd>{money(subtotal)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-muted">Discount</dt><dd>−{money(discount)}</dd></div>
            <div className="flex justify-between text-[14px] font-bold text-ink"><dt>Total</dt><dd>{money(Math.max(total, 0))}</dd></div>
          </dl>
        </div>
      </Modal>
      <CustomerFormModal open={newCustomer} onClose={() => setNewCustomer(false)} onSaved={(c) => setF((s) => ({ ...s, customer: c }))} />
    </>
  )
}
