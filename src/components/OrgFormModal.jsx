import { useEffect, useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Input, Select } from './ui/Field'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'
import { useToast } from './ui/Toast'
import useQuery from '../hooks/useQuery'

const suggestCode = (name) => name.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase()

// Add or edit an organization. Pass `org` to edit.
export default function OrgFormModal({ open, onClose, org, onSaved }) {
  const toast = useToast()
  const editing = Boolean(org)
  const [form, setForm] = useState({ name: '', short_code: '', description: '', manager_id: '' })
  const [codeTouched, setCodeTouched] = useState(false)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)

  const { data: staff } = useQuery(async () => open
    ? unwrap(await supabase.from('v_staff').select('id, full_name, email, role').eq('is_active', true).neq('role', 'super_admin').order('full_name'))
    : [], [open])

  useEffect(() => {
    if (!open) return
    setForm(org ? { name: org.name, short_code: org.short_code, description: org.description || '', manager_id: org.manager_id || '' }
                : { name: '', short_code: '', description: '', manager_id: '' })
    setErrors({}); setCodeTouched(false)
  }, [open, org])

  const set = (k) => (e) => {
    const v = e.target.value
    setForm((f) => {
      const next = { ...f, [k]: v }
      if (k === 'name' && !editing && !codeTouched) next.short_code = suggestCode(v)
      return next
    })
  }

  const submit = async (e) => {
    e?.preventDefault()
    const er = {}
    if (form.name.trim().length < 2) er.name = 'Enter the organization name (at least 2 characters).'
    if (!editing && !/^[A-Z]{2,4}$/.test(form.short_code)) er.short_code = 'Use 2–4 capital letters, e.g. EL.'
    setErrors(er)
    if (Object.keys(er).length) return
    setSaving(true)
    const payload = { name: form.name.trim(), description: form.description.trim() || null, manager_id: form.manager_id || null }
    try {
      unwrap(editing
        ? await supabase.from('organizations').update(payload).eq('id', org.id)
        : await supabase.from('organizations').insert({ ...payload, short_code: form.short_code }))
      toast.success(editing ? 'Organization updated' : 'Organization created', `${payload.name} was saved and logged in the audit trail.`)
      onSaved?.(); onClose()
    } catch (err) { setErrors({ form: dbMessage(err) }) }
    finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} icon={editing ? Pencil : Plus}
      title={editing ? `Edit ${org.name}` : 'Add organization'}
      description={editing ? 'Update organization information and manager assignment.' : 'Create a new business unit.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>{editing ? 'Save changes' : 'Create organization'}</Button></>}>
      <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
        {errors.form && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger sm:col-span-2">{errors.form}</p>}
        <Field label="Organization name" htmlFor="o-name" error={errors.name}><Input id="o-name" value={form.name} onChange={set('name')} error={errors.name} autoFocus /></Field>
        <Field label="Code" htmlFor="o-code" error={errors.short_code}>
          <Input id="o-code" value={form.short_code} disabled={editing} maxLength={4} error={errors.short_code}
            onChange={(e) => { setCodeTouched(true); setForm((f) => ({ ...f, short_code: e.target.value.toUpperCase() })) }} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Manager" htmlFor="o-mgr">
            <Select id="o-mgr" value={form.manager_id} onChange={set('manager_id')}>
              <option value="">No manager assigned</option>
              {staff?.map((s) => <option key={s.id} value={s.id}>{s.full_name || s.email} ({s.role === 'org_manager' ? 'Manager' : 'Staff'})</option>)}
            </Select>
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Field label="Description" htmlFor="o-desc"><Input id="o-desc" value={form.description} onChange={set('description')} placeholder="Optional" /></Field>
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}
