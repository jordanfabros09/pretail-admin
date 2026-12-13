import { useState } from 'react'
import { ShieldAlert, History, Activity, Layers3 } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import DataTable from '../components/ui/DataTable'
import Card, { CardHeader } from '../components/ui/Card'
import StatCard from '../components/ui/StatCard'
import ProgressRow from '../components/ui/ProgressRow'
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
  // Activity is aggregated from the connected Clothing and Furniture sources. Load up to 5,000
  // newest events once, then filter and paginate locally so search covers the full loaded history.
  const activity = useQuery(() => companyOrgApi('activity', { page: 1, limit: 5000 }), [])
  const sourceRows = activity.data?.data || []
  const modules = [...new Set(sourceRows.map((row) => row.module).filter(Boolean))]
  const filteredRows = sourceRows.filter((row) => {
    const q = search.trim().toLowerCase()
    const matchesSearch = !q || `${row.action || ''} ${row.actor_name || ''} ${row.module || ''} ${row.entity_id || ''}`.toLowerCase().includes(q)
    return matchesSearch && (module === 'all' || row.module === module)
  })
  const rows = filteredRows.slice((page - 1) * PAGE, page * PAGE)
  const moduleCounts = Object.entries(filteredRows.reduce((counts, row) => {
    const key = row.module || 'System'
    counts[key] = (counts[key] || 0) + 1
    return counts
  }, {})).sort((a, b) => b[1] - a[1]).slice(0, 5)
  const maxModuleCount = Math.max(1, ...moduleCounts.map(([, count]) => count))
  const columns = [
    { key: 'created_at', header: 'Date / time', render: (row) => formatShortDateTime(row.created_at) },
    { key: 'organization_name', header: 'Organization', render: (row) => row.organization_name || '—' },
    { key: 'module', header: 'Module', render: (row) => <Badge tone="neutral">{row.module || 'System'}</Badge> },
    { key: 'action', header: 'Activity', render: (row) => row.action || '—' },
    { key: 'actor_name', header: 'Performed by', render: (row) => row.actor_name || '—' },
    { key: 'entity_id', header: 'Record ID', render: (row) => row.entity_id ? String(row.entity_id).slice(0, 12) : '—' },
  ]
  return <>
    <PageHeader crumb="Governance / Activity Logs" title="Organization activity logs" description="Read-only audit events, inventory movements, and sales activity from the connected Clothing and Furniture operational sources. Organization 1 activity events are not exposed by its current source API." />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
      <StatCard icon={History} label="Total source events" value={activity.error ? '—' : activity.data?.count ?? 0} loading={activity.loading} badge="Clothing + Furniture" />
      <StatCard icon={Activity} tone="green" label="Events matching filters" value={activity.error ? '—' : filteredRows.length} loading={activity.loading} />
      <StatCard icon={Layers3} tone="violet" label="Modules represented" value={activity.error ? '—' : moduleCounts.length} loading={activity.loading} />
    </div>
    <Card className="flex flex-col gap-3 p-4">
      <CardHeader title="Activity by module" subtitle="Module mix across the loaded, filtered event history" />
      {activity.loading ? <div className="skeleton h-24 rounded-lg" /> : activity.error ? <p role="alert" className="rounded-lg bg-danger-soft px-3 py-4 text-center text-[11px] text-danger">Activity breakdown could not be loaded. Check the table error below and retry.</p> : moduleCounts.length ? <div className="space-y-3">{moduleCounts.slice(0, 5).map(([name, count]) => <ProgressRow key={name} label={name} value={`${count} events`} pct={count / maxModuleCount * 100} />)}</div> : <p className="rounded-lg bg-surface px-3 py-4 text-center text-[11px] text-ink-muted">No module activity is available on this page.</p>}
      <p className="text-[10px] text-ink-faint">Search and module filters apply across the latest 5,000 loaded events from Clothing and Furniture. Organization 1 activity events are not exposed by its current source API.</p>
    </Card>
    <FilterBar search={search} onSearch={(value) => { setSearch(value); setPage(1) }} searchPlaceholder="Search action, user, module, or record…" hasFilters={Boolean(search) || module !== 'all'} onClear={() => { setSearch(''); setModule('all'); setPage(1) }} selects={[{ label: 'Module', value: module, onChange: (value) => { setModule(value); setPage(1) }, options: [['all', 'All modules'], ...modules.map((value) => [value, value])] }]} />
    <DataTable columns={columns} rows={rows} loading={activity.loading} error={activity.error} onRetry={activity.reload} empty={<EmptyState icon={History} title="No organization activity found" message="Connected organizations will contribute audit and operational activity when available." />} footer={<Pagination page={page} pageSize={PAGE} total={filteredRows.length} onPage={setPage} />} />
    {!!activity.data?.warnings?.length && <p role="status" className="text-[11px] text-warning"><ShieldAlert size={13} className="mr-1 inline" />Some activity sources are unavailable: {activity.data.warnings.join(' · ')}</p>}
  </>
}
