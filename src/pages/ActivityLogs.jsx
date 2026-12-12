import { useState } from 'react'
import { ShieldAlert, History } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import DataTable from '../components/ui/DataTable'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import Badge from '../components/ui/Badge'
import { EmptyState } from '../components/ui/States'
import useQuery from '../hooks/useQuery'
import { companyOrgApi } from '../lib/companyOrgApi'
import { formatShortDateTime } from '../lib/format'

const PAGE = 15

export default function ActivityLogs() {
  const [search, setSearch] = useState('')
  const [module, setModule] = useState('all')
  const [page, setPage] = useState(1)
  const activity = useQuery(() => companyOrgApi('activity', { page, limit: PAGE, search, module }), [page, search, module])
  const modules = [...new Set((activity.data?.data || []).map((row) => row.module).filter(Boolean))]
  const rows = (activity.data?.data || []).filter((row) => {
    const q = search.trim().toLowerCase()
    const matchesSearch = !q || `${row.action || ''} ${row.actor_name || ''} ${row.module || ''} ${row.entity_id || ''}`.toLowerCase().includes(q)
    return matchesSearch && (module === 'all' || row.module === module)
  })
  const columns = [
    { key: 'created_at', header: 'Date / time', render: (row) => formatShortDateTime(row.created_at) },
    { key: 'organization_name', header: 'Organization', render: (row) => row.organization_name || '—' },
    { key: 'module', header: 'Module', render: (row) => <Badge tone="neutral">{row.module || 'System'}</Badge> },
    { key: 'action', header: 'Activity', render: (row) => row.action || '—' },
    { key: 'actor_name', header: 'Performed by', render: (row) => row.actor_name || '—' },
    { key: 'entity_id', header: 'Record ID', render: (row) => row.entity_id ? String(row.entity_id).slice(0, 12) : '—' },
  ]
  return <>
    <PageHeader crumb="Governance / Activity Logs" title="Organization activity logs" description="Read-only audit events, inventory adjustments, and sales activity from the connected P Retail Clothing operational database. Organization 1 activity logs are not yet exposed by its source API." />
    <FilterBar search={search} onSearch={(value) => { setSearch(value); setPage(1) }} searchPlaceholder="Search action, user, module, or record…" hasFilters={Boolean(search) || module !== 'all'} onClear={() => { setSearch(''); setModule('all'); setPage(1) }} selects={[{ label: 'Module', value: module, onChange: (value) => { setModule(value); setPage(1) }, options: [['all', 'All modules'], ...modules.map((value) => [value, value])] }]} />
    <DataTable columns={columns} rows={rows} loading={activity.loading} error={activity.error} onRetry={activity.reload} empty={<EmptyState icon={History} title="No organization activity found" message="Connected organizations will contribute audit and operational activity when available." />} footer={<Pagination page={page} pageSize={PAGE} total={activity.data?.count ?? 0} onPage={setPage} />} />
    {!!activity.data?.warnings?.length && <p role="status" className="text-[11px] text-warning"><ShieldAlert size={13} className="mr-1 inline" />Some activity sources are unavailable: {activity.data.warnings.join(' · ')}</p>}
  </>
}
