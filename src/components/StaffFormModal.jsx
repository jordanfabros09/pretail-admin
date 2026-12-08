import { useEffect, useState } from 'react'
import { UserPlus } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Input, Select } from './ui/Field'
import { useToast } from './ui/Toast'
import { callStaffAdmin } from '../lib/staffApi'
import { supabase } from '../lib/supabaseClient'
import { unwrap } from '../lib/db'
import useQuery from '../hooks/useQuery'

const EMPTY = { full_name: '', email: '', organization_id: '', role: 'staff' }

// Create a staff account. A secure server function sends the person an email invitation to set their own password.
export default function StaffFormModal({ open, onClose, onSaved }) {
  const toast = useToast()
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(false)
  const orgs = useQuery(async () => open ? unwrap(await supabase.from('organizations').select('id,name').eq('is_active', true).order('name')) : [], [open])
  useEffect(() => { if (open) { setForm(EMPTY); setErrors({}) } }, [open])
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e?.preventDefault()
    const er = {}
    if (form.full_name.trim().length < 2) er.full_name = 'Enter the person’s full name.'
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) er.email = 'Enter a valid email address.'
    if (form.role === 'org_manager' && !form.organization_id) er.organization_id = 'A manager must belong to an organization.'
    setErrors(er)
    if (Object.keys(er).length) return
    setSaving(true)
    try {
      await callStaffAdmin({ action: 'create', full_name: form.full_name.trim(), email: form.email.trim(), role: form.role, organization_id: form.organization_id || null })
      toast.success('Invitation sent', `${form.full_name.trim()} will receive an email to set their password.`)
      onSaved?.(); onClose()
    } catch (err) { setErrors({ form: err.message }) }
    finally { setSaving(false) }
  }

  return (
    <Modal open={open} onClose={onClose} icon={UserPlus} title="Add staff member" description="They’ll get an email invitation to choose their own password." width="max-w-lg"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>Send invitation</Button></>}>
      <form onSubmit={submit} noValidate className="grid gap-3 sm:grid-cols-2">
        {errors.form && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger sm:col-span-2">{errors.form}</p>}
        <Field label="Full name" htmlFor="sf-name" error={errors.full_name}><Input id="sf-name" value={form.full_name} onChange={set('full_name')} error={errors.full_name} autoFocus /></Field>
        <Field label="Email address" htmlFor="sf-email" error={errors.email}><Input id="sf-email" type="email" value={form.email} onChange={set('email')} error={errors.email} /></Field>
        <Field label="Organization" htmlFor="sf-org" error={errors.organization_id}>
          <Select id="sf-org" value={form.organization_id} onChange={set('organization_id')} error={errors.organization_id}>
            <option value="">All organizations</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
        <Field label="Role" htmlFor="sf-role"><Select id="sf-role" value={form.role} onChange={set('role')}><option value="staff">Staff</option><option value="org_manager">Organization Manager</option></Select></Field>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  )
}
