import { useState } from 'react'
import { Download, Eye, Mail, TrendingUp, Crown, Users as UsersIcon } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import Card, { CardHeader } from '../components/ui/Card'
import ProgressRow from '../components/ui/ProgressRow'
import Badge from '../components/ui/Badge'
import DataTable from '../components/ui/DataTable'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import Avatar from '../components/ui/Avatar'
import { CustomerStatusBadge } from '../components/ui/Badges'
import { EmptyState } from '../components/ui/States'
import { Field, Select } from '../components/ui/Field'
import { useToast } from '../components/ui/Toast'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { cleanSearch } from '../lib/db'
import { companyOrgApi } from '../lib/companyOrgApi'
import { toCsv, downloadCsv } from '../lib/csv'
import { formatDate, formatShortDateTime, money, num } from '../lib/format'

const PAGE = 10
const RANGES = [['any', 'Any time'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last 12 months']]

function Kpi({ label, value, sub, icon: Icon, badge, badgeTone, loading }) {
  return (
    <Card className="flex flex-col gap-1.5 p-4">
      <div className="flex items-center justify-between text-[11px] text-ink-muted">{label}<Icon size={15} className="text-success" /></div>
      {loading ? <div className="h-6 w-20 animate-pulse rounded bg-line" /> : <p className="text-[22px] leading-none text-ink">{value}</p>}
      {badge && <Badge tone={badgeTone} className="self-start">{badge}</Badge>}{sub && <p className="text-[10px] text-ink-muted">{sub}</p>}
    </Card>
  )
}

export default function Customers() {
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [org, setOrg] = useState('all')
  const [status, setStatus] = useState('all')
  const [range, setRange] = useState('any')
  const [sort, setSort] = useState('recent')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const q = useDebounce(cleanSearch(search))

  const orgs = useQuery(() => companyOrgApi('organizations'), [])
  const kpi = useQuery(() => companyOrgApi('customer-kpis', { organizationId: org }), [org])
  const list = useQuery(() => companyOrgApi('customers', { organizationId: org, page, limit: PAGE, search: q, status, range, sort }), [q, status, range, sort, page, org])

  const change = (setter) => (v) => { setter(v); setPage(1) }
  const hasFilters = Boolean(search || org !== 'all' || status !== 'all' || range !== 'any' || sort !== 'recent')
  const k = kpi.data
  const pct = (v) => (k?.total ? `${((v / k.total) * 100).toFixed(1)}%` : '0%')

  const exportCsv = async () => {
    try {
      const response = await companyOrgApi('customers', { organizationId: org, page: 1, limit: 5000, search: q, status, range, sort })
      const rows = response.data
      downloadCsv(`customers-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, [
        { header: 'Customer ID', value: (r) => r.customer_code }, { header: 'Name', value: (r) => r.full_name }, { header: 'Email', value: (r) => r.email },
        { header: 'Phone', value: (r) => r.phone }, { header: 'Status', value: (r) => r.status }, { header: 'Purchases', value: (r) => r.purchases },
        { header: 'Total spending', value: (r) => r.total_spent }, { header: 'Last transaction', value: (r) => r.last_txn_at }, { header: 'Member since', value: (r) => r.created_at },
      ]))
      toast.success('Export ready', `${rows.length} customers exported${rows.length === 5000 ? ' (first 5,000)' : ''}.`)
    } catch { toast.error('Couldn’t export customers', 'Please try again.') }
  }

  const columns = [
    { key: 'customer_code', header: 'Customer ID' },
    { key: 'name', header: 'Name / email', render: (c) => (<div className="flex items-center gap-2.5"><Avatar name={c.full_name} tone={c.status === 'vip' ? 'violet' : 'blue'} />
      <div className="leading-tight"><p className="text-[12px] text-ink">{c.full_name}</p><p className="text-[10px] text-ink-muted">{c.email ?? ''}</p></div></div>) },
    { key: 'phone', header: 'Contact', render: (c) => c.phone ?? '—' },
    { key: 'purchases', header: 'Purchases', render: (c) => num(c.purchases) },
    { key: 'total_spent', header: 'Total spending', render: (c) => money(c.total_spent) },
    { key: 'last', header: 'Last transaction', render: (c) => c.last_txn_at ? `${formatShortDateTime(c.last_txn_at).split(' · ')[0]} · ${money(c.last_txn_total, { compact: true })}` : '—' },
    { key: 'status', header: 'Status', render: (c) => <CustomerStatusBadge status={c.status} /> },
    { key: 'actions', header: 'Details', render: (c) => <button aria-label={`View ${c.full_name}`} onClick={() => setSelected(c)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"><Eye size={15} /></button> },
  ]

  return (
    <>
      <PageHeader crumb="CRM / Customers" title="Customer directory" description="Review customer profiles, purchase activity, lifetime value, and account standing across connected organizations."
        actions={<Button icon={Download} onClick={exportCsv}>Export customers</Button>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Total customers" icon={UsersIcon} loading={kpi.loading} value={num(k?.total)} badge={k ? `+${num(k.new_30d)} in 30 days` : null} badgeTone="success" />
        <Kpi label="Active in last 30 days" icon={TrendingUp} loading={kpi.loading} value={num(k?.active_30d)} badge={k ? pct(k.active_30d) : null} badgeTone="info" />
        <Kpi label="Average lifetime value" icon={TrendingUp} loading={kpi.loading} value={money(k?.avg_lifetime)} sub="Completed purchases only" />
        <Kpi label={k?.vip_available === false ? 'VIP customers · partial coverage' : 'VIP customers'} icon={Crown} loading={kpi.loading} value={k?.vip_available === false ? 'Not fully tracked' : num(k?.vip)} badge={k?.vip_available === false ? null : (k ? pct(k.vip) : null)} badgeTone="violet" />
      </div>

      <Card className="flex flex-col gap-3 p-4">
        <CardHeader title="Customer engagement" subtitle="Activity indicators relative to the full customer base" />
        {kpi.loading ? <div className="skeleton h-24 rounded-lg" /> : kpi.error ? <p role="alert" className="rounded-lg bg-danger-soft px-3 py-4 text-center text-[11px] text-danger">Customer engagement metrics are unavailable. Check the KPI request and retry.</p> : k?.total ? <div className="grid gap-4 md:grid-cols-3">
          <ProgressRow label="Active in last 30 days" value={`${num(k.active_30d)} · ${pct(k.active_30d)}`} pct={Number(k.active_30d || 0) / Number(k.total) * 100} color="var(--success)" />
          {k.vip_available === false ? <div className="rounded-lg bg-surface px-3 py-2 text-[11px] text-ink-muted">VIP or membership segments are not stored by every connected organization, so a company-wide total is unavailable.</div> : <ProgressRow label="VIP customers" value={`${num(k.vip)} · ${pct(k.vip)}`} pct={Number(k.vip || 0) / Number(k.total) * 100} color="var(--violet)" />}
          <ProgressRow label="New in last 30 days" value={`${num(k.new_30d)} · ${pct(k.new_30d)}`} pct={Number(k.new_30d || 0) / Number(k.total) * 100} color="var(--chart-brand)" />
        </div> : <p className="rounded-lg bg-surface px-3 py-4 text-center text-[11px] text-ink-muted">Customer engagement indicators will appear when customer records are available.</p>}
      </Card>
      <FilterBar search={search} onSearch={change(setSearch)} searchPlaceholder="Search by name, email, phone or ID…" hasFilters={hasFilters}
        onClear={() => { setSearch(''); setOrg('all'); setStatus('all'); setRange('any'); setSort('recent'); setPage(1) }}
        selects={[
          { label: 'Organization', value: org, onChange: change(setOrg), options: [['all', 'All organizations'], ...((orgs.data?.data ?? [])).map((o) => [o.id, o.name])] },
          { label: 'Status', value: status, onChange: change(setStatus), options: [['all', 'All statuses'], ['active', 'Active'], ['vip', 'VIP'], ['inactive', 'Inactive']] },
          { label: 'Last purchase', value: range, onChange: change(setRange), options: RANGES },
        ]}
        extra={<div className="w-48"><Field label="Sort by" htmlFor="csort"><Select id="csort" value={sort} onChange={(e) => change(setSort)(e.target.value)}>
          <option value="recent">Most recent purchase</option><option value="spend">Highest spending</option><option value="name">Name</option></Select></Field></div>} />

      <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload} onRowClick={setSelected}
        empty={<EmptyState icon={UsersIcon} title={hasFilters ? 'No customers match your filters' : 'No customers yet'} message="Customer records synchronized from connected organizations appear here." />}
        footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />

      {selected && (
        <Card className="flex flex-col gap-4 p-5" aria-label="Customer details">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="text-[15px] font-bold text-ink">Customer detail view</h3><p className="text-[11px] text-ink-muted">{selected.customer_code} · {selected.full_name}</p></div>
            <div className="flex gap-2">
              {selected.email ? <a href={`mailto:${selected.email}`} className="inline-flex h-[38px] items-center gap-2 rounded-lg border border-line-strong bg-panel px-3.5 text-[13px] text-ink-2 hover:bg-surface"><Mail size={15} /> Email customer</a> : null}
              <Button variant="ghost" onClick={() => setSelected(null)}>Close</Button>
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-[260px_1fr]">
            <div className="flex items-center gap-3"><Avatar name={selected.full_name} tone={selected.status === 'vip' ? 'violet' : 'blue'} size="lg" />
              <div className="leading-tight"><p className="text-[14px] font-bold text-ink">{selected.full_name}</p><div className="mt-1"><CustomerStatusBadge status={selected.status} /></div>
                <p className="mt-1 text-[10px] text-ink-muted">{[selected.email, selected.phone].filter(Boolean).join(' · ') || 'No contact details'}</p></div></div>
            <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-[11px]">
              {[['Lifetime spend', money(selected.total_spent)], ['Purchases', num(selected.purchases)], ['Organizations', selected.org_names?.length ? selected.org_names.join(', ') : '—'], ['Member since', formatDate(selected.created_at)]].map(([a, b]) => (
                <div key={a}><dt className="text-ink-muted">{a}</dt><dd className="mt-0.5 text-[13px] font-bold text-ink">{b}</dd></div>))}
            </dl>
          </div>
        </Card>
      )}

    </>
  )
}
