import { useEffect, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Input, Select } from './ui/Field'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'
import { useToast } from './ui/Toast'
import useQuery from '../hooks/useQuery'
import { useSettings } from '../context/SettingsContext'

const EMPTY = { name: '', sku: '', organization_id: '', category_id: '', new_category: '', price: '', stock_quantity: '0', reorder_threshold: '10', description: '' }
const NEW = '__new__'

// Add or edit a product. Pass `product` (a row from v_products) to edit. Stock is NOT editable here — see Inventory.
export default function ProductFormModal({ open, onClose, product, onSaved }) {
  const toast = useToast()
  const { settings } = useSettings()
  const editing = Boolean(product)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  const orgs = useQuery(async () => open ? unwrap(await supabase.from('organizations').select('id,name').eq('is_active', true).order('name')) : [], [open])
  const cats = useQuery(async () => open && form.organization_id
    ? unwrap(await supabase.from('categories').select('id,name').eq('organization_id', form.organization_id).order('name')) : [], [open, form.organization_id])

  useEffect(() => {
    if (!open) return
    setErrors({})
    setForm(product ? { name: product.name, sku: product.sku, organization_id: product.organization_id, category_id: product.category_id || '',
      new_category: '', price: String(product.price), stock_quantity: String(product.stock_quantity), reorder_threshold: String(product.reorder_threshold), description: product.description || '' } : { ...EMPTY, reorder_threshold: String(settings.low_stock_default_threshold) })
  }, [open, product]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value, ...(k === 'organization_id' ? { category_id: '', new_category: '' } : {}) }))

  const submit = async (e) => {
    e?.preventDefault()
    const er = {}
    if (form.name.trim().length < 2) er.name = 'Enter the product name.'
    if (form.sku.trim().length < 2) er.sku = 'Enter a SKU (at least 2 characters).'
    if (!form.organization_id) er.organization_id = 'Choose an organization.'
    if (!/^\d+(\.\d{1,2})?$/.test(form.price)) er.price = 'Enter a price like 49.99.'
    if (!editing && !/^\d+$/.test(form.stock_quantity)) er.stock_quantity = 'Enter a whole number (0 or more).'
    if (!/^\d+$/.test(form.reorder_threshold)) er.reorder_threshold = 'Enter a whole number (0 or more).'
    if (form.category_id === NEW && form.new_category.trim().length < 2) er.new_category = 'Enter the new category name.'
    setErrors(er)
    if (Object.keys(er).length) return

    setSaving(true)
    try {
      let categoryId = form.category_id || null
      if (categoryId === NEW) {
        const name = form.new_category.trim()
        const existing = cats.data?.find((c) => c.name.toLowerCase() === name.toLowerCase())
        categoryId = existing ? existing.id : unwrap(await supabase.from('categories').insert({ organization_id: form.organization_id, name }).select('id').single()).id
      }
      const payload = { name: form.name.trim(), sku: form.sku.trim(), description: form.description.trim() || null, category_id: categoryId,
        price: Number(form.price), reorder_threshold: Number(form.reorder_threshold) }
      unwrap(editing
        ? await supabase.from('products').update(payload).eq('id', product.id)
        : await supabase.from('products').insert({ ...payload, organization_id: form.organization_id, stock_quantity: Number(form.stock_quantity) }))
      toast.success(editing ? 'Product updated' : 'Product created', `${payload.name} was saved.`)
      onSaved?.(); onClose()
    } catch (err) { setErrors({ form: dbMessage(err) }) }
    finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} icon={editing ? Pencil : Plus} width="max-w-2xl"
      title={editing ? `Edit ${product.name}` : 'Add product'}
      description={editing ? 'Update catalog attributes. Inventory quantity is managed separately.' : 'Create a catalog item. Starting stock is recorded in the inventory history.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>{editing ? 'Save changes' : 'Create product'}</Button></>}>
      <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
        {errors.form && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger sm:col-span-2">{errors.form}</p>}
        <Field label="Product name" htmlFor="p-name" error={errors.name}><Input id="p-name" value={form.name} onChange={set('name')} error={errors.name} autoFocus /></Field>
        <Field label="SKU" htmlFor="p-sku" error={errors.sku}><Input id="p-sku" value={form.sku} onChange={set('sku')} error={errors.sku} /></Field>
        <Field label="Organization" htmlFor="p-org" error={errors.organization_id}>
          <Select id="p-org" value={form.organization_id} onChange={set('organization_id')} disabled={editing} error={errors.organization_id}>
            <option value="">Select…</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        </Field>
        <Field label="Category" htmlFor="p-cat">
          <Select id="p-cat" value={form.category_id} onChange={set('category_id')} disabled={!form.organization_id}>
            <option value="">No category</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}<option value={NEW}>+ New category…</option>
          </Select>
        </Field>
        {form.category_id === NEW && <div className="sm:col-span-2"><Field label="New category name" htmlFor="p-newcat" error={errors.new_category}><Input id="p-newcat" value={form.new_category} onChange={set('new_category')} error={errors.new_category} /></Field></div>}
        <Field label="Price (USD)" htmlFor="p-price" error={errors.price}><Input id="p-price" inputMode="decimal" value={form.price} onChange={set('price')} error={errors.price} placeholder="0.00" /></Field>
        <Field label="Low-stock threshold" htmlFor="p-th" error={errors.reorder_threshold}><Input id="p-th" inputMode="numeric" value={form.reorder_threshold} onChange={set('reorder_threshold')} error={errors.reorder_threshold} /></Field>
        <Field label={editing ? 'Current stock (change it in Inventory)' : 'Starting stock'} htmlFor="p-stock" error={errors.stock_quantity}>
          <Input id="p-stock" inputMode="numeric" value={form.stock_quantity} onChange={set('stock_quantity')} disabled={editing} error={errors.stock_quantity} /></Field>
        <div className="sm:col-span-2"><Field label="Description" htmlFor="p-desc"><Input id="p-desc" value={form.description} onChange={set('description')} placeholder="Optional" /></Field></div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}
