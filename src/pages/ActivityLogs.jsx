import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Shield, Download, Eye, Activity, CheckCircle2, TriangleAlert, Clock, History } from 'lucide-react'
import PageHeader from '../components/ui/PageHeader'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import DataTable from '../components/ui/DataTable'
import Pagination from '../components/ui/Pagination'
import FilterBar from '../components/ui/FilterBar'
import { EmptyState } from '../components/ui/States'
import DateRangePicker from '../components/DateRangePicker'
import AuditEventDetail, { eventCode, summarizeChange } from '../components/AuditEventDetail'
import RetentionPolicyModal from '../components/RetentionPolicyModal'
import { useToast } from '../components/ui/Toast'
import { useSettings } from '../context/SettingsContext'
import useQuery from '../hooks/useQuery'
import useDebounce from '../hooks/useDebounce'
import { supabase } from '../lib/supabaseClient'
import { cleanSearch, unwrap } from '../lib/db'
import { addDays, isValidRange, localISO, todayInTz } from '../lib/dates'
import { toCsv, downloadCsv } from '../lib/csv'
import { describeDevice, formatDateTime, num } from '../lib/format'

const PAGE = 10
export const MODULES = ['Authentication', 'Organizations', 'Products', 'Inventory', 'Users & Staff', 'Customers', 'Transactions', 'Reports', 'System Settings', 'Audit Log']
const STATUS_TONE = { success: 'success', warning: 'warning', pending: 'info', failed: 'danger' }
const roleLabel = (r) => (r ? r.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'System')

function Kpi({ label, value, sub, icon: Icon, tone, loading, onClick }) {
  const body = (<><div className="flex items-center justify-between text-[11px] text-ink-muted">{label}<Icon size={15} className={tone} /></div>
    {loading ? <div className="h-6 w-16 animate-pulse rounded bg-line" /> : <p className="text-[22px] leading-none text-ink">{value}</p>}<p className="text-[10px] text-ink-muted">{sub}</p></>)
  return onClick ? <button onClick={onClick} className="rounded-card text-left"><Card className="flex flex-col gap-1.5 p-4 hover:bg-surface">{body}</Card></button> : <Card className="flex flex-col gap-1.5 p-4">{body}</Card>
}

export default function ActivityLogs() {
  const toast = useToast()
  const { settings } = useSettings()
  const [params] = useSearchParams()
  const [search, setSearch] = useState('')
  const [range, setRange] = useState(() => ({ from: addDays(localISO(), -6), to: localISO() }))
  const [module, setModule] = useState(params.get('module') || 'all')
  const [org, setOrg] = useState('all')
  const [status, setStatus] = useState(params.get('review') ? 'review' : params.get('status') || 'all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(null)
  const [policy, setPolicy] = useState(false)
  const q = useDebounce(cleanSearch(search))
  const ok = isValidRange(range)

  const orgs = useQuery(async () => unwrap(await supabase.from('organizations').select('id,name').order('name')), [])
  const kpi = useQuery(async () => unwrap(await supabase.rpc('log_kpis', { p_day: todayInTz(settings.timezone), p_tz: settings.timezone })), [settings.timezone])

  const build = () => {
    let query = supabase.from('v_activity_logs').select('*', { count: 'exact' }).gte('created_at', `${range.from}T00:00:00`).lt('created_at', `${addDays(range.to, 1)}T00:00:00`)
    if (q) query = query.or(`action.ilike.%${q}%,actor_name.ilike.%${q}%,entity_id.ilike.%${q}%`)
    if (module !== 'all') query = query.eq('module', module)
    if (org === 'none') query = query.is('organization_id', null); else if (org !== 'all') query = query.eq('organization_id', org)
    if (status === 'review') query = query.eq('needs_review', true); else if (status !== 'all') query = query.eq('status', status)
    return query.order('seq', { ascending: false })
  }
  const list = useQuery(async () => (ok ? unwrap(await build().range((page - 1) * PAGE, page * PAGE - 1)) : { data: [], count: 0 }), [q, range.from, range.to, module, org, status, page])

  const change = (setter) => (v) => { setter(v); setPage(1) }
  const defaultRange = (r) => r.from === addDays(localISO(), -6) && r.to === localISO()
  const hasFilters = Boolean(search || module !== 'all' || org !== 'all' || status !== 'all' || !defaultRange(range))
  const k = kpi.data
  const events = Number(k?.events_today ?? 0)
  const pctOf = (n) => (events ? `${((n / events) * 100).toFixed(1)}%` : '0%')

  const exportCsv = async () => {
    try {
      const rows = unwrap(await build().range(0, 4999)).data
      downloadCsv(`audit-log-${range.from}-to-${range.to}.csv`, toCsv(rows, [
        { header: 'Entry #', value: (r) => r.seq }, { header: 'Date & time (UTC)', value: (r) => r.created_at }, { header: 'User', value: (r) => r.actor_name },
        { header: 'Role', value: (r) => r.actor_role }, { header: 'Action', value: (r) => r.action }, { header: 'Module', value: (r) => r.module },
        { header: 'Organization', value: (r) => r.organization_name }, { header: 'IP address', value: (r) => r.ip_address }, { header: 'Device', value: (r) => describeDevice(r.user_agent) },
        { header: 'Status', value: (r) => r.status }, { header: 'Needs review', value: (r) => (r.needs_review ? 'yes' : 'no') }, { header: 'Change', value: (r) => summarizeChange(r) }, { header: 'Fingerprint', value: (r) => r.row_hash },
      ]))
      supabase.rpc('log_activity', { p_action: `Exported ${rows.length} audit log entries`, p_module: 'Audit Log' })
      toast.success('Audit log exported', `${rows.length} entries${rows.length === 5000 ? ' (first 5,000)' : ''}.`)
    } catch { toast.error('Couldn’t export the audit log', 'Please try again.') }
  }

  const columns = [
    { key: 'created_at', header: 'Date & time', render: (e) => formatDateTime(e.created_at) },
    { key: 'actor', header: 'User / role', render: (e) => <div className="leading-tight"><p className="text-[11px] text-ink">{e.actor_name ?? 'System'}</p><p className="text-[10px] text-ink-muted">{roleLabel(e.actor_role)}</p></div> },
    { key: 'action', header: 'Activity', render: (e) => <span className="block max-w-[280px] truncate" title={e.action}>{e.action}</span> },
    { key: 'module', header: 'Module', render: (e) => <Badge tone={e.module === 'System Settings' ? 'violet' : e.module === 'Authentication' ? 'neutral' : 'info'}>{e.module}</Badge> },
    { key: 'org', header: 'Organization', render: (e) => e.organization_name ?? 'Company-wide' },
    { key: 'source', header: 'IP / device', render: (e) => (e.ip_address || e.user_agent ? [e.ip_address, describeDevice(e.user_agent)].filter(Boolean).join(' · ') : '—') },
    { key: 'status', header: 'Status', render: (e) => (<div className="flex flex-col items-start gap-1"><Badge tone={STATUS_TONE[e.status]}>{e.status[0].toUpperCase() + e.status.slice(1)}</Badge>{e.needs_review && <span className="text-[9px] font-bold text-danger">Needs review</span>}</div>) },
    { key: 'view', header: 'Detail', render: (e) => <button aria-label={`View ${eventCode(e)}`} onClick={(ev) => { ev.stopPropagation(); setSelected(e) }} className="rounded-md p-1.5 text-ink-muted hover:bg-surface hover:text-ink"><Eye size={15} /></button> },
  ]

  return (
    <>
      <PageHeader crumb="Governance / Activity Logs" title="Activity & audit logs" description="Immutable operational trail for user access, record changes, transactions, and system events."
        actions={<><Button icon={Shield} onClick={() => setPolicy(true)}>Retention policy</Button><Button variant="primary" icon={Download} onClick={exportCsv} disabled={!ok}>Export audit log</Button></>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Events today" icon={Activity} tone="text-brand" loading={kpi.loading} value={num(k?.events_today)} sub={`Across ${num(k?.modules_today)} module${k?.modules_today === 1 ? '' : 's'}`} />
        <Kpi label="Successful" icon={CheckCircle2} tone="text-success" loading={kpi.loading} value={num(k?.success_today)} sub={`${pctOf(k?.success_today)} of today’s events`} />
        <Kpi label="Warnings" icon={TriangleAlert} tone="text-warning" loading={kpi.loading} value={num(Number(k?.warnings_today ?? 0) + Number(k?.failed_today ?? 0))} sub={`${num(k?.failed_today)} failed · ${pctOf(Number(k?.warnings_today ?? 0) + Number(k?.failed_today ?? 0))} need context`} />
        <Kpi label="Pending review" icon={Clock} tone="text-danger" loading={kpi.loading} value={num(k?.pending_review)} sub="Assigned to Super Admin · click to filter" onClick={() => change(setStatus)('review')} />
      </div>
      {kpi.error && <p role="alert" className="text-[12px] text-danger">{kpi.error}</p>}

      <div className="flex flex-wrap items-end gap-3"><div><span className="field-label">Date range</span><DateRangePicker value={range} onChange={(r) => { setRange(r); setPage(1) }} align="left" /></div>
        {!ok && <p role="alert" className="pb-2.5 text-[11px] text-danger">Choose a valid date range.</p>}</div>

      <FilterBar search={search} onSearch={change(setSearch)} searchPlaceholder="Search by activity, user or record ID…" hasFilters={hasFilters}
        onClear={() => { setSearch(''); setModule('all'); setOrg('all'); setStatus('all'); setRange({ from: addDays(localISO(), -6), to: localISO() }); setPage(1) }}
        selects={[
          { label: 'Module', value: module, onChange: change(setModule), options: [['all', 'All modules'], ...MODULES.map((m) => [m, m])] },
          { label: 'Organization', value: org, onChange: change(setOrg), options: [['all', 'All organizations'], ['none', 'Company-wide'], ...(orgs.data ?? []).map((o) => [o.id, o.name])] },
          { label: 'Status', value: status, onChange: change(setStatus), options: [['all', 'All statuses'], ['success', 'Success'], ['warning', 'Warning'], ['failed', 'Failed'], ['pending', 'Pending'], ['review', 'Needs review']] },
        ]} />

      <DataTable rowKey="id" columns={columns} rows={list.data?.data} loading={list.loading} error={list.error} onRetry={list.reload} onRowClick={setSelected}
        empty={<EmptyState icon={History} title={hasFilters ? 'No events match your filters' : 'No events in this period'} message="Audit entries appear here as people use the system." />}
        footer={<Pagination page={page} pageSize={PAGE} total={list.data?.count ?? 0} onPage={setPage} />} />

      {selected && <AuditEventDetail key={selected.id} event={selected} onClose={() => setSelected(null)} onReviewed={() => { setSelected(null); list.reload(); kpi.reload() }} />}
      <RetentionPolicyModal open={policy} onClose={() => setPolicy(false)} />
    </>
  )
}
