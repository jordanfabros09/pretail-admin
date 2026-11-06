import { useEffect, useState } from 'react'
import { Pencil } from 'lucide-react'
import Modal from './ui/Modal'
import Button from './ui/Button'
import { Field, Select } from './ui/Field'
import { useToast } from './ui/Toast'
import { supabase } from '../lib/supabaseClient'
import { dbMessage, unwrap } from '../lib/db'
import useQuery from '../hooks/useQuery'

// Change a person's organization and role in one safe step (assign_staff in the database).
export default function AssignRoleModal({ person, onClose, onSaved }) {
  const toast = useToast()
  const [org, setOrg] = useState('')
  const [role, setRole] = useState('staff')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const orgs = useQuery(async () => person ? unwrap(await supabase.from('organizations').select('id,name').eq('is_active', true).order('name')) : [], [person?.id])
  useEffect(() => { if (person) { setOrg(person.organization_id || ''); setRole(person.role === 'org_manager' ? 'org_manager' : 'staff'); setError('') } }, [person])

  const submit = async () => {
    if (role === 'org_manager' && !org) return setError('A manager must belong to an organization.')
    setSaving(true); setError('')
    try {
      unwrap(await supabase.rpc('assign_staff', { p_user: person.id, p_role: role, p_org: org || null }))
      toast.success('Assignment saved', `${person.full_name}’s role and organization were updated.`)
      onSaved?.(); onClose()
    } catch (err) { setError(dbMessage(err)) }
    finally { setSaving(false) }
  }

  return (
    <Modal open={Boolean(person)} onClose={onClose} icon={Pencil} title="Assign role & organization" width="max-w-md"
      description={person ? `Update ${person.full_name}’s responsibilities and scope.` : ''}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={saving} onClick={submit}>Save changes</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[12px] text-danger sm:col-span-2">{error}</p>}
        <Field label="Organization" htmlFor="ar-org"><Select id="ar-org" value={org} onChange={(e) => setOrg(e.target.value)}>
          <option value="">All organizations</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></Field>
        <Field label="Role" htmlFor="ar-role"><Select id="ar-role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="staff">Staff</option><option value="org_manager">Organization Manager</option></Select></Field>
        <p className="text-[11px] text-ink-muted sm:col-span-2">Super Admin access can’t be granted from the app. It is set up once in Supabase.</p>
      </div>
    </Modal>
  )
}
