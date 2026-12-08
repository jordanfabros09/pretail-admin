import { useEffect, useState } from 'react'
import { Pencil, UserPlus } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Input, Select } from './ui/Field'
import { useToast } from './ui/Toast'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'

const EMPTY = { full_name: '', email: '', phone: '', status: 'active', notes: '' }

// Add or edit a customer. onSaved receives the saved customer row.
export default function CustomerFormModal({ open, customer, onClose, onSaved }) {
  const toast = useToast()
  const editing = Boolean(customer)
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    if (!open) return
    setErrors({})
    setForm(customer ? { full_name: customer.full_name, email: customer.email || '', phone: customer.phone || '', status: customer.status, notes: customer.notes || '' } : EMPTY)
  }, [open, customer])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e?.preventDefault()
    const er = {}
    if (form.full_name.trim().length < 2) er.full_name = 'Enter the customer’s name.'
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) er.email = 'Enter a valid email address.'
    if (form.phone.trim() && !/^[+()\d\s-]{7,20}$/.test(form.phone.trim())) er.phone = 'Enter a valid phone number.'
    setErrors(er)
    if (Object.keys(er).length) return
    setSaving(true)
    const payload = { full_name: form.full_name.trim(), email: form.email.trim() || null, phone: form.phone.trim() || null, status: form.status, notes: form.notes.trim() || null }
    try {
      const saved = unwrap(editing
        ? await supabase.from('customers').update(payload).eq('id', customer.id).select('*').single()
        : await supabase.from('customers').insert(payload).select('*').single())
      toast.success(editing ? 'Customer updated' : 'Customer added', `${payload.full_name} was saved.`)
      onSaved?.(saved); onClose()
    } catch (err) { setErrors({ form: err.code === '23505' ? 'A customer with that email already exists.' : dbMessage(err) }) }
    finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} icon={editing ? Pencil : UserPlus} title={editing ? `Edit ${customer.full_name}` : 'Add customer'} width="max-w-lg"
      description={editing ? 'Update contact details and account standing.' : 'Create a customer record for sales and history.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>{editing ? 'Save changes' : 'Add customer'}</Button></>}>
      <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
        {errors.form && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger sm:col-span-2">{errors.form}</p>}
        <Field label="Full name" htmlFor="c-name" error={errors.full_name}><Input id="c-name" value={form.full_name} onChange={set('full_name')} error={errors.full_name} autoFocus /></Field>
        <Field label="Status" htmlFor="c-status"><Select id="c-status" value={form.status} onChange={set('status')}><option value="active">Active</option><option value="vip">VIP</option><option value="inactive">Inactive</option></Select></Field>
        <Field label="Email" htmlFor="c-email" error={errors.email}><Input id="c-email" type="email" value={form.email} onChange={set('email')} error={errors.email} /></Field>
        <Field label="Phone" htmlFor="c-phone" error={errors.phone}><Input id="c-phone" value={form.phone} onChange={set('phone')} error={errors.phone} /></Field>
        <div className="sm:col-span-2"><Field label="Notes" htmlFor="c-notes"><Input id="c-notes" value={form.notes} onChange={set('notes')} placeholder="Optional" /></Field></div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}
