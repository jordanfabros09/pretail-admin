import { useState } from 'react'
import { UserPlus, Pencil, KeyRound, Power, PowerOff, ShieldCheck, Users as UsersIcon, UserCheck, Briefcase } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import DataTable from '../components/ui/DataTable'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import RowMenu from '../components/ui/RowMenu'
import Avatar from '../components/ui/Avatar'
import { ActiveBadge, RoleBadge } from '../components/ui/Badges'
import { ConfirmDialog } from '../components/ui/Modal'
import { EmptyState } from '../components/ui/States'
import StaffFormModal from '../components/StaffFormModal'
import AssignRoleModal from '../components/AssignRoleModal'
import { useToast } from '../components/ui/Toast'
import { useAuth } from '../context/AuthContext'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { supabase } from '../lib/supabaseClient'
import { cleanSearch, unwrap } from '../lib/db'
import { callStaffAdmin } from '../lib/staffApi'
import { formatShortDateTime, num } from '../lib/format'

const PAGE = 10

function Kpi({ icon: Icon, tone, value, label }) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${tone}`}><Icon size={17} /></div>
      <div className="leading-tight"><p className="text-[20px] text-ink">{value}</p><p className="text-[11px] text-ink-muted">{label}</p></div>
    </Card>
  )
}

export default function Users() {
  const toast = useToast()
  const { profile: me } = useAuth()
  const [search, setSearch] = useState('')
  const [org, setOrg] = useState('all')
  const [role, setRole] = useState('all')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [adding, setAdding] = useState(false)
  const [assigning, setAssigning] = useState(null)
  const [toToggle, setToToggle] = useState(null)
  const [busy, setBusy] = useState(false)
  const q = useDebounce(cleanSearch(search))

  const orgs = useQuery(async () => unwrap(await supabase.from('organizations').select('id,name').order('name')), [])
  const kpis = useQuery(async () => unwrap(await supabase.from('v_staff').select('id,role,is_active').limit(5000)), [])
  const list = useQuery(async () => {
    let query = supabase.from('v_staff').select('*', { count: 'exact' })
    if (q) query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,staff_code.ilike.%${q}%`)
    if (org === 'none') query = query.is('organization_id', null); else if (org !== 'all') query = query.eq('organization_id', org)
    if (role !== 'all') query = query.eq('role', role)
    if (status !== 'all') query = query.eq('is_active', status === 'active')
    return unwrap(await query.order('staff_code').range((page - 1) * PAGE, page * PAGE - 1))
  }, [q, org, role, status, page])

  const all = kpis.data ?? []
  const count = (fn) => num(all.filter(fn).length)
  const reload = () => { list.reload(); kpis.reload() }
  const change = (setter) => (v) => { setter(v); setPage(1) }
  const hasFilters = Boolean(search || org !== 'all' || role !== 'all' || status !== 'all')
  const protectedRow = (p) => p.role === 'super_admin' || p.id === me?.id

  const sendReset = async (p) => {
    const { error } = await supabase.auth.resetPasswordForEmail(p.email, { redirectTo: `${window.location.origin}/reset-password` })
    if (error) return toast.error('Couldn’t send the reset email', 'Please try again in a few minutes.')
    supabase.rpc('log_activity', { p_action: `Sent password reset to ${p.full_name}`, p_module: 'Users & Staff' })
    toast.success('Password reset email sent', `A reset link was sent to ${p.email}.`)
  }

  const toggle = async () => {
    setBusy(true)
    try {
      await callStaffAdmin({ action: 'set_active', user_id: toToggle.id, active: !toToggle.is_active })
      toast.success(toToggle.is_active ? 'Account deactivated' : 'Account reactivated', `${toToggle.full_name} was updated.`)
      setToToggle(null); reload()
    } catch (err) { toast.error('Couldn’t update the account', err.message) }
    finally { setBusy(false) }
  }

  const columns = [
    { key: 'staff_code', header: 'Staff ID' },
    { key: 'name', header: 'Name / email', render: (p) => (<div className="flex items-center gap-2.5"><Avatar name={p.full_name || p.email} tone={p.role === 'super_admin' ? 'violet' : 'blue'} />
      <div className="leading-tight"><p className="text-[12px] text-ink">{p.full_name}</p><p className="text-[10px] text-ink-muted">{p.email}</p></div></div>) },
    { key: 'org', header: 'Organization', render: (p) => p.organization_name ?? 'All organizations' },
    { key: 'role', header: 'Role', render: (p) => <RoleBadge role={p.role} /> },
    { key: 'is_active', header: 'Account status', render: (p) => <ActiveBadge active={p.is_active} /> },
    { key: 'last_login_at', header: 'Last login', render: (p) => formatShortDateTime(p.last_login_at) },
    { key: 'actions', header: 'Actions', render: (p) => (
      <div className="flex items-center gap-0.5">
        <button aria-label={`Assign role for ${p.full_name}`} disabled={protectedRow(p)} onClick={() => setAssigning(p)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"><Pencil size={15} /></button>
        <button aria-label={`Send password reset to ${p.full_name}`} disabled={p.id === me?.id} onClick={() => sendReset(p)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"><KeyRound size={15} /></button>
        {!protectedRow(p) && <RowMenu items={[p.is_active ? { label: 'Deactivate', icon: PowerOff, danger: true, onClick: () => setToToggle(p) } : { label: 'Reactivate', icon: Power, onClick: () => setToToggle(p) }]} />}
      </div>) },
  ]

  return (
    <>
      <PageHeader crumb="People / Users & Staff" title="Users & staff" description="Provision accounts, assign organizational access, roles, and security actions."
        actions={<Button variant="primary" icon={UserPlus} onClick={() => setAdding(true)}>Add staff member</Button>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={ShieldCheck} tone="bg-violet-soft text-violet" value={count((u) => u.role === 'super_admin')} label="Super Admin" />
        <Kpi icon={Briefcase} tone="bg-brand-soft text-brand" value={count((u) => u.role === 'org_manager')} label="Organization Managers" />
        <Kpi icon={UsersIcon} tone="bg-surface text-ink-2" value={count((u) => u.role === 'staff')} label="Staff" />
        <Kpi icon={UserCheck} tone="bg-success-soft text-success" value={count((u) => u.is_active)} label="Active accounts" />
      </div>

      <FilterBar search={search} onSearch={change(setSearch)} searchPlaceholder="Search by name, email or ID…" hasFilters={hasFilters}
        onClear={() => { setSearch(''); setOrg('all'); setRole('all'); setStatus('all'); setPage(1) }}
        selects={[
          { label: 'Organization', value: org, onChange: change(setOrg), options: [['all', 'All organizations'], ['none', 'Company-wide (no organization)'], ...(orgs.data ?? []).map((o) => [o.id, o.name])] },
          { label: 'Role', value: role, onChange: change(setRole), options: [['all', 'All roles'], ['super_admin', 'Super Admin'], ['org_manager', 'Organization Manager'], ['staff', 'Staff']] },
          { label: 'Account status', value: status, onChange: change(setStatus), options: [['all', 'All account statuses'], ['active', 'Active'], ['inactive', 'Deactivated']] },
        ]} />

      <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={<EmptyState icon={UsersIcon} title={hasFilters ? 'No people match your filters' : 'No staff yet'} message="Add a staff member to send them an invitation." />}
        footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />

      <StaffFormModal open={adding} onClose={() => setAdding(false)} onSaved={reload} />
      <AssignRoleModal person={assigning} onClose={() => setAssigning(null)} onSaved={reload} />
      <ConfirmDialog open={Boolean(toToggle)} onClose={() => setToToggle(null)} loading={busy} onConfirm={toggle}
        title={toToggle?.is_active ? `Deactivate ${toToggle?.full_name}?` : `Reactivate ${toToggle?.full_name}?`}
        description={toToggle?.is_active ? `${toToggle?.full_name} will lose access right away. Their past activity stays in the audit log.` : 'They will be able to sign in again.'}
        impact={toToggle?.is_active ? 'Sign-in is blocked immediately; a browser that is already open may stay active for up to an hour.' : null}
        confirmLabel={toToggle?.is_active ? 'Deactivate' : 'Reactivate'} />
    </>
  )
}
