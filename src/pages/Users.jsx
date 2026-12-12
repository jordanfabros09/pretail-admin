import { useState } from 'react'
import { Briefcase, Users as UsersIcon, UserCheck, UserX, ShieldCheck } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Card, { CardHeader } from '../components/ui/Card'
import ProgressRow from '../components/ui/ProgressRow'
import Badge from '../components/ui/Badge'
import DataTable from '../components/ui/DataTable'
import FilterBar from '../components/ui/FilterBar'
import Pagination from '../components/ui/Pagination'
import Avatar from '../components/ui/Avatar'
import { ActiveBadge } from '../components/ui/Badges'
import { EmptyState } from '../components/ui/States'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { cleanSearch } from '../lib/db'
import { companyOrgApi } from '../lib/companyOrgApi'
import { formatShortDateTime, num } from '../lib/format'

const PAGE = 10

function Kpi({ icon: Icon, tone, value, label, loading }) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${tone}`}><Icon size={17} /></div>
      <div className="leading-tight"><p className="text-[20px] text-ink">{loading ? '—' : num(value)}</p><p className="text-[11px] text-ink-muted">{label}</p></div>
    </Card>
  )
}

export default function Users() {
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('all')
  const [status, setStatus] = useState('all')
  const [org, setOrg] = useState('all')
  const orgs = useQuery(() => companyOrgApi('organizations'), [])
  const [page, setPage] = useState(1)
  const q = useDebounce(cleanSearch(search))
  const list = useQuery(() => companyOrgApi('staff', { organizationId: org, page, limit: PAGE, search: q, role, status }), [page, q, role, status, org])
  const summary = list.data?.summary
  const change = (setter) => (value) => { setter(value); setPage(1) }
  const hasFilters = Boolean(search || role !== 'all' || status !== 'all' || org !== 'all')
  const roles = summary?.roles ?? []
  const displayedStaff = list.data?.data || []
  const roleCounts = Object.entries(displayedStaff.reduce((counts, person) => {
    const key = String(person.role || 'Staff').trim() || 'Staff'
    counts[key] = (counts[key] || 0) + 1
    return counts
  }, {})).sort((a, b) => b[1] - a[1])
  const maxRoleCount = Math.max(1, ...roleCounts.map(([, count]) => count))

  const columns = [
    { key: 'staff_code', header: 'Staff ID', render: (person) => person.staff_code || '—' },
    { key: 'organization_name', header: 'Organization', render: (person) => person.organization_name || '—' },
    { key: 'name', header: 'Name / email', render: (person) => (
      <div className="flex items-center gap-2.5"><Avatar name={person.full_name || person.email} />
        <div className="leading-tight"><p className="text-[12px] text-ink">{person.full_name}</p><p className="text-[10px] text-ink-muted">{person.email || 'No email recorded'}</p></div>
      </div>
    ) },
    { key: 'phone', header: 'Contact', render: (person) => person.phone || '—' },
    { key: 'role', header: 'Role', render: (person) => <Badge tone={/manager/i.test(person.role) ? 'info' : 'neutral'}>{person.role || 'Staff'}</Badge> },
    { key: 'is_active', header: 'Status', render: (person) => <ActiveBadge active={person.is_active} /> },
    { key: 'last_login_at', header: 'Last login', render: (person) => formatShortDateTime(person.last_login_at) },
  ]

  return (
    <>
      <PageHeader crumb="People / Users & Staff" title="Users & staff"
        description="Live staff records from connected organization systems. This view is read-only; Super Admin identity and permissions remain managed centrally." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={UsersIcon} tone="bg-brand-soft text-brand" value={summary?.total} label="Total staff records" loading={list.loading} />
        <Kpi icon={UserCheck} tone="bg-success-soft text-success" value={summary?.active} label="Active staff" loading={list.loading} />
        <Kpi icon={UserX} tone="bg-warning-soft text-warning" value={summary?.inactive} label="Inactive staff" loading={list.loading} />
        <Kpi icon={Briefcase} tone="bg-violet-soft text-violet" value={summary?.managers} label="Managers" loading={list.loading} />
      </div>

      <Card className="flex flex-col gap-3 p-4">
        <CardHeader title="Staff role distribution" subtitle="Role mix in the currently displayed staff records" />
        {list.loading ? <div className="skeleton h-24 rounded-lg" /> : list.error ? <p role="alert" className="rounded-lg bg-danger-soft px-3 py-4 text-center text-[11px] text-danger">Role distribution could not be loaded. Check the table error below and retry.</p> : roleCounts.length ? <div className="space-y-3">{roleCounts.slice(0, 6).map(([name, count]) => <ProgressRow key={name} label={name} value={`${num(count)} staff`} pct={count / maxRoleCount * 100} />)}</div> : <p className="rounded-lg bg-surface px-3 py-4 text-center text-[11px] text-ink-muted">No staff role data is available for this page.</p>}
        <p className="text-[10px] text-ink-faint">Role counts update with the current filters and page; KPI cards above use the source summary.</p>
      </Card>
      <FilterBar search={search} onSearch={change(setSearch)} searchPlaceholder="Search staff name, email, or ID…"
        hasFilters={hasFilters} onClear={() => { setSearch(''); setRole('all'); setStatus('all'); setOrg('all'); setPage(1) }}
        selects={[
          { label: 'Organization', value: org, onChange: change(setOrg), options: [['all', 'All organizations'], ...((orgs.data?.data ?? []).map((o) => [o.id, o.name]))] },
          { label: 'Role', value: role, onChange: change(setRole), options: [['all', 'All roles'], ...roles.map((value) => [value, value])] },
          { label: 'Status', value: status, onChange: change(setStatus), options: [['all', 'All statuses'], ['active', 'Active'], ['inactive', 'Inactive']] },
        ]} />

      <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload}
        empty={<EmptyState icon={UsersIcon} title={hasFilters ? 'No staff match your filters' : 'No staff records yet'}
          message="Staff records from connected organizations will appear here automatically." />}
        footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />
    </>
  )
}
