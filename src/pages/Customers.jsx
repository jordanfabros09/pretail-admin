import { useState } from 'react'
import { Download, UserPlus, Eye, Pencil, Mail, ArrowRight, TrendingUp, Crown, Users as UsersIcon } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import DataTable from '../components/ui/DataTable'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import Avatar from '../components/ui/Avatar'
import { CustomerStatusBadge } from '../components/ui/Badges'
import { EmptyState } from '../components/ui/States'
import { Field, Select } from '../components/ui/Field'
import CustomerFormModal from '../components/CustomerFormModal'
import CustomerHistoryModal from '../components/CustomerHistoryModal'
import { useToast } from '../components/ui/Toast'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { supabase } from '../lib/supabaseClient'
import { cleanSearch, unwrap } from '../lib/db'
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
  const [formCustomer, setFormCustomer] = useState(undefined)
  const [history, setHistory] = useState(null)
  const q = useDebounce(cleanSearch(search))

  const orgs = useQuery(async () => unwrap(await supabase.from('organizations').select('id,name').order('name')), [])
  const kpi = useQuery(async () => unwrap(await supabase.rpc('customer_kpis')), [])

  const build = () => {
    let query = supabase.from('v_customers').select('*', { count: 'exact' })
    if (q) query = query.or(`full_name.ilike.%${q}%,email.ilike.%${q}%,customer_code.ilike.%${q}%,phone.ilike.%${q}%`)
    if (org !== 'all') query = query.contains('org_ids', [org])
    if (status !== 'all') query = query.eq('status', status)
    if (range !== 'any') query = query.gte('last_txn_at', new Date(Date.now() - Number(range) * 86400000).toISOString())
    return sort === 'spend' ? query.order('total_spent', { ascending: false }) : sort === 'name' ? query.order('full_name') : query.order('last_txn_at', { ascending: false, nullsFirst: false })
  }
  const list = useQuery(async () => unwrap(await build().range((page - 1) * PAGE, page * PAGE - 1)), [q, org, status, range, sort, page])

  const change = (setter) => (v) => { setter(v); setPage(1) }
  const hasFilters = Boolean(search || org !== 'all' || status !== 'all' || range !== 'any' || sort !== 'recent')
  const k = kpi.data
  const pct = (v) => (k?.total ? `${((v / k.total) * 100).toFixed(1)}%` : '0%')

  const exportCsv = async () => {
    try {
      const rows = unwrap(await build().range(0, 4999)).data
      downloadCsv(`customers-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, [
        { header: 'Customer ID', value: (r) => r.customer_code }, { header: 'Name', value: (r) => r.full_name }, { header: 'Email', value: (r) => r.email },
        { header: 'Phone', value: (r) => r.phone }, { header: 'Status', value: (r) => r.status }, { header: 'Purchases', value: (r) => r.purchases },
        { header: 'Total spending', value: (r) => r.total_spent }, { header: 'Last transaction', value: (r) => r.last_txn_at }, { header: 'Member since', value: (r) => r.created_at },
      ]))
      supabase.rpc('log_activity', { p_action: `Exported ${rows.length} customers`, p_module: 'Customers' })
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
    { key: 'actions', header: 'Actions', render: (c) => (<div className="flex gap-0.5">
      <button aria-label={`View ${c.full_name}`} onClick={() => setSelected(c)} className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"><Eye size={15} /></button>
      <button aria-label={`Edit ${c.full_name}`} onClick={(e) => { e.stopPropagation(); setFormCustomer(c) }} className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"><Pencil size={15} /></button></div>) },
  ]

  return (
    <>
      <PageHeader crumb="CRM / Customers" title="Customer directory" description="Review customer profiles, purchase history, lifetime value, and account standing."
        actions={<><Button icon={Download} onClick={exportCsv}>Export customers</Button><Button variant="primary" icon={UserPlus} onClick={() => setFormCustomer(null)}>Add customer</Button></>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Total customers" icon={UsersIcon} loading={kpi.loading} value={num(k?.total)} badge={k ? `+${num(k.new_30d)} in 30 days` : null} badgeTone="success" />
        <Kpi label="Active in last 30 days" icon={TrendingUp} loading={kpi.loading} value={num(k?.active_30d)} badge={k ? pct(k.active_30d) : null} badgeTone="info" />
        <Kpi label="Average lifetime value" icon={TrendingUp} loading={kpi.loading} value={money(k?.avg_lifetime)} sub="Completed purchases only" />
        <Kpi label="VIP customers" icon={Crown} loading={kpi.loading} value={num(k?.vip)} badge={k ? pct(k.vip) : null} badgeTone="violet" />
      </div>

      <FilterBar search={search} onSearch={change(setSearch)} searchPlaceholder="Search by name, email, phone or ID…" hasFilters={hasFilters}
        onClear={() => { setSearch(''); setOrg('all'); setStatus('all'); setRange('any'); setSort('recent'); setPage(1) }}
        selects={[
          { label: 'Organization', value: org, onChange: change(setOrg), options: [['all', 'All organizations'], ...(orgs.data ?? []).map((o) => [o.id, o.name])] },
          { label: 'Status', value: status, onChange: change(setStatus), options: [['all', 'All statuses'], ['active', 'Active'], ['vip', 'VIP'], ['inactive', 'Inactive']] },
          { label: 'Last purchase', value: range, onChange: change(setRange), options: RANGES },
        ]}
        extra={<div className="w-48"><Field label="Sort by" htmlFor="csort"><Select id="csort" value={sort} onChange={(e) => change(setSort)(e.target.value)}>
          <option value="recent">Most recent purchase</option><option value="spend">Highest spending</option><option value="name">Name</option></Select></Field></div>} />

      <DataTable columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload} onRowClick={setSelected}
        empty={<EmptyState icon={UsersIcon} title={hasFilters ? 'No customers match your filters' : 'No customers yet'} message="Customers appear here when you add them or record a sale." />}
        footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />

      {selected && (
        <Card className="flex flex-col gap-4 p-5" aria-label="Customer details">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="text-[15px] font-bold text-ink">Customer detail view</h3><p className="text-[11px] text-ink-muted">{selected.customer_code} · {selected.full_name}</p></div>
            <div className="flex gap-2">
              {selected.email ? <a href={`mailto:${selected.email}`} className="inline-flex h-[38px] items-center gap-2 rounded-lg border border-line-strong bg-white px-3.5 text-[13px] text-ink-2 hover:bg-surface"><Mail size={15} /> Email customer</a> : null}
              <Button variant="primary" icon={ArrowRight} onClick={() => setHistory(selected)}>View full history</Button>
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

      <CustomerFormModal open={formCustomer !== undefined} customer={formCustomer ?? undefined} onClose={() => setFormCustomer(undefined)} onSaved={() => { list.reload(); kpi.reload(); setSelected(null) }} />
      <CustomerHistoryModal customer={history} onClose={() => setHistory(null)} />
    </>
  )
}
