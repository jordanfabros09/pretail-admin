import { useEffect, useState } from 'react'
import { Pencil } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Input, Select } from './ui/Field'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'
import { useToast } from './ui/Toast'
import { num } from '../lib/format'

export const STOCK_TYPES = [
  { value: 'restock', label: 'Add stock (delivery / restock)', sign: 1 },
  { value: 'return', label: 'Customer return', sign: 1 },
  { value: 'damage', label: 'Remove stock (damaged / lost)', sign: -1 },
  { value: 'adjustment', label: 'Count correction (+ or −)', sign: 0 },
]

// Record a stock change. The database function adjust_stock() does the work, checks the rules and writes the history.
export default function StockModal({ product, defaultType = 'restock', onClose, onSaved }) {
  const toast = useToast()
  const [type, setType] = useState(defaultType)
  const [qty, setQty] = useState('')
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  useEffect(() => { if (product) { setType(defaultType); setQty(''); setReason(''); setReference(''); setErrors({}) } }, [product, defaultType])

  const cfg = STOCK_TYPES.find((t) => t.value === type)
  const n = Number(qty)
  const valid = /^-?\d+$/.test(qty) && n !== 0
  const delta = !valid ? 0 : cfg.sign === -1 ? -Math.abs(n) : cfg.sign === 1 ? Math.abs(n) : n
  const after = product ? product.stock_quantity + delta : 0

  const submit = async (e) => {
    e?.preventDefault()
    const er = {}
    if (!valid) er.qty = 'Enter a whole number other than zero.'
    else if (cfg.sign !== 0 && n < 0) er.qty = 'Enter a positive number for this type of change.'
    else if (after < 0) er.qty = `Stock can’t go below zero (current stock: ${product.stock_quantity}).`
    if (reason.trim().length < 3) er.reason = 'Please explain why (at least 3 characters).'
    setErrors(er)
    if (Object.keys(er).length) return
    setSaving(true)
    try {
      unwrap(await supabase.rpc('adjust_stock', { p_product_id: product.id, p_type: type, p_quantity: cfg.sign === 0 ? n : Math.abs(n), p_reason: reason.trim(), p_reference: reference.trim() || null }))
      toast.success('Stock updated', `${product.name}: ${product.stock_quantity} → ${after}. The change was added to inventory history.`)
      onSaved?.(); onClose()
    } catch (err) { setErrors({ form: dbMessage(err) }) }
    finally { setSaving(false) }
  }

  return (
    <Modal open={Boolean(product)} onClose={onClose} icon={Pencil} title={`Update stock · ${product?.name ?? ''}`}
      description="Record a stock adjustment. This change will be added to inventory history." width="max-w-lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>Save changes</Button></>}>
      <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
        {errors.form && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger sm:col-span-2">{errors.form}</p>}
        <Field label="Adjustment type" htmlFor="s-type"><Select id="s-type" value={type} onChange={(e) => setType(e.target.value)}>{STOCK_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</Select></Field>
        <Field label="Quantity" htmlFor="s-qty" error={errors.qty}><Input id="s-qty" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} error={errors.qty} autoFocus placeholder={cfg.sign === 0 ? 'e.g. -3 or 5' : 'e.g. 42'} /></Field>
        <div className="sm:col-span-2"><Field label="Reason" htmlFor="s-reason" error={errors.reason}><Input id="s-reason" value={reason} onChange={(e) => setReason(e.target.value)} error={errors.reason} placeholder="e.g. Supplier shipment received" /></Field></div>
        <div className="sm:col-span-2"><Field label="Reference (optional)" htmlFor="s-ref"><Input id="s-ref" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. PO-84921" /></Field></div>
        <p className="rounded-lg bg-surface px-3 py-2 text-[12px] text-ink-2 sm:col-span-2" aria-live="polite">
          Current stock <b>{num(product?.stock_quantity)}</b>{valid && <> → new stock level <b className={after < 0 ? 'text-danger' : 'text-ink'}>{num(after)}</b></>}
        </p>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}
